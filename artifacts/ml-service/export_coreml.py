"""Export the production checkpoints and qualify them against the golden fixture set.

Run candidate jobs individually with the isolated .venv-export environment. The
publish command requires evaluated FP32 and FP16 candidates for every model and
reruns provenance checks before installing only the passing runtime bundles.
"""

import argparse
import json
import math
import platform
import shutil
import statistics
import tempfile
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from coreml_reference_inputs import ML_DIR, REPO_ROOT, file_record, parity_digest, write_json
from inference_engine import CardioVisionEngine

RUST_DIR = ML_DIR.parent / "ml-service-rs"
TOLERANCE = {"fp32": 1e-3, "fp16": 5e-3}
AREA_TOLERANCE = 0.01
MIN_IOU = 0.95
CONF_TOLERANCE = 0.01
CALIBRATION = np.array([1.0, 2.5, 1.0, 2.0, 1.0], dtype=np.float32)
STRIDES = (8, 16, 32)
OUTPUTS = {
    "eyeq": ("logits",),
    "eyepacs": ("logits", "features_last"),
    "segformer": ("logits",),
    "yolo": ("head8", "head16", "head32"),
    "retfound": ("logits",),
}
IMAGE_SIZE = {"eyeq": 256, "eyepacs": 448, "segformer": 640, "yolo": 1024, "retfound": 224}
SOURCES = {
    "eyeq": ("eyeq",),
    "eyepacs": ("eyepacs",),
    "segformer": ("segformer", "segformer_calibration"),
    "yolo": ("yolo",),
    "retfound": ("retfound_adapter", "retfound_foundation"),
    "cvd_clinical": ("clinical_head", "clinical_preprocessing"),
}
ASSETS = {
    "clinical_head": "clinical_head.json",
    "eyepacs_cam_head": "eyepacs_cam_head.json",
    "preprocessing": "preprocessing.json",
    "validation_threshold_audit": "validation_threshold_audit.json",
}


def records_under(root):
    return {
        path.relative_to(root).as_posix(): file_record(path)
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


def assert_source(found, expected):
    path = Path(found).resolve(strict=True)
    if path != (REPO_ROOT / expected["path"]).resolve(strict=True):
        raise RuntimeError(f"Source checkpoint differs from golden: {path.name}")
    if file_record(path) != {key: expected[key] for key in ("size_bytes", "sha256")}:
        raise RuntimeError(f"Source checkpoint digest differs from golden: {path.name}")


def verify_sources(engine, kind, golden):
    entry = engine.model_manifest[kind]
    paths = [entry["path"]]
    if kind == "segformer":
        paths.append(entry["calibration_path"])
    elif kind == "retfound":
        paths.append(entry["foundation_path"])
    elif kind == "cvd_clinical":
        paths.append(Path(entry["path"]).with_name("preprocessing.json"))
    for found, name in zip(paths, SOURCES[kind], strict=True):
        assert_source(found, golden["checkpoints"][name])


class EyePacsOutputs(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, image):
        features = self.model.features(image)
        logits = self.model.classifier(self.model.avgpool(features))
        return logits, features


class SegFormerOutputs(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, image):
        return self.model(image).logits


class YoloRawHeads(nn.Module):
    """Retain stride-aligned inputs without freezing the shape of decoded anchors."""

    def __init__(self, model):
        super().__init__()
        self.model = model
        detect = model.model[-1]
        if detect.end2end or detect.reg_max != 16 or detect.nc != 4 or tuple(detect.stride.tolist()) != STRIDES:
            raise RuntimeError("Unsupported YOLO head configuration")

    def forward(self, image):
        layers = []
        current = image
        for layer in self.model.model[:-1]:
            if layer.f != -1:
                current = layers[layer.f] if isinstance(layer.f, int) else [
                    current if index == -1 else layers[index] for index in layer.f
                ]
            current = layer(current)
            layers.append(current if layer.i in self.model.save else None)
        detect = self.model.model[-1]
        features = [layers[index] for index in detect.f]
        return tuple(
            torch.cat((box(feature), cls(feature)), dim=1)
            for box, cls, feature in zip(detect.cv2, detect.cv3, features, strict=True)
        )


def load_model(engine, kind, golden):
    getattr(engine, f"_load_{kind}")()
    if engine.model_status[kind] != "READY":
        raise RuntimeError(f"{kind} failed to load: {engine.model_status[kind]}")
    verify_sources(engine, kind, golden)
    model = getattr(engine, f"{kind}_model")
    if kind == "eyepacs":
        return EyePacsOutputs(model).eval()
    if kind == "segformer":
        return SegFormerOutputs(model).eval()
    if kind == "yolo":
        # Ultralytics AutoBackend uses the fused weights for production inference.
        return YoloRawHeads(model.model.float().eval().fuse(verbose=False)).eval()
    return model


def merge_retfound(model):
    if len(model.blocks) != 24:
        raise RuntimeError("Expected the 24-block RETFound ViT-L encoder")
    with torch.no_grad():
        for block in model.blocks[20:24]:
            lora = block.attn.qkv
            if lora.factor != 2.0 or lora.down.out_features != 8:
                raise RuntimeError("Unexpected RETFound LoRA rank or scaling")
            lora.base.weight.addmm_(lora.up.weight, lora.down.weight, alpha=lora.factor)
            block.attn.qkv = lora.base


def load_cases(kind, root, golden):
    metadata = json.loads((root / "reference_inputs.json").read_text())
    if metadata["parity_sha256"] != parity_digest(golden):
        raise RuntimeError("Production reference tensors differ from the golden baseline")
    records = {}
    cases = []
    for sample in golden["samples"].values():
        expected = sample["raw_models"].get(kind)
        if expected is None:
            continue
        name = f"{kind}-{sample['input_file_sha256']}.npy"
        if name not in records:
            path = root / name
            expected_record = metadata["files"][name]
            if file_record(path) != {key: expected_record[key] for key in ("sha256", "size_bytes")}:
                raise RuntimeError(f"Production input digest differs: {name}")
            array = np.load(path, allow_pickle=False)
            if array.dtype != np.float32 or list(array.shape) != expected_record["shape"] or not np.isfinite(array).all():
                raise RuntimeError(f"Invalid production reference input: {name}")
            records[name] = array
        array = records[name]
        if kind == "yolo" and list(array.shape[2:]) != expected["letterbox_shape"]:
            raise RuntimeError(f"YOLO letterbox shape differs for {sample['id']}")
        cases.append((sample, array))
    if not cases:
        raise RuntimeError(f"Golden baseline does not cover {kind}")
    return cases, metadata


def softmax(array, axis=-1):
    exp = np.exp(array - np.max(array, axis=axis, keepdims=True))
    return exp / exp.sum(axis=axis, keepdims=True)


def sigmoid(array):
    return (np.tanh(array * 0.5) + 1.0) * 0.5


def check_classifier(kind, precision, sample, out):
    expected = sample["raw_models"][kind]
    logits = out["logits"][0]
    names = {
        "eyeq": CardioVisionEngine.EYEQ_CLASSES,
        "eyepacs": CardioVisionEngine.DR_CLASSES,
        "retfound": ["CVD", "CAD", "Stroke"],
    }[kind]
    reference = np.array([expected["probs"][name] for name in names])
    probabilities = sigmoid(logits) if kind == "retfound" else softmax(logits)
    diff = float(np.max(np.abs(probabilities - reference)))
    grade_match = True
    if kind == "eyeq":
        grade_match = int(probabilities.argmax()) == int(reference.argmax())
    elif kind == "eyepacs":
        grade_match = int((probabilities * CALIBRATION).argmax()) == expected["pred_idx"]
    return {"pass": diff <= TOLERANCE[precision] and grade_match,
            "max_abs_diff": diff, "grade_match": grade_match}


def check_segformer(sample, out):
    expected = sample["raw_models"]["segformer"]
    inferred = F.interpolate(torch.from_numpy(out["logits"]),
                             size=(sample["height"], sample["width"]),
                             mode="bilinear", align_corners=False)
    probabilities = torch.sigmoid(inferred)[0].numpy()
    masks = np.stack([
        probabilities[i] >= expected["thresholds"][name]
        for i, name in enumerate(CardioVisionEngine.SEGFORMER_CLASSES)
    ])
    measured = {name: int(masks[i].sum()) for i, name in enumerate(CardioVisionEngine.SEGFORMER_CLASSES)}
    reference = {name: item["pixels"] for name, item in expected["per_class"].items()}
    measured["union"] = int(masks.any(axis=0).sum())
    reference["union"] = expected["union_pixels"]
    relative = {name: abs(count - reference[name]) / max(reference[name], 1) for name, count in measured.items()}
    worst = max(relative.values())
    return {"pass": worst <= AREA_TOLERANCE, "max_area_relative_diff": worst,
            "area_relative_diff": relative, "golden_pixels": reference, "coreml_pixels": measured}


def yolo_decode(sample, out):
    from ultralytics.utils.nms import non_max_suppression
    from ultralytics.utils.ops import scale_boxes

    letterbox = sample["raw_models"]["yolo"]
    height, width = letterbox["letterbox_shape"]
    output_levels = []
    for stride in STRIDES:
        raw = out[f"head{stride}"][0]
        level_h, level_w = height // stride, width // stride
        if raw.shape != (68, level_h, level_w):
            raise RuntimeError(f"Unexpected YOLO head shape at stride {stride}: {raw.shape}")
        # Ultralytics forms an xywh tensor before applying class-aware NMS.
        distances = (softmax(raw[:64].reshape(4, 16, -1), axis=1)
                     * np.arange(16, dtype=np.float32)[None, :, None]).sum(axis=1)
        yy, xx = np.indices((level_h, level_w), dtype=np.float32).reshape(2, -1) + 0.5
        near = np.stack((xx, yy)) - distances[:2]
        far = np.stack((xx, yy)) + distances[2:]
        xywh = np.concatenate(((near + far) / 2.0, far - near), axis=0) * stride
        output_levels.append(np.concatenate((xywh, sigmoid(raw[64:]).reshape(4, -1)), axis=0))
    tensor = torch.from_numpy(np.concatenate(output_levels, axis=1)[None])
    pred = non_max_suppression(tensor, letterbox["conf_thresh"], letterbox["iou_thresh"], nc=4)[0]
    pred[:, :4] = scale_boxes((height, width), pred[:, :4], (sample["height"], sample["width"]))
    return pred.numpy()


def box_iou(a, b):
    width = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    height = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    intersection = width * height
    union = ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - intersection)
    return float(intersection / union) if union > 0 else 0.0


def check_yolo(sample, out):
    predicted = yolo_decode(sample, out)
    expected = sample["raw_models"]["yolo"]["boxes"]
    # Match one-to-one within class, starting with the most overlapping pair.
    pairs = sorted(
        (box_iou(box["box_xyxy_float"], row), i, j)
        for i, box in enumerate(expected)
        for j, row in enumerate(predicted)
        if int(row[5]) == box["class_id"]
    )
    matched_actual, matched_expected, scores = set(), set(), []
    for overlap, i, j in reversed(pairs):
        if i in matched_expected or j in matched_actual:
            continue
        matched_actual.add(j)
        matched_expected.add(i)
        confidence_diff = abs(float(predicted[j][4]) - expected[i]["confidence"])
        scores.append((overlap, confidence_diff))
    min_iou = min((pair[0] for pair in scores), default=1.0)
    max_conf_diff = max((pair[1] for pair in scores), default=0.0)
    return {"pass": len(scores) == len(expected) == len(predicted) and min_iou >= MIN_IOU and max_conf_diff <= CONF_TOLERANCE,
            "min_iou": min_iou, "max_confidence_diff": max_conf_diff,
            "matched_boxes": len(scores), "coreml_boxes": len(predicted), "golden_boxes": len(expected)}


def measure(call, warmup, runs):
    for _ in range(warmup):
        call()
    elapsed = []
    for _ in range(runs):
        start = time.perf_counter()
        result = call()
        elapsed.append((time.perf_counter() - start) * 1000)
    return result, elapsed


def latency(times):
    return {"count": len(times), "mean_ms": statistics.mean(times),
            "median_ms": statistics.median(times), "p95_ms": sorted(times)[math.ceil(0.95 * len(times)) - 1]}


def model_io(kind, trace, example):
    dynamic = kind == "yolo"

    def spec(name, shape):
        shape = list(shape)
        if dynamic:
            return {"name": name, "shape": shape[:2] + [None, None], "default_shape": shape,
                    "dtype": "float32"}
        return {"name": name, "shape": shape, "dtype": "float32"}

    with torch.no_grad():
        output = trace(example)
    if not isinstance(output, tuple):
        output = (output,)
    return {"inputs": [spec("image", example.shape)],
            "outputs": [spec(name, value.shape) for name, value in zip(OUTPUTS[kind], output, strict=True)]}


def check_output(io, out, array):
    for spec in io["outputs"]:
        name = spec["name"]
        shape = spec["shape"]
        if shape[-1] is None:
            stride = int(name.removeprefix("head"))
            shape = shape[:2] + [dim // stride for dim in array.shape[2:]]
        if list(out[name].shape) != shape or out[name].dtype != np.float32 or not np.isfinite(out[name]).all():
            raise RuntimeError(f"Invalid CoreML output for {name}: shape {out[name].shape}, dtype {out[name].dtype}")


def run_candidate(args, golden):
    kind, precision = args.model, args.precision
    work = Path(tempfile.mkdtemp(prefix=f"cardiovision-{kind}-{precision}-", dir=args.candidates))
    print(f"Gate 1 candidate: {work}", flush=True)
    torch.set_num_threads(1)
    engine = CardioVisionEngine()
    # The engine configures the local Hugging Face cache before CoreML's import
    # can initialize the Transformers cache globals.
    import coremltools as ct

    torch_device = engine.device
    engine.device = torch.device("cpu")
    model = load_model(engine, kind, golden)
    cases, reference = load_cases(kind, args.reference_inputs, golden)

    # Record PyTorch latencies on its normal runtime device with the exact same
    # inputs as CoreML. Move the unmerged RETFound model back before export.
    torch_ms = []
    model.to(torch_device)
    for _, array in cases:
        tensor = torch.from_numpy(array).to(torch_device)

        def run_torch():
            out = model(tensor)
            if torch_device.type == "mps":
                torch.mps.synchronize()
            return out

        with torch.no_grad():
            _, ms = measure(run_torch, args.warmup, args.runs)
        torch_ms.extend(ms)
    model.cpu()
    if torch_device.type == "mps":
        torch.mps.empty_cache()
    if kind == "retfound":
        merge_retfound(model)

    size = IMAGE_SIZE[kind]
    example = torch.zeros((1, 3, size, size), dtype=torch.float32)
    with torch.no_grad():
        traced = torch.jit.trace(model, example, check_trace=False)
    io = model_io(kind, traced, example)
    shape = io["inputs"][0]["shape"]
    if kind == "yolo":
        spatial = ct.RangeDim(lower_bound=32, upper_bound=1024, default=1024)
        shape = (1, 3, spatial, ct.RangeDim(lower_bound=32, upper_bound=1024, default=1024))

    precision_spec = ct.precision.FLOAT16 if precision == "fp16" else ct.precision.FLOAT32
    units = ct.ComputeUnit.CPU_AND_NE if args.compute_units == "cpu_and_neural_engine" else ct.ComputeUnit[args.compute_units.upper()]
    export = ct.convert(
        traced,
        inputs=[ct.TensorType(name="image", shape=shape, dtype=np.float32)],
        outputs=[ct.TensorType(name=name, dtype=np.float32) for name in OUTPUTS[kind]],
        minimum_deployment_target=ct.target.macOS15,
        convert_to="mlprogram",
        compute_precision=precision_spec,
        skip_model_load=True,
    )
    package_path = work / f"{kind}.mlpackage"
    export.save(str(package_path))
    del model, traced, export, engine

    loaded = ct.models.MLModel(str(package_path), compute_units=units)
    cases_evidence, coreml_ms = {}, []
    for sample, array in cases:
        out, ms = measure(lambda: loaded.predict({"image": array}), args.warmup, args.runs)
        check_output(io, out, array)
        if kind == "segformer":
            result = check_segformer(sample, out)
        elif kind == "yolo":
            result = check_yolo(sample, out)
        else:
            result = check_classifier(kind, precision, sample, out)
        print(f"Gate 1 {kind} {precision} {sample['id']}: {json.dumps(result)}", flush=True)
        cases_evidence[sample["id"]] = result
        coreml_ms.extend(ms)
    manifest_entry = {"path": package_path.name, "precision": precision,
                      "compute_units": args.compute_units, **io}
    files = records_under(package_path)
    report = {
        "pass": all(case["pass"] for case in cases_evidence.values()),
        "model": kind,
        "parity_sha256": parity_digest(golden),
        "reference_inputs": reference,
        "sources": {key: golden["checkpoints"][key] for key in SOURCES[kind]},
        "manifest_entry": manifest_entry,
        "files": files,
        "torch_device": str(torch_device),
        "torch_version": torch.__version__,
        "coremltools_version": ct.__version__,
        "macos_version": platform.mac_ver()[0],
        "torch_latency": latency(torch_ms),
        "coreml_latency": latency(coreml_ms),
        "torch_checkpoint_bytes": sum(golden["checkpoints"][key]["size_bytes"] for key in SOURCES[kind]),
        "coreml_package_bytes": sum(record["size_bytes"] for record in files.values()),
        "samples": cases_evidence,
    }
    report_path = work / "report.json"
    write_json(report_path, report)
    print(f"Gate 1 {kind} {precision}: {'PASS' if report['pass'] else 'FAIL'}, report={report_path}; "
          f"PyTorch {report['torch_latency']['median_ms']:.3f} ms, CoreML {report['coreml_latency']['median_ms']:.3f} ms "
          f"(median); PyTorch {report['torch_checkpoint_bytes']} B, CoreML {report['coreml_package_bytes']} B", flush=True)
    return 0 if report["pass"] else 1


def state_linear(layer):
    return {"weight": layer.weight.detach().cpu().tolist(), "bias": layer.bias.detach().cpu().tolist()}


def fp32_clinical(layers, x):
    x = np.array(x, dtype=np.float32)
    for index, layer in enumerate(layers):
        x = np.array(layer["weight"], dtype=np.float32) @ x + np.array(layer["bias"], dtype=np.float32)
        if index < 2:
            x = np.array([float(v) * 0.5 * (1.0 + math.erf(float(v) / math.sqrt(2))) for v in x], dtype=np.float32)
    return sigmoid(x)


def load_asset_metadata(golden):
    # The response provenance is the production provenance captured with the
    # golden results. Check each source's contents before reusing its metadata.
    accepted = next(sample for sample in golden["samples"].values() if sample["expected_outcome"] == "ACCEPTED")
    source_manifest = accepted["inference_response"]["model_manifest"]
    for engine_key, names in SOURCES.items():
        entry = source_manifest[engine_key]
        paths = [entry["path"]]
        if engine_key == "segformer":
            paths.append(entry["calibration_path"])
        elif engine_key == "retfound":
            paths.append(entry["foundation_path"])
        elif engine_key == "cvd_clinical":
            paths.append(Path(entry["path"]).with_name("preprocessing.json"))
        for found, name in zip(paths, names, strict=True):
            assert_source(found, golden["checkpoints"][name])
    return source_manifest


def publish(args, golden):
    golden_digest = parity_digest(golden)
    candidates = {}
    for path in args.reports:
        report = json.loads(path.read_text())
        manifest = report["manifest_entry"]
        key = (report["model"], manifest["precision"])
        if report["parity_sha256"] != golden_digest:
            raise RuntimeError(f"Golden baseline changed since candidate run: {path}")
        if key in candidates:
            raise RuntimeError(f"Pass one trial report per model and precision: {key}")
        candidates[key] = (report, path.parent / manifest["path"])

    selected = {}
    for kind in OUTPUTS:
        for precision in TOLERANCE:
            if (kind, precision) not in candidates:
                raise RuntimeError(f"Missing candidate report for {kind} {precision}")
        ranked = (candidates[kind, "fp16"], candidates[kind, "fp32"])
        for candidate, package in ranked:
            if not candidate["pass"]:
                continue
            if records_under(package) != candidate["files"]:
                raise RuntimeError(f"Export package changed since candidate run: {package}")
            selected[kind] = (candidate, package)
            break
        if kind not in selected:
            raise RuntimeError(f"Gate 1 failed for {kind} at both precisions")

    torch.set_num_threads(1)
    engine = CardioVisionEngine()
    engine.device = torch.device("cpu")
    engine._load_clinical_cvd()
    if engine.model_status["cvd_clinical"] != "READY":
        raise RuntimeError(f"ClinicalHead did not load: {engine.model_status['cvd_clinical']}")
    verify_sources(engine, "cvd_clinical", golden)
    verify_y = load_model(engine, "eyepacs", golden).model.classifier
    clinical = engine.clinical_cvd_model
    layers = [state_linear(layer) for layer in (clinical.clinical[0], clinical.head[0], clinical.head[3])]
    names = ["CVD", "CAD", "Stroke"]
    clinical_cases = {}
    for sample in golden["samples"].values():
        reference = sample["raw_models"].get("clinical_head")
        if reference and reference["input_vector"] is not None:
            score = fp32_clinical(layers, reference["input_vector"])
            diff = float(max(abs(float(score[i]) - reference["probs"][name]) for i, name in enumerate(names)))
            clinical_cases[sample["id"]] = diff
    if not clinical_cases or max(clinical_cases.values()) > TOLERANCE["fp32"]:
        raise RuntimeError(f"ClinicalHead FP32 parity failed: {clinical_cases}")

    model_manifest = load_asset_metadata(golden)
    args.models.mkdir(parents=True, exist_ok=True)
    for _, package in selected.values():
        destination = args.models / package.name
        if destination.exists() and records_under(destination) != records_under(package):
            raise RuntimeError(f"Existing export differs: {destination}")
        if not destination.exists():
            shutil.copytree(package, destination)
    write_json(args.models / ASSETS["clinical_head"], {"layers": layers})
    write_json(args.models / ASSETS["eyepacs_cam_head"], {
        "norm_weight": verify_y[0].weight.detach().tolist(),
        "norm_bias": verify_y[0].bias.detach().tolist(),
        "norm_eps": verify_y[0].eps,
        "linear_weight": verify_y[2].weight.detach().tolist(),
        "linear_bias": verify_y[2].bias.detach().tolist(),
    })
    for name, source in (("preprocessing", "clinical_preprocessing"), ("validation_threshold_audit", "segformer_calibration")):
        shutil.copyfile(REPO_ROOT / golden["checkpoints"][source]["path"], args.models / ASSETS[name])

    files = {}
    for _, package in selected.values():
        for name, record in records_under(args.models / package.name).items():
            files[f"{package.name}/{name}"] = record
    files.update({name: file_record(args.models / name) for name in ASSETS.values()})
    write_json(args.models / "exported_manifest.json", {
        "schema_version": 1,
        "models": {kind: candidate["manifest_entry"] for kind, (candidate, _) in selected.items()},
        "assets": ASSETS,
        "source_checkpoints": golden["checkpoints"],
        "files": files,
        "model_manifest": model_manifest,
    })
    write_json(args.evidence, {
        "parity_sha256": golden_digest,
        "thresholds": {
            "classification_probability_max_abs_diff": TOLERANCE,
            "segformer_max_area_relative_diff": AREA_TOLERANCE,
            "yolo_min_box_iou": MIN_IOU,
            "yolo_max_confidence_diff": CONF_TOLERANCE,
        },
        "candidates": {f"{kind}-{precision}": report for (kind, precision), (report, _) in candidates.items()},
        "selected": {kind: candidate["manifest_entry"] for kind, (candidate, _) in selected.items()},
        "clinical_head_fp32_max_abs_diff": clinical_cases,
        "torch_checkpoint_bytes": sum(record["size_bytes"] for record in golden["checkpoints"].values()),
        "coreml_artifact_bytes": sum(record["size_bytes"] for record in files.values()),
    })
    print(f"Gate 1 PASS: ClinicalHead max_abs_diff={max(clinical_cases.values()):.9g}; "
          f"manifest={args.models / 'exported_manifest.json'}; evidence={args.evidence}", flush=True)
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--golden", type=Path, default=ML_DIR / "golden_baseline.json")
    commands = parser.add_subparsers(dest="command", required=True)
    candidate = commands.add_parser("candidate")
    candidate.add_argument("--model", choices=OUTPUTS, required=True)
    candidate.add_argument("--precision", choices=TOLERANCE, required=True)
    candidate.add_argument("--compute-units", choices=("all", "cpu_and_gpu", "cpu_only", "cpu_and_neural_engine"),
                           default="all")
    candidate.add_argument("--candidates", type=Path)
    candidate.add_argument("--reference-inputs", type=Path, required=True)
    candidate.add_argument("--warmup", type=int, default=2)
    candidate.add_argument("--runs", type=int, default=5)
    release = commands.add_parser("publish")
    release.add_argument("--reports", type=Path, nargs="+", required=True)
    release.add_argument("--models", type=Path, default=RUST_DIR / "models")
    release.add_argument("--evidence", type=Path, default=RUST_DIR / "benchmarks" / "gate1.json")
    args = parser.parse_args()
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        parser.error("CoreML parity must be verified on Apple Silicon macOS")
    golden = json.loads(args.golden.read_text())
    if args.command == "candidate":
        if args.warmup < 1 or args.runs < 1:
            parser.error("candidate benchmark requires warmup and timed runs")
        return run_candidate(args, golden)
    return publish(args, golden)


if __name__ == "__main__":
    raise SystemExit(main())
