#!/usr/bin/env python3
"""Compare Rust preprocessing with 5.0.0 Python/OpenCV preprocessing on the golden set."""

import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import cv2
import numpy as np
from PIL import Image, ImageOps
from ultralytics.data.augment import LetterBox

RUST = Path(__file__).resolve().parent
ROOT = RUST.parents[1]
PYTHON = ROOT / "artifacts" / "ml-service"
sys.path.insert(0, str(PYTHON))

from eyeq_preprocessing import process_without_gb
from fundus_prepare import PreparedFundus, PreparationRejected, prepare_original
from retinal_preprocessing import retinal_crop

MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def write_tensor(out_dir, case, model, image, normalize=True):
    raw = np.asarray(image).astype(np.float32) / np.float32(255.0)
    if normalize:
        raw = (raw - MEAN) / STD
    path = out_dir / f"{case}.{model}.f32"
    raw.transpose(2, 0, 1).astype("<f4").tofile(path)
    return {"model": model, "tensor": str(path)}


def capture_samples(baseline, out_dir):
    for case, values in baseline["samples"].items():
        source = ROOT / values["image_path"]
        original = Image.open(source).convert("RGB")
        rgb = np.asarray(original)
        rgb_path = out_dir / f"{case}.rgb"
        rgb.tofile(rgb_path)
        assert hashlib.sha256(rgb.tobytes()).hexdigest() == values["decoded_rgb_sha256"]
        prepared, borders, _ = process_without_gb(rgb.copy())
        top, bottom, left, right = borders[0][:4]
        eyeq = Image.fromarray(cv2.resize(prepared, (800, 800), interpolation=cv2.INTER_AREA)).resize((256, 256), Image.Resampling.BILINEAR)
        tensors = [write_tensor(out_dir, case, "EyeQ", eyeq)]
        out = {
            "id": case,
            "image": str(source),
            "rgb": str(rgb_path),
            "tensors": tensors,
            "eyeq_box": [int(left), int(top), int(right), int(bottom)],
            "usability": values["usability"],
        }
        if values["expected_outcome"] == "ACCEPTED":
            dr_crop, _, dr_box = retinal_crop(rgb)
            dr = Image.fromarray(dr_crop).resize((448, 448), Image.Resampling.BILINEAR)
            tensors.append(write_tensor(out_dir, case, "EyePACS", dr))
            out["eyepacs_box"] = dr_box
            seg = original.resize((640, 640), Image.Resampling.LANCZOS)
            tensors.append(write_tensor(out_dir, case, "SegFormer", seg))
            retfound = ImageOps.pad(original, (224, 224), method=Image.Resampling.BICUBIC, color=(0, 0, 0))
            tensors.append(write_tensor(out_dir, case, "RETFound", retfound))
            yolo = LetterBox((1024, 1024), auto=True, stride=32)(image=rgb)
            tensors.append(write_tensor(out_dir, case, "YOLO", yolo, normalize=False))
            out["yolo_shape"] = list(yolo.shape[:2])
            assert out["yolo_shape"] == values["raw_models"]["yolo"]["letterbox_shape"]
        yield out


def capture_prepare(baseline, out_dir):
    yield from (
        {**row, "image_path": str(ROOT / row["image_path"])}
        for row in baseline["prepare_retinascope_cases"].values()
    )
    unrotated = baseline["prepare_retinascope_cases"]["prep_crop_1000x800"]["image_path"]
    raw = Image.open(ROOT / unrotated)
    exif = raw.getexif()
    exif[274] = 6
    path = out_dir / "exif-rotated.jpg"
    raw.save(path, format="JPEG", exif=exif, quality=95)
    expected = prepare_original(path.read_bytes())
    with tempfile.TemporaryFile() as handle:
        handle.write(expected.jpeg)
        handle.seek(0)
        output_size = Image.open(handle).size
    yield {
        "id": "exif_rotated_original",
        "image_path": str(path),
        "expected_outcome": "ACCEPTED",
        "roi_box": expected.roi_box,
        "output_size": output_size,
        "quality": expected.quality,
        "bytes_preserved": False,
        "detail": None,
    }


def run_fundus_unit_suite(rust_bin, out_dir):
    # Reuse the unchanged Python tests and their fixtures while directing their production
    # prepare_original call to the Rust CV implementation.
    path = PYTHON / "tests" / "test_fundus_prepare.py"
    source = importlib.util.spec_from_file_location("existing_fundus_tests", path)
    tests = importlib.util.module_from_spec(source)
    source.loader.exec_module(tests)
    original = out_dir / "unit-in.jpg"
    prepared = out_dir / "unit-out.jpg"

    def rust_prepare(raw):
        original.write_bytes(raw)
        result = subprocess.run([rust_bin, "prepare", original, prepared], check=True, capture_output=True, text=True)
        payload = json.loads(result.stdout)
        if "detail" in payload:
            raise PreparationRejected(payload["detail"])
        return PreparedFundus(prepared.read_bytes(), tuple(payload["roi_box"]), payload["quality"])

    tests.prepare_original = rust_prepare
    suite = unittest.defaultTestLoader.loadTestsFromModule(tests)
    return unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful()


def main():
    if cv2.__version__ != "5.0.0":
        raise SystemExit(f"Use the production Python environment (OpenCV 5.0.0), found {cv2.__version__}.")
    if len(sys.argv) != 2:
        raise SystemExit("usage: gate2_verify.py PATH_TO_GATE2_VERIFY_RELEASE_BINARY")
    rust_bin = Path(sys.argv[1]).resolve()
    baseline = json.loads((PYTHON / "golden_baseline.json").read_text())
    print(f"Reference cv2={cv2.__version__}; {len(baseline['samples'])} golden inference samples", flush=True)
    with tempfile.TemporaryDirectory(prefix="cardio-gate2-") as directory:
        out_dir = Path(directory)
        manifest = out_dir / "fixtures.json"
        manifest.write_text(json.dumps({
            "samples": list(capture_samples(baseline, out_dir)),
            "prepare": list(capture_prepare(baseline, out_dir)),
        }))
        parity = subprocess.run([rust_bin, "verify", manifest], check=False).returncode == 0
        unit = run_fundus_unit_suite(rust_bin, out_dir)
    return 0 if parity and unit else 1


if __name__ == "__main__":
    raise SystemExit(main())
