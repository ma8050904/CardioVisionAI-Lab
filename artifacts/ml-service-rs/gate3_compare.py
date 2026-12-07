"""Check the native engine's JSON contract and clinical parity against Gate 0."""

import argparse
import base64
import io
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image


def load_json(path):
    return json.loads(path.read_bytes())


def iou(a, b):
    def area(r):
        return max(0, r[2] - r[0]) * max(0, r[3] - r[1])

    intersection = area([
        max(a[0], b[0]), max(a[1], b[1]),
        min(a[2], b[2]), min(a[3], b[3]),
    ])
    union = area(a) + area(b) - intersection
    return intersection / union if union else float(a == b)


def rgb_jpeg(payload):
    with Image.open(io.BytesIO(base64.b64decode(payload, validate=True))) as image:
        if image.format != "JPEG":
            raise ValueError(f"expected JPEG, received {image.format}")
        return np.asarray(image.convert("RGB"), dtype=np.int16)


class Comparison:
    def __init__(self, manifest):
        self.tolerance = {
            key: 5e-3 if model["precision"] == "fp16" else 1e-3
            for key, model in manifest["models"].items()
        }
        self.tolerance["clinical_head"] = 1e-3
        self.failures = []
        self.checked = 0
        self.max_errors = {}
        self.min_box_iou = 1.0
        self.matched_boxes = 0
        self.jpeg_bytes_equal = 0
        self.jpeg_count = 0

    def check(self, condition, path, message):
        self.checked += 1
        if not condition:
            self.failures.append({"field": path, "detail": message})

    def numeric(self, expected, actual, path, metric, limit, scale=1):
        if type(actual) not in (int, float) or not math.isfinite(actual):
            self.check(False, path, "expected a finite number")
            return
        error = abs(expected - actual) / scale
        self.max_errors[metric] = max(self.max_errors.get(metric, 0.0), error)
        self.check(error <= limit + 1e-12, path, f"{expected:.9g} → {actual:.9g}, error {error:.9g} > {limit}")

    def area(self, expected, actual, path):
        if type(actual) not in (int, float) or not math.isfinite(actual):
            self.check(False, path, "expected a finite segmentation area")
            return
        error = abs(actual - expected) / expected if expected else (0 if actual == 0 else math.inf)
        self.max_errors["segformer_relative_area"] = max(
            self.max_errors.get("segformer_relative_area", 0.0), error,
        )
        self.check(error <= 0.01, path, f"area {expected:.9g} → {actual:.9g}, relative error {error:.9g} > 0.01")

    def boxes(self, expected, actual, path):
        if not isinstance(actual, list):
            self.check(False, path, "YOLO results unavailable")
            return
        self.check(len(expected) == len(actual), path, f"expected {len(expected)} boxes, got {len(actual)}")
        remaining = actual.copy()
        for index, target in enumerate(expected):
            box_path = f"{path}.{index}"
            options = [(iou(target["box"], box["box"]), i, box) for i, box in enumerate(remaining)
                       if target["class_id"] == box["class_id"]]
            if not options:
                self.check(False, box_path, f"missing class {target['class_id']}")
                continue
            overlap, matched, box = max(options, key=lambda match: match[0])
            remaining.pop(matched)
            self.matched_boxes += 1
            self.min_box_iou = min(self.min_box_iou, overlap)
            self.check(overlap >= 0.95, box_path, f"box IoU {overlap:.9g} < 0.95")
            self.check(box.keys() == target.keys(), box_path, "box contract keys differ")
            self.tree(target["label"], box["label"], f"{box_path}.label")
            self.numeric(target["confidence"], box["confidence"], f"{box_path}.confidence", "yolo_confidence", 0.01)

    def tree(self, expected, actual, path):
        field = path.rsplit(".", 1)[-1]
        if field == "yolo_boxes":
            self.boxes(expected, actual, path)
            return
        if field.endswith("_base64") and isinstance(expected, str) and expected:
            try:
                reference = rgb_jpeg(expected)
                overlay = rgb_jpeg(actual)
                self.check(reference.shape == overlay.shape, path, "overlay dimensions differ")
                self.jpeg_count += 1
                self.jpeg_bytes_equal += int(expected == actual)
                if reference.shape == overlay.shape:
                    key = f"{field}_decoded_mae"
                    error = float(np.abs(reference - overlay).mean()) / 255
                    self.max_errors[key] = max(self.max_errors.get(key, 0.0), error)
            except (OSError, ValueError, TypeError) as error:
                self.check(False, path, str(error))
            return
        if isinstance(expected, dict):
            if not isinstance(actual, dict):
                self.check(False, path, "expected an object")
                return
            self.check(expected.keys() == actual.keys(), path,
                       f"missing {sorted(expected.keys() - actual.keys())}, extra {sorted(actual.keys() - expected.keys())}")
            for key in expected.keys() & actual.keys():
                self.tree(expected[key], actual[key], f"{path}.{key}")
            return
        if isinstance(expected, list):
            if not isinstance(actual, list):
                self.check(False, path, "expected an array")
                return
            self.check(len(actual) == len(expected), path, "array length differs")
            if field == "crop_box_xyxy":
                for i, (left, right) in enumerate(zip(expected, actual)):
                    self.numeric(left, right, f"{path}.{i}", "crop_box_pixels", 1)
            else:
                for i, (left, right) in enumerate(zip(expected, actual)):
                    self.tree(left, right, f"{path}.{i}")
            return
        if type(expected) in (int, float):
            if field in {"lesion_pixels", "lesion_ratio", "mask_union_pixels", "area_fraction", "pixels"}:
                self.area(expected, actual, path)
                return
            metric, size = self.probability_metric(field, path)
            if metric:
                self.numeric(expected, actual, path, metric, self.tolerance[metric], scale=size)
                return
        self.check(expected == actual and isinstance(actual, type(expected)), path, f"{expected!r} → {actual!r}")

    @staticmethod
    def probability_metric(field, path):
        if ".all_probs." in path or path.endswith(".response.confidence"):
            return "eyepacs", 100 if field == "confidence" else 1
        if ".quality.probabilities." in path or path.endswith(".quality.confidence"):
            return "eyeq", 1
        if field in {"raw_cam_max", "cam_min", "cam_max", "cam_mean"}:
            return "eyepacs", 1
        if field == "max_probability":
            return "segformer", 1
        if ".retfound_probabilities." in path or ".target_predictions." in path:
            return "retfound", 1
        if ".clinical_probabilities." in path:
            return "clinical_head", 1
        if field in {"score", "score_pct", "clinical_score", "image_score"}:
            metric = "clinical_head" if ".clinical_tabular." in path or field == "clinical_score" else "retfound"
            return metric, 100 if field == "score_pct" else 1
        return None, 1

    def sample(self, name, expected, actual):
        self.tree(expected["expected_outcome"], actual["outcome"], f"{name}.outcome")
        if expected["expected_outcome"] != actual["outcome"]:
            return
        if expected["expected_outcome"] == "REJECTED":
            self.tree(expected["rejection"]["detail"], actual["detail"], f"{name}.detail")
            return

        self.tree(expected["inference_response"], actual["response"], f"{name}.response")
        cam = {key: value for key, value in expected["raw_models"]["gradcam"].items()
               if key != "overlay_b64_sha256"}
        self.tree(cam, actual["gradcam"], f"{name}.gradcam")
        for expected_name, actual_name in [
            ("retfound", "retfound_probabilities"),
            ("clinical_head", "clinical_probabilities"),
        ]:
            self.tree(expected["raw_models"][expected_name]["probs"],
                      actual[actual_name], f"{name}.{actual_name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("golden", type=Path)
    parser.add_argument("capture", type=Path)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()

    golden = load_json(args.golden)["samples"]
    outputs = load_json(args.capture)
    comparison = Comparison(load_json(args.manifest))
    comparison.check(golden.keys() == outputs.keys(), "samples", "sample IDs differ")
    for name in sorted(golden.keys() & outputs.keys()):
        comparison.sample(name, golden[name], outputs[name])
    report = {
        "pass": not comparison.failures,
        "samples": len(outputs),
        "checked_fields": comparison.checked,
        "failed_fields": len(comparison.failures),
        "max_errors": {key: value if math.isfinite(value) else "infinite"
                       for key, value in comparison.max_errors.items()},
        "yolo_matched_boxes": comparison.matched_boxes,
        "yolo_min_box_iou": comparison.min_box_iou,
        "jpeg_payloads_checked": comparison.jpeg_count,
        "jpeg_byte_identical": comparison.jpeg_bytes_equal,
        "failures": sorted(comparison.failures, key=lambda failure: failure["field"]),
    }
    if args.report:
        args.report.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({key: value for key, value in report.items() if key != "failures"}, indent=2))
    for failure in report["failures"]:
        print(f"{failure['field']}: {failure['detail']}")
    return 0 if report["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
