"""Gate 0 Golden Baseline harness for CardioVisionAI.

Generates deterministic test fixtures under tests/fixtures/golden_inputs/ (if missing
or --regenerate-fixtures is passed) and records exact PyTorch/OpenCV reference
outputs, intermediate tensor statistics, SHA-256 hashes, and full
Pydantic-validated InferenceResponse payloads to golden_baseline.json.
Pass --benchmark-output to capture wall-clock timings in a separate JSON file.

Must be runnable via root `.venv/bin/python` from any working directory without
modifying `inference_engine.py`, `main.py`, or `fundus_prepare.py`.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import os
import platform
import statistics
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import torch

torch.set_num_threads(1)

ML_SERVICE_DIR = Path(__file__).resolve().parent
REPO_ROOT = ML_SERVICE_DIR.parent.parent
if str(ML_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(ML_SERVICE_DIR))

import cv2
import numpy as np
import torch.nn.functional as F
from PIL import Image

from fundus_prepare import PreparationRejected, prepare_original
from inference_engine import QualityRejectionError, ValidationError, get_engine
from main import InferenceResponse, _run_model_sync, segment_vessels
from retinal_preprocessing import retinal_crop

FIXTURES_DIR = ML_SERVICE_DIR / "tests" / "fixtures" / "golden_inputs"
DEFAULT_OUTPUT_PATH = ML_SERVICE_DIR / "golden_baseline.json"


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(2 * 1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def encode_jpeg_bytes(arr: np.ndarray, quality: int = 92) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="JPEG", quality=quality)
    return buf.getvalue()


def _make_fundus_prepare_sample(glare: bool = False) -> np.ndarray:
    rng = np.random.default_rng(4)
    image = np.zeros((800, 1000, 3), np.uint8)
    y, x = np.ogrid[:800, :1000]
    mask = (x - 500) ** 2 / 350 ** 2 + (y - 400) ** 2 / 320 ** 2 < 1
    noise = rng.normal(0, 12, (800, 1000))
    for index, base in enumerate((145, 76, 49)):
        image[:, :, index][mask] = np.clip(base + noise[mask], 0, 255).astype("uint8")
    for _ in range(20):
        start = (int(rng.integers(250, 750)), int(rng.integers(200, 600)))
        end = (start[0] + int(rng.integers(-90, 90)), start[1] + int(rng.integers(-80, 80)))
        cv2.line(image, start, end, (85, 42, 32), 1)
    if glare:
        image[240:560, 340:660] = 255
    return image


def _make_fundus_prepare_full_frame() -> np.ndarray:
    rng = np.random.default_rng(7)
    image = np.zeros((640, 640, 3), np.uint8)
    y, x = np.ogrid[:640, :640]
    mask = (x - 320) ** 2 / 312 ** 2 + (y - 320) ** 2 / 312 ** 2 < 1
    noise = rng.normal(0, 12, (640, 640))
    for index, base in enumerate((165, 82, 52)):
        image[:, :, index][mask] = np.clip(base + noise[mask], 0, 255).astype("uint8")
    for _ in range(25):
        start = (int(rng.integers(120, 520)), int(rng.integers(120, 520)))
        end = (start[0] + int(rng.integers(-70, 70)), start[1] + int(rng.integers(-70, 70)))
        cv2.line(image, start, end, (90, 42, 32), 1)
    return image


def ensure_fixtures(regenerate: bool = False) -> Dict[str, Path]:
    FIXTURES_DIR.mkdir(parents=True, exist_ok=True)
    moderate_path = REPO_ROOT / "test_imgs" / "moderate_retina_1753_3.png"
    retina_path = REPO_ROOT / "test_imgs" / "retina.jpg"

    paths: Dict[str, Path] = {
        "moderate_rgba_female_48": FIXTURES_DIR / "moderate_rgba_female_48.png",
        "rect_moderate_832x512": FIXTURES_DIR / "rect_moderate_832x512.png",
        "tight_crop_shadow_184x187": FIXTURES_DIR / "tight_crop_shadow_184x187.png",
        "reject_non_retinal_blue": FIXTURES_DIR / "reject_non_retinal_blue.png",
        "reject_noise_seed42": FIXTURES_DIR / "reject_noise_seed42.png",
        "reject_blurry_dark": FIXTURES_DIR / "reject_blurry_dark.png",
        "prep_crop_1000x800": FIXTURES_DIR / "prep_crop_1000x800.jpg",
        "prep_unmodified_640x640": FIXTURES_DIR / "prep_unmodified_640x640.jpg",
        "prep_reject_blank_dark": FIXTURES_DIR / "prep_reject_blank_dark.jpg",
        "prep_reject_glare": FIXTURES_DIR / "prep_reject_glare.jpg",
        "prep_reject_small_200x200": FIXTURES_DIR / "prep_reject_small_200x200.jpg",
    }

    if regenerate or not paths["moderate_rgba_female_48"].exists():
        rgba_img = Image.open(moderate_path).convert("RGBA")
        rgba_arr = np.array(rgba_img, dtype=np.uint8)
        rgba_arr[:16, :16, 3] = 200
        rgba_arr[-16:, -16:, 3] = 200
        Image.fromarray(rgba_arr, mode="RGBA").save(paths["moderate_rgba_female_48"], format="PNG")

    if regenerate or not paths["rect_moderate_832x512"].exists():
        mod_rgb = Image.open(moderate_path).convert("RGB").resize((512, 512), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (832, 512), (0, 0, 0))
        canvas.paste(mod_rgb, (160, 0))
        canvas.save(paths["rect_moderate_832x512"], format="PNG")

    if regenerate or not paths["tight_crop_shadow_184x187"].exists():
        img = Image.open(retina_path).convert("RGB")
        w, h = img.size
        tight_crop = img.crop((int(w * 0.25), int(h * 0.25), int(w * 0.75), int(h * 0.75))).resize((184, 187))
        tight_crop.save(paths["tight_crop_shadow_184x187"], format="PNG")

    if regenerate or not paths["reject_non_retinal_blue"].exists():
        xx, yy = np.meshgrid(np.linspace(20, 200, 256), np.linspace(20, 200, 256))
        non_retinal = np.stack([xx * 0.2, yy * 0.8, xx], axis=-1).astype(np.uint8)
        Image.fromarray(non_retinal, mode="RGB").save(paths["reject_non_retinal_blue"], format="PNG")

    if regenerate or not paths["reject_noise_seed42"].exists():
        rng = np.random.default_rng(42)
        noise_arr = rng.integers(0, 255, size=(256, 256, 3), dtype=np.uint8)
        Image.fromarray(noise_arr, mode="RGB").save(paths["reject_noise_seed42"], format="PNG")

    if regenerate or not paths["reject_blurry_dark"].exists():
        h, w = 512, 512
        yy, xx = np.ogrid[:h, :w]
        mask = ((xx - 256) ** 2 + (yy - 256) ** 2) < (180 ** 2)
        arr = np.zeros((h, w, 3), dtype=np.uint8)
        arr[:, :, 0][mask] = 52
        arr[:, :, 1][mask] = 28
        arr[:, :, 2][mask] = 18
        blurred = cv2.GaussianBlur(arr, (91, 91), sigmaX=15.0, sigmaY=15.0)
        Image.fromarray(blurred, mode="RGB").save(paths["reject_blurry_dark"], format="PNG")

    if regenerate or not paths["prep_crop_1000x800"].exists():
        paths["prep_crop_1000x800"].write_bytes(encode_jpeg_bytes(_make_fundus_prepare_sample(glare=False)))

    if regenerate or not paths["prep_unmodified_640x640"].exists():
        paths["prep_unmodified_640x640"].write_bytes(encode_jpeg_bytes(_make_fundus_prepare_full_frame()))

    if regenerate or not paths["prep_reject_blank_dark"].exists():
        paths["prep_reject_blank_dark"].write_bytes(encode_jpeg_bytes(np.zeros((800, 1000, 3), np.uint8)))

    if regenerate or not paths["prep_reject_glare"].exists():
        paths["prep_reject_glare"].write_bytes(encode_jpeg_bytes(_make_fundus_prepare_sample(glare=True)))

    if regenerate or not paths["prep_reject_small_200x200"].exists():
        paths["prep_reject_small_200x200"].write_bytes(encode_jpeg_bytes(np.zeros((200, 200, 3), np.uint8)))

    return paths


def collect_checkpoints(engine: Any) -> Dict[str, Dict[str, Any]]:
    mapping = {
        "eyeq": Path(engine.model_manifest["eyeq"]["path"]),
        "eyepacs": Path(engine.model_manifest["eyepacs"]["path"]),
        "segformer": Path(engine.model_manifest["segformer"]["path"]),
        "segformer_calibration": Path(engine.model_manifest["segformer"]["calibration_path"]),
        "yolo": Path(engine.model_manifest["yolo"]["path"]),
        "clinical_head": Path(engine.model_manifest["cvd_clinical"]["path"]),
        "clinical_preprocessing": Path(engine.model_manifest["cvd_clinical"]["path"]).parent / "preprocessing.json",
        "retfound_foundation": Path(engine.model_manifest["retfound"]["foundation_path"]),
        "retfound_adapter": Path(engine.model_manifest["retfound"]["path"]),
    }
    out: Dict[str, Dict[str, Any]] = {}
    for key, p in mapping.items():
        rel = str(p.resolve().relative_to(REPO_ROOT.resolve())) if p.resolve().is_relative_to(REPO_ROOT.resolve()) else str(p)
        out[key] = {
            "path": rel,
            "size_bytes": int(p.stat().st_size),
            "sha256": sha256_file(p),
        }
    return out


def compute_gradcam_stats(engine: Any, pil_rgb: Image.Image, target_class_idx: int) -> Dict[str, Any]:
    model = engine.eyepacs_model
    target_layer = model.features[-1]
    gradients: List[torch.Tensor] = []
    activations: List[torch.Tensor] = []

    def fwd_hook(_m, _inp, out):
        activations.append(out)

    def bwd_hook(_m, _gin, gout):
        gradients.append(gout[0])

    hf = target_layer.register_forward_hook(fwd_hook)
    hb = target_layer.register_full_backward_hook(bwd_hook)
    try:
        tensor, bbox = engine.dr_input(pil_rgb)
        tensor.requires_grad = True
        out = model(tensor)
        score = out[0, target_class_idx]
        model.zero_grad()
        score.backward()
    finally:
        hf.remove()
        hb.remove()
        model.zero_grad(set_to_none=True)

    act = activations[0].detach()
    grad = gradients[0].detach()
    weights = torch.mean(grad, dim=(2, 3), keepdim=True)
    cam = torch.sum(weights * act, dim=1, keepdim=True)
    cam = torch.relu(cam)
    x0, y0, x1, y1 = bbox
    ch, cw = y1 - y0, x1 - x0
    side = max(ch, cw)
    cam = F.interpolate(cam, size=(side, side), mode="bilinear", align_corners=False)
    square_cam = cam[0, 0].detach().cpu().numpy()
    oy, ox = (side - ch) // 2, (side - cw) // 2
    cam_np = np.zeros((pil_rgb.height, pil_rgb.width), dtype=np.float32)
    cam_np[y0:y1, x0:x1] = square_cam[oy : oy + ch, ox : ox + cw]
    raw_cam_max = float(cam_np.max())
    if raw_cam_max > 0:
        cam_np = cam_np / raw_cam_max

    flat_idx = int(np.argmax(cam_np))
    arg_y, arg_x = divmod(flat_idx, pil_rgb.width)
    return {
        "target_class_idx": int(target_class_idx),
        "crop_box_xyxy": [int(x0), int(y0), int(x1), int(y1)],
        "raw_cam_max": raw_cam_max,
        "cam_min": float(cam_np.min()),
        "cam_max": float(cam_np.max()),
        "cam_mean": float(cam_np.mean()),
        "cam_argmax_xy": [int(arg_x), int(arg_y)],
    }


def capture_sample(
    engine: Any,
    sample_id: str,
    image_path: Path,
    age: Optional[float],
    sex: Optional[str],
    warmup_runs: int = 0,
    timed_runs: int = 0,
) -> Dict[str, Any]:
    raw_bytes = image_path.read_bytes()
    input_file_sha256 = sha256_bytes(raw_bytes)
    pil_orig = Image.open(io.BytesIO(raw_bytes))
    original_mode = pil_orig.mode
    pil_rgb = pil_orig.convert("RGB")
    rgb_bytes = np.array(pil_rgb).tobytes()
    decoded_rgb_sha256 = sha256_bytes(rgb_bytes)
    rel_path = str(image_path.resolve().relative_to(REPO_ROOT.resolve()))

    usability = engine.assess_image_usability(pil_rgb)

    # Capture raw EyeQ logits/tensor stats via temporary hook
    eyeq_capture: Dict[str, Any] = {}

    def eyeq_hook(_m, inp, out):
        t = inp[0].detach().cpu().numpy()
        logits = out[0].detach().cpu().numpy()
        eyeq_capture["tensor_stats"] = {
            "shape": list(t.shape),
            "min": float(t.min()),
            "max": float(t.max()),
            "mean": float(t.mean()),
            "std": float(t.std()),
        }
        eyeq_capture["logits"] = [float(v) for v in logits]

    h_eyeq = engine.eyeq_model.register_forward_hook(eyeq_hook)
    try:
        quality = engine.assess_quality(pil_rgb)
    finally:
        h_eyeq.remove()

    if eyeq_capture:
        probs_arr = F.softmax(torch.tensor(eyeq_capture["logits"]), dim=0).numpy()
        eyeq_raw = {
            "logits": eyeq_capture["logits"],
            "probs": {engine.EYEQ_CLASSES[i]: float(probs_arr[i]) for i in range(3)},
            "tensor_stats": eyeq_capture["tensor_stats"],
        }
    else:
        eyeq_raw = None

    base_entry: Dict[str, Any] = {
        "id": sample_id,
        "image_path": rel_path,
        "input_file_sha256": input_file_sha256,
        "decoded_rgb_sha256": decoded_rgb_sha256,
        "width": pil_rgb.width,
        "height": pil_rgb.height,
        "original_mode": original_mode,
        "clinical_inputs": {"age": age, "sex": sex},
        "usability": usability,
        "quality": quality,
    }

    if not quality["is_acceptable"]:
        try:
            engine.run_full_pipeline(pil_rgb, lang="en", age=age, sex=sex)
            raise RuntimeError(f"Expected QualityRejectionError for {sample_id}, but pipeline succeeded")
        except QualityRejectionError as exc:
            base_entry["expected_outcome"] = "REJECTED"
            base_entry["rejection"] = {
                "error_type": type(exc).__name__,
                "detail": str(exc),
                "quality_class": exc.quality_class,
                "probabilities": exc.probabilities,
            }
            base_entry["raw_models"] = {"eyeq": eyeq_raw}
            base_entry["latency_ms"] = None
            base_entry["inference_response"] = None
            return base_entry

    # Accepted sample: attach hooks to capture exact raw model outputs without modifying inference_engine.py
    eyepacs_cap: Dict[str, Any] = {}
    segformer_cap: Dict[str, Any] = {}
    yolo_cap: Dict[str, Any] = {}
    retfound_cap: Dict[str, Any] = {}
    clinical_cap: Dict[str, Any] = {}

    def eyepacs_feat_hook(_m, _inp, out):
        if "features_last" not in eyepacs_cap:
            f = out.detach().cpu().numpy()
            eyepacs_cap["features_last"] = {
                "shape": list(f.shape),
                "min": float(f.min()),
                "max": float(f.max()),
                "mean": float(f.mean()),
                "l2_norm": float(np.linalg.norm(f)),
            }

    def eyepacs_out_hook(_m, _inp, out):
        if "logits" not in eyepacs_cap:
            logits = out[0].detach().cpu().numpy()
            eyepacs_cap["logits"] = [float(v) for v in logits]

    def segformer_hook(_m, _inp, out):
        logits = out.logits if hasattr(out, "logits") else out[0]
        segformer_cap["logits_shape"] = list(logits.shape)

    def yolo_inner_hook(_m, inp, _out):
        if inp and isinstance(inp[0], torch.Tensor):
            yolo_cap["letterbox_shape"] = [int(inp[0].shape[2]), int(inp[0].shape[3])]

    def retfound_hook(_m, _inp, out):
        logits = out[0].detach().cpu().numpy()
        retfound_cap["logits"] = [float(v) for v in logits]

    def clinical_hook(_m, inp, out):
        vec = inp[0][0].detach().cpu().numpy()
        logits = out[0].detach().cpu().numpy()
        clinical_cap["input_vector"] = [float(v) for v in vec]
        clinical_cap["logits"] = [float(v) for v in logits]

    hooks = [
        engine.eyepacs_model.features[-1].register_forward_hook(eyepacs_feat_hook),
        engine.eyepacs_model.register_forward_hook(eyepacs_out_hook),
        engine.segformer_model.register_forward_hook(segformer_hook),
        engine.yolo_model.model.register_forward_hook(yolo_inner_hook),
        engine.retfound_model.register_forward_hook(retfound_hook),
        engine.clinical_cvd_model.register_forward_hook(clinical_hook),
    ]
    if getattr(engine.yolo_model, "predictor", None) is not None and getattr(engine.yolo_model.predictor, "model", None) is not None:
        pred_inner = getattr(engine.yolo_model.predictor.model, "model", None)
        if pred_inner is not None and pred_inner is not engine.yolo_model.model:
            hooks.append(pred_inner.register_forward_hook(yolo_inner_hook))
    try:
        model_result = _run_model_sync(pil_rgb, lang="en", is_from_phone=False, age=age, sex=sex)
    finally:
        for h in hooks:
            h.remove()

    # Validate against FastAPI InferenceResponse schema
    validated = InferenceResponse(**model_result)
    validated.gemini_detections = []
    response_payload = validated.model_dump()

    # Compute EyePACS raw + crop stats
    _, crop_fallback, crop_box = retinal_crop(np.array(pil_rgb))
    eyepacs_probs = F.softmax(torch.tensor(eyepacs_cap["logits"]), dim=0).numpy()
    calib_weights = np.array([1.0, 2.50, 1.0, 2.00, 1.0], dtype=np.float32)
    calibrated_scores = eyepacs_probs * calib_weights
    pred_idx = int(np.argmax(calibrated_scores))

    gradcam_stats = compute_gradcam_stats(engine, pil_rgb, pred_idx)
    gradcam_stats["overlay_b64_sha256"] = sha256_bytes((response_payload["gradcam_base64"] or "").encode("utf-8"))

    # Capture YOLO float box coords directly via single raw call for sub-pixel Gate 1 parity
    yolo_results = engine.yolo_model(pil_rgb, device=engine.device)
    yolo_boxes_detailed = []
    if len(yolo_results) > 0 and yolo_results[0].boxes is not None:
        names_map = yolo_results[0].names
        for box in yolo_results[0].boxes:
            xyxy_f = [float(v) for v in box.xyxy[0].tolist()]
            xyxy_i = [int(v) for v in box.xyxy[0].tolist()]
            cls_id = int(box.cls[0])
            yolo_boxes_detailed.append({
                "class_id": cls_id,
                "label": names_map.get(cls_id, f"Finding-{cls_id}"),
                "confidence": float(box.conf[0]),
                "box_xyxy_int": xyxy_i,
                "box_xyxy_float": xyxy_f,
            })

    # SegFormer per-class stats from findings + summary
    findings_by_cls = {f["class"]: f for f in response_payload["segformer_findings"]}
    # Also grab exact max_probability even when pixel_count == 0
    rgb_image = pil_rgb.convert("RGB")
    seg_arr = np.array(rgb_image.resize((640, 640), Image.LANCZOS)).astype(np.float32) / 255.0
    seg_arr = (seg_arr - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    seg_tensor = torch.from_numpy(seg_arr).permute(2, 0, 1).unsqueeze(0).float().to(engine.device)
    with torch.no_grad():
        seg_logits = engine.segformer_model(seg_tensor).logits
        seg_up = F.interpolate(seg_logits, size=(pil_rgb.height, pil_rgb.width), mode="bilinear", align_corners=False)
        seg_probs = torch.sigmoid(seg_up)[0].cpu().numpy()

    per_class_seg = {}
    for i, c_name in enumerate(engine.SEGFORMER_CLASSES):
        if c_name in findings_by_cls:
            f = findings_by_cls[c_name]
            per_class_seg[c_name] = {
                "pixels": int(f["pixels"]),
                "area_fraction": float(f["area_fraction"]),
                "max_probability": float(f["max_probability"]),
            }
        else:
            per_class_seg[c_name] = {
                "pixels": 0,
                "area_fraction": 0.0,
                "max_probability": float(np.max(seg_probs[i])),
            }

    retfound_probs_arr = torch.sigmoid(torch.tensor(retfound_cap["logits"])).numpy()
    retfound_raw = {
        "logits": retfound_cap["logits"],
        "probs": {name: float(retfound_probs_arr[i]) for i, name in enumerate(["CVD", "CAD", "Stroke"])},
    }

    if clinical_cap:
        clin_probs_arr = torch.sigmoid(torch.tensor(clinical_cap["logits"])).numpy()
        clinical_raw = {
            "input_vector": clinical_cap["input_vector"],
            "logits": clinical_cap["logits"],
            "probs": {name: float(clin_probs_arr[i]) for i, name in enumerate(["CVD", "CAD", "Stroke"])},
        }
    else:
        clinical_raw = {"input_vector": None, "logits": None, "probs": None}

    fusion_raw = {
        "status": response_payload["cvd_experimental"]["multimodal_fusion"]["status"],
        "targets": response_payload["cvd_experimental"]["multimodal_fusion"].get("targets"),
    }

    # Measure stage + pipeline latency
    def _sync():
        if engine.device.type == "mps":
            torch.mps.synchronize()
        elif engine.device.type == "cuda":
            torch.cuda.synchronize()

    for _ in range(warmup_runs):
        _run_model_sync(pil_rgb, lang="en", age=age, sex=sex)
        _sync()

    stage_samples: Dict[str, List[float]] = {
        k: [] for k in ["eyeq", "eyepacs", "gradcam", "segformer", "yolo", "retfound", "clinical", "vessel", "total_pipeline"]
    }
    for _ in range(timed_runs):
        t0 = time.perf_counter()
        _run_model_sync(pil_rgb, lang="en", age=age, sex=sex)
        _sync()
        stage_samples["total_pipeline"].append((time.perf_counter() - t0) * 1000.0)

        t0 = time.perf_counter()
        engine.assess_quality(pil_rgb)
        _sync()
        stage_samples["eyeq"].append((time.perf_counter() - t0) * 1000.0)

        t0 = time.perf_counter()
        t_dr, _ = engine.dr_input(pil_rgb)
        with torch.no_grad():
            _ = engine.eyepacs_model(t_dr)
        _sync()
        stage_samples["eyepacs"].append((time.perf_counter() - t0) * 1000.0)

        t0 = time.perf_counter()
        engine.generate_convnext_gradcam(pil_rgb, pred_idx)
        _sync()
        stage_samples["gradcam"].append((time.perf_counter() - t0) * 1000.0)

        t0 = time.perf_counter()
        engine.run_segformer_lesions(pil_rgb)
        _sync()
        stage_samples["segformer"].append((time.perf_counter() - t0) * 1000.0)

        t0 = time.perf_counter()
        engine.run_yolo_findings(pil_rgb)
        _sync()
        stage_samples["yolo"].append((time.perf_counter() - t0) * 1000.0)

        t0 = time.perf_counter()
        engine.run_retfound_cvd(pil_rgb)
        _sync()
        stage_samples["retfound"].append((time.perf_counter() - t0) * 1000.0)

        t0 = time.perf_counter()
        engine.run_clinical_cvd(age=age, sex=sex)
        _sync()
        stage_samples["clinical"].append((time.perf_counter() - t0) * 1000.0)

        t0 = time.perf_counter()
        segment_vessels(pil_rgb)
        stage_samples["vessel"].append((time.perf_counter() - t0) * 1000.0)

    def summarize(vals: List[float]) -> Dict[str, float]:
        s = sorted(vals)
        p95_idx = min(len(s) - 1, int(round(0.95 * (len(s) - 1))))
        return {
            "mean_ms": round(statistics.mean(s), 3),
            "median_ms": round(statistics.median(s), 3),
            "p95_ms": round(s[p95_idx], 3),
            "min_ms": round(s[0], 3),
            "max_ms": round(s[-1], 3),
        }

    latency_ms = {
        "warmup_runs": warmup_runs,
        "timed_runs": timed_runs,
        "stages_ms": {k: summarize(v) for k, v in stage_samples.items() if k != "total_pipeline"},
        "total_pipeline": summarize(stage_samples["total_pipeline"]),
    } if timed_runs else None

    if "letterbox_shape" not in yolo_cap:
        from ultralytics.data.augment import LetterBox
        lb_img = LetterBox((1024, 1024), auto=True, stride=32)(image=np.array(pil_rgb))
        yolo_cap["letterbox_shape"] = [int(lb_img.shape[0]), int(lb_img.shape[1])]

    base_entry["expected_outcome"] = "ACCEPTED"
    base_entry["rejection"] = None
    base_entry["raw_models"] = {
        "eyeq": eyeq_raw,
        "eyepacs": {
            "crop_box_xyxy": [int(v) for v in crop_box],
            "crop_fallback": bool(crop_fallback),
            "logits": eyepacs_cap["logits"],
            "probs": {engine.DR_CLASSES[i]: float(eyepacs_probs[i]) for i in range(5)},
            "calibrated_scores": [float(v) for v in calibrated_scores],
            "pred_idx": pred_idx,
            "features_last": eyepacs_cap["features_last"],
        },
        "gradcam": gradcam_stats,
        "yolo": {
            "orig_shape": [pil_rgb.height, pil_rgb.width],
            "letterbox_shape": yolo_cap["letterbox_shape"],
            "letterbox_auto": True,
            "conf_thresh": 0.25,
            "iou_thresh": 0.7,
            "boxes": yolo_boxes_detailed,
        },
        "segformer": {
            "logits_shape": segformer_cap["logits_shape"],
            "thresholds": {k: float(v) for k, v in engine.segformer_thresholds.items()},
            "per_class": per_class_seg,
            "union_pixels": int(response_payload["segformer_summary"]["lesion_pixels"]),
            "union_ratio": float(response_payload["segformer_summary"]["lesion_ratio"]),
        },
        "retfound": retfound_raw,
        "clinical_head": clinical_raw,
        "fusion": fusion_raw,
    }
    base_entry["latency_ms"] = latency_ms
    base_entry["inference_response"] = response_payload
    return base_entry


def capture_prepare_cases(fixture_paths: Dict[str, Path]) -> Dict[str, Any]:
    cases = {
        "prep_crop_1000x800": fixture_paths["prep_crop_1000x800"],
        "prep_unmodified_640x640": fixture_paths["prep_unmodified_640x640"],
        "prep_reject_blank_dark": fixture_paths["prep_reject_blank_dark"],
        "prep_reject_glare": fixture_paths["prep_reject_glare"],
        "prep_reject_small_200x200": fixture_paths["prep_reject_small_200x200"],
        "prep_reject_cardio_logo": REPO_ROOT / "test_imgs" / "Cardio Vision AI.png",
    }
    out: Dict[str, Any] = {}
    for cid, p in cases.items():
        raw = p.read_bytes()
        in_sha = sha256_bytes(raw)
        rel = str(p.resolve().relative_to(REPO_ROOT.resolve()))
        try:
            prep = prepare_original(raw)
            out_sha = sha256_bytes(prep.jpeg)
            out_img = Image.open(io.BytesIO(prep.jpeg))
            out[cid] = {
                "id": cid,
                "image_path": rel,
                "input_file_sha256": in_sha,
                "expected_outcome": "ACCEPTED",
                "roi_box": list(prep.roi_box),
                "quality": prep.quality,
                "output_jpeg_sha256": out_sha,
                "output_size": list(out_img.size),
                "bytes_preserved": bool(prep.jpeg == raw),
                "error_type": None,
                "detail": None,
            }
        except PreparationRejected as exc:
            out[cid] = {
                "id": cid,
                "image_path": rel,
                "input_file_sha256": in_sha,
                "expected_outcome": "REJECTED",
                "roi_box": None,
                "quality": None,
                "output_jpeg_sha256": None,
                "output_size": None,
                "bytes_preserved": False,
                "error_type": type(exc).__name__,
                "detail": str(exc),
            }
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate Gate 0 golden_baseline.json and fixtures.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_PATH)
    parser.add_argument("--benchmark-output", type=Path, help="Separate output for wall-clock timings")
    parser.add_argument("--regenerate-fixtures", action="store_true")
    parser.add_argument("--warmup", type=int, default=2)
    parser.add_argument("--runs", type=int, default=5)
    args = parser.parse_args()
    if args.runs < 1 or args.warmup < 0:
        parser.error("--runs must be positive and --warmup must be nonnegative")
    if args.benchmark_output and args.benchmark_output.resolve() == args.output.resolve():
        parser.error("the benchmark and reference outputs must be different files")

    fixture_paths = ensure_fixtures(regenerate=args.regenerate_fixtures)
    engine = get_engine()

    sample_specs: List[Tuple[str, Path, Optional[float], Optional[str]]] = [
        ("001_no_meta", REPO_ROOT / "test_imgs" / "001.jpg", None, None),
        ("001_male_65", REPO_ROOT / "test_imgs" / "001.jpg", 65.0, "male"),
        ("retina_female_48", REPO_ROOT / "test_imgs" / "retina.jpg", 48.0, "female"),
        ("moderate_male_65", REPO_ROOT / "test_imgs" / "moderate_retina_1753_3.png", 65.0, "male"),
        ("moderate_rgba_female_48", fixture_paths["moderate_rgba_female_48"], 48.0, "female"),
        ("rect_moderate_832x512", fixture_paths["rect_moderate_832x512"], 65.0, "male"),
        ("tight_crop_shadow_184x187", fixture_paths["tight_crop_shadow_184x187"], None, None),
        ("invalid_meta_domain", REPO_ROOT / "test_imgs" / "001.jpg", 500.0, "female"),
        ("reject_non_retinal_blue", fixture_paths["reject_non_retinal_blue"], None, None),
        ("reject_noise_seed42", fixture_paths["reject_noise_seed42"], None, None),
        ("reject_blurry_dark", fixture_paths["reject_blurry_dark"], None, None),
    ]

    samples: Dict[str, Any] = {}
    latency_ms: Dict[str, Any] = {}
    for sid, path, age, sex in sample_specs:
        print(f"[Gate 0] Capturing sample '{sid}' ({path.name}, age={age}, sex={sex})...")
        samples[sid] = capture_sample(
            engine,
            sid,
            path,
            age,
            sex,
            warmup_runs=args.warmup if args.benchmark_output else 0,
            timed_runs=args.runs if args.benchmark_output else 0,
        )
        timing = samples[sid].pop("latency_ms")
        if timing is not None:
            latency_ms[sid] = timing
        outcome = samples[sid]["expected_outcome"]
        if outcome == "ACCEPTED":
            diag = samples[sid]["inference_response"]["diagnosis"]
            print(f"  -> ACCEPTED: diag={diag}")
        else:
            print(f"  -> REJECTED: {samples[sid]['rejection']['detail']}")

    prep_cases = capture_prepare_cases(fixture_paths)
    for cid, c in prep_cases.items():
        print(f"[Gate 0] Prepare case '{cid}': {c['expected_outcome']} ({c['detail'] or c['roi_box']})")

    payload = {
        "schema_version": "1.0.0",
        "platform": platform.platform(),
        "python_version": platform.python_version(),
        "torch_version": torch.__version__,
        "device": str(engine.device),
        "torch_num_threads": torch.get_num_threads(),
        "checkpoints": collect_checkpoints(engine),
        "samples": samples,
        "prepare_retinascope_cases": prep_cases,
    }

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"[Gate 0] Wrote {args.output} ({args.output.stat().st_size:,} bytes)")
    if args.benchmark_output:
        benchmark = {
            "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "reference_sha256": sha256_file(args.output),
            "device": str(engine.device),
            "samples": latency_ms,
        }
        args.benchmark_output.parent.mkdir(parents=True, exist_ok=True)
        args.benchmark_output.write_text(json.dumps(benchmark, indent=2), encoding="utf-8")
        print(f"[Gate 0] Wrote benchmark {args.benchmark_output}")


if __name__ == "__main__":
    main()
