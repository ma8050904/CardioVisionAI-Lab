"""Capture exact production PyTorch inputs for reproducible CoreML parity.

Use the same Python environment as golden_baseline.py. The converter can run in
another environment without substituting its OpenCV or Pillow preprocessing.
"""

import argparse
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image, ImageOps

from eyeq_preprocessing import process_without_gb
from inference_engine import CardioVisionEngine

ML_DIR = Path(__file__).resolve().parent
REPO_ROOT = ML_DIR.parent.parent
KINDS = ("eyeq", "eyepacs", "segformer", "yolo", "retfound")


def file_record(path):
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    return {"sha256": digest, "size_bytes": path.stat().st_size}


def write_json(path, contents):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(contents, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def parity_digest(golden):
    clinical_fields = {
        "checkpoints": golden["checkpoints"],
        "samples": {
            key: {
                field: sample[field] for field in (
                    "id", "input_file_sha256", "decoded_rgb_sha256", "width", "height", "raw_models"
                )
            }
            for key, sample in golden["samples"].items()
        },
    }
    data = json.dumps(clinical_fields, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    return hashlib.sha256(data).hexdigest()


def input_tensor(kind, engine, image):
    engine.device = torch.device("cpu")
    if kind == "eyeq":
        prepared, _, _ = process_without_gb(np.array(image).copy())
        prepared = cv2.resize(prepared, (800, 800), interpolation=cv2.INTER_AREA)
        return engine.transform_convnext(Image.fromarray(prepared)).unsqueeze(0).numpy()
    if kind == "eyepacs":
        return engine.dr_input(image)[0].numpy()
    if kind == "segformer":
        array = np.array(image.resize((640, 640), Image.Resampling.LANCZOS)).astype(np.float32) / 255.0
        array = ((array - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]).astype(np.float32)
        return np.ascontiguousarray(array.transpose(2, 0, 1)[None])
    if kind == "yolo":
        from ultralytics.data.augment import LetterBox

        array = LetterBox((1024, 1024), auto=True, stride=32)(image=np.array(image))
        return np.ascontiguousarray(array.transpose(2, 0, 1)[None], dtype=np.float32) / 255.0
    padded = ImageOps.pad(image, (224, 224), method=Image.Resampling.BICUBIC, color=(0, 0, 0))
    return engine.transform_retfound(padded).unsqueeze(0).numpy()


def capture(output, golden):
    torch.set_num_threads(1)
    output.mkdir(parents=True, exist_ok=True)
    engine = CardioVisionEngine()
    records = {}
    for sample in golden["samples"].values():
        path = REPO_ROOT / sample["image_path"]
        identity = sample["input_file_sha256"]
        if file_record(path)["sha256"] != identity:
            raise RuntimeError(f"Fixture digest differs from golden: {path.name}")
        with Image.open(path) as image:
            rgb = image.convert("RGB")
        if hashlib.sha256(np.array(rgb).tobytes()).hexdigest() != sample["decoded_rgb_sha256"]:
            raise RuntimeError(f"Decoded RGB differs from golden: {path.name}")
        for kind in KINDS:
            if sample["raw_models"].get(kind) is None:
                continue
            name = f"{kind}-{identity}.npy"
            if name in records:
                continue
            tensor = input_tensor(kind, engine, rgb)
            if kind == "yolo" and list(tensor.shape[2:]) != sample["raw_models"]["yolo"]["letterbox_shape"]:
                raise RuntimeError(f"YOLO letterbox shape differs for {sample['id']}")
            np.save(output / name, tensor, allow_pickle=False)
            records[name] = {**file_record(output / name), "shape": list(tensor.shape)}
    write_json(output / "reference_inputs.json", {
        "parity_sha256": parity_digest(golden),
        "torch_version": torch.__version__,
        "opencv_version": cv2.__version__,
        "files": records,
    })
    print(f"Captured {len(records)} production tensors, Torch {torch.__version__}, OpenCV {cv2.__version__}, {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--golden", type=Path, default=ML_DIR / "golden_baseline.json")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    capture(args.output, json.loads(args.golden.read_text()))
