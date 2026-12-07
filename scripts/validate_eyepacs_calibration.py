"""Validation-only comparison of unweighted vs post-hoc weighted EyePACS DR predictions.

Strictly enforces split == 'val' so held-out test data is never accessed or tuned on.
Computes class-level sensitivity, specificity, F1, macro-F1, QWK, Brier score, and ECE.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any, Dict, Iterable, List, Sequence, Tuple

import numpy as np

DR_CLASSES: List[str] = ["Normal", "Mild", "Moderate", "Severe", "Proliferative"]
DEFAULT_CALIB_WEIGHTS = np.array([1.0, 2.50, 1.0, 2.00, 1.0], dtype=np.float64)
DEFAULT_DATASET_DIR = Path("/Users/mohammedalshourati/CardioVisionAI-Datasets/EyePACS")
DEFAULT_CHECKPOINT_PATH = (
    Path(__file__).resolve().parent.parent
    / "artifacts/ml-service/checkpoints/eyepacs/best_primary.pt"
)


def sha256_file(path: Path) -> str:
    """Compute SHA-256 digest of a file using fixed-size chunks."""
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(2 * 1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def ensure_validation_only_splits(splits: Iterable[str]) -> None:
    """Reject any split value other than 'val' or 'validation' to prevent test leakage."""
    allowed = {"val", "validation"}
    for raw_split in splits:
        normalized = str(raw_split).strip().lower()
        if normalized not in allowed:
            raise ValueError(
                f"Blocked non-validation split '{raw_split}': calibration evaluation "
                "must only use held-out validation rows and never test data."
            )


def quadratic_weighted_kappa(y_true: np.ndarray, y_pred: np.ndarray, num_classes: int = 5) -> float:
    """Compute quadratic weighted Cohen's kappa without external sklearn dependency."""
    y_true = np.asarray(y_true, dtype=np.int64)
    y_pred = np.asarray(y_pred, dtype=np.int64)
    n = len(y_true)
    if n == 0:
        raise ValueError("Empty labels array.")

    obs = np.zeros((num_classes, num_classes), dtype=np.float64)
    for t, p in zip(y_true, y_pred):
        obs[t, p] += 1.0

    idx = np.arange(num_classes, dtype=np.float64)
    weights = ((idx[:, None] - idx[None, :]) ** 2) / ((num_classes - 1) ** 2)

    hist_true = obs.sum(axis=1)
    hist_pred = obs.sum(axis=0)
    expected = np.outer(hist_true, hist_pred) / float(n)

    denom = float((weights * expected).sum())
    if denom == 0.0:
        return 0.0
    return float(1.0 - (weights * obs).sum() / denom)


def expected_calibration_error(
    probs: np.ndarray,
    y_true: np.ndarray,
    y_pred: np.ndarray | None = None,
    n_bins: int = 10,
) -> float:
    """Compute top-label expected calibration error (ECE) using confidence of chosen/top class."""
    probs = np.asarray(probs, dtype=np.float64)
    y_true = np.asarray(y_true, dtype=np.int64)
    if y_pred is None:
        y_pred = np.argmax(probs, axis=1)
    confidences = probs[np.arange(len(y_true)), y_pred]
    accuracies = (y_pred == y_true).astype(np.float64)

    bin_edges = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = float(len(y_true))
    for i in range(n_bins):
        lo, hi = bin_edges[i], bin_edges[i + 1]
        if i == 0:
            mask = (confidences >= lo) & (confidences <= hi)
        else:
            mask = (confidences > lo) & (confidences <= hi)
        count = int(mask.sum())
        if count > 0:
            avg_conf = float(confidences[mask].mean())
            avg_acc = float(accuracies[mask].mean())
            ece += (count / n) * abs(avg_acc - avg_conf)
    return float(ece)


def multiclass_brier_score(probs: np.ndarray, y_true: np.ndarray, num_classes: int = 5) -> float:
    """Compute multi-class Brier score matching PyTorch/sklearn summed squared probability error."""
    probs = np.asarray(probs, dtype=np.float64)
    y_true = np.asarray(y_true, dtype=np.int64)
    one_hot = np.eye(num_classes, dtype=np.float64)[y_true]
    return float(np.mean(np.sum((probs - one_hot) ** 2, axis=1)))


def compute_classification_metrics(
    probs: np.ndarray,
    y_true: np.ndarray,
    weights: np.ndarray | None = None,
) -> Dict[str, Any]:
    """Compute class sensitivity/specificity/F1, macro-F1, QWK, Brier, and ECE for raw or weighted predictions."""
    probs = np.asarray(probs, dtype=np.float64)
    y_true = np.asarray(y_true, dtype=np.int64)
    num_classes = probs.shape[1]

    if weights is not None:
        weights_arr = np.asarray(weights, dtype=np.float64)
        scores = probs * weights_arr[None, :]
        y_pred = np.argmax(scores, axis=1)
        row_sums = scores.sum(axis=1, keepdims=True)
        eval_probs = np.divide(scores, row_sums, out=np.zeros_like(scores), where=row_sums > 0)
    else:
        y_pred = np.argmax(probs, axis=1)
        eval_probs = probs

    cm = np.zeros((num_classes, num_classes), dtype=np.int64)
    for t, p in zip(y_true, y_pred):
        cm[t, p] += 1

    per_class: Dict[str, Dict[str, float]] = {}
    f1_values: List[float] = []
    for c, label in enumerate(DR_CLASSES[:num_classes]):
        tp = int(cm[c, c])
        fn = int(cm[c, :].sum() - tp)
        fp = int(cm[:, c].sum() - tp)
        tn = int(cm.sum() - tp - fn - fp)
        sens = float(tp / (tp + fn)) if (tp + fn) > 0 else 0.0
        spec = float(tn / (tn + fp)) if (tn + fp) > 0 else 0.0
        prec = float(tp / (tp + fp)) if (tp + fp) > 0 else 0.0
        f1 = float(2 * tp / (2 * tp + fp + fn)) if (2 * tp + fp + fn) > 0 else 0.0
        f1_values.append(f1)
        per_class[label] = {
            "support": int(cm[c, :].sum()),
            "sensitivity": round(sens, 6),
            "specificity": round(spec, 6),
            "precision": round(prec, 6),
            "f1": round(f1, 6),
        }

    return {
        "n_samples": int(len(y_true)),
        "qwk": round(quadratic_weighted_kappa(y_true, y_pred, num_classes=num_classes), 6),
        "macro_f1": round(float(np.mean(f1_values)), 6),
        "brier_raw_probs": round(multiclass_brier_score(probs, y_true, num_classes=num_classes), 6),
        "brier_renormalized": round(multiclass_brier_score(eval_probs, y_true, num_classes=num_classes), 6),
        "ece_10bin_raw_top_class": round(expected_calibration_error(probs, y_true, y_pred=y_pred, n_bins=10), 6),
        "ece_15bin_raw_top_class": round(expected_calibration_error(probs, y_true, y_pred=y_pred, n_bins=15), 6),
        "ece_10bin_renormalized": round(expected_calibration_error(eval_probs, y_true, y_pred=y_pred, n_bins=10), 6),
        "ece_15bin_renormalized": round(expected_calibration_error(eval_probs, y_true, y_pred=y_pred, n_bins=15), 6),
        "per_class": per_class,
        "confusion_matrix": cm.tolist(),
    }


def evaluate_calibration_arrays(
    probs: np.ndarray,
    y_true: np.ndarray,
    splits: Sequence[str],
    calib_weights: Sequence[float] = DEFAULT_CALIB_WEIGHTS,
) -> Dict[str, Any]:
    """Compare raw argmax vs weighted classification on strictly verified validation samples."""
    ensure_validation_only_splits(splits)
    if len(splits) != len(y_true) or probs.shape[0] != len(y_true):
        raise ValueError("Mismatched array lengths between probs, labels, and splits.")

    raw_metrics = compute_classification_metrics(probs, y_true, weights=None)
    weighted_metrics = compute_classification_metrics(probs, y_true, weights=np.asarray(calib_weights, dtype=np.float64))

    return {
        "status": "EVALUATED_VALIDATION_ONLY",
        "weights": [float(w) for w in calib_weights],
        "raw_argmax": raw_metrics,
        "weighted_argmax": weighted_metrics,
        "deltas_weighted_minus_raw": {
            "qwk": round(weighted_metrics["qwk"] - raw_metrics["qwk"], 6),
            "macro_f1": round(weighted_metrics["macro_f1"] - raw_metrics["macro_f1"], 6),
            "ece_10bin_raw_top_class": round(
                weighted_metrics["ece_10bin_raw_top_class"] - raw_metrics["ece_10bin_raw_top_class"], 6
            ),
            "ece_10bin_renormalized": round(
                weighted_metrics["ece_10bin_renormalized"] - raw_metrics["ece_10bin_renormalized"], 6
            ),
        },
    }


def inspect_checkpoint_summary(checkpoint_path: Path) -> Dict[str, Any]:
    """Read EyePACS checkpoint summary without modifying weights or claiming per-sample logits."""
    import torch

    if not checkpoint_path.exists():
        raise FileNotFoundError(f"EyePACS checkpoint not found: {checkpoint_path}")
    ckpt = torch.load(checkpoint_path, map_location="cpu", weights_only=False)
    return {
        "checkpoint_path": str(checkpoint_path),
        "sha256": sha256_file(checkpoint_path),
        "arm_id": ckpt.get("arm_id"),
        "epoch": ckpt.get("epoch"),
        "config": ckpt.get("config"),
        "train_manifest_path": ckpt.get("train_manifest_path"),
        "recorded_val_metrics": ckpt.get("metrics"),
        "contains_per_sample_val_probs": False,
    }


def main(argv: List[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validation-only EyePACS calibration comparison tool.")
    parser.add_argument("--checkpoint", type=Path, default=DEFAULT_CHECKPOINT_PATH)
    parser.add_argument("--dataset-dir", type=Path, default=DEFAULT_DATASET_DIR)
    parser.add_argument(
        "--probs-npz",
        type=Path,
        default=None,
        help="Optional NPZ file containing arrays: probs (N,5), labels (N,), splits (N,) strictly all 'val'.",
    )
    parser.add_argument("--strict", action="store_true", help="Exit non-zero if validation data is missing.")
    args = parser.parse_args(argv)

    ckpt_summary = inspect_checkpoint_summary(args.checkpoint)

    if args.probs_npz is not None:
        if not args.probs_npz.exists():
            print(json.dumps({"status": "BLOCKED_MISSING_PROBS_NPZ", "path": str(args.probs_npz)}, indent=2))
            return 1 if args.strict else 0
        data = np.load(args.probs_npz, allow_pickle=False)
        report = {
            "checkpoint": ckpt_summary,
            "comparison": evaluate_calibration_arrays(data["probs"], data["labels"], data["splits"]),
        }
        print(json.dumps(report, indent=2))
        return 0

    # Check if raw EyePACS validation dataset directory exists locally
    if not args.dataset_dir.exists():
        blocker = {
            "status": "BLOCKED_MISSING_VALIDATION_DATASET",
            "reason": (
                f"EyePACS validation dataset directory not found at '{args.dataset_dir}', "
                "and checkpoint only stores aggregate unweighted metrics/confusion_matrix without "
                "per-sample validation probability vectors."
            ),
            "checkpoint": ckpt_summary,
            "comparison": None,
        }
        print(json.dumps(blocker, indent=2))
        return 1 if args.strict else 0

    blocker = {
        "status": "BLOCKED_MANIFEST_OR_PROBS_REQUIRED",
        "reason": (
            f"Found dataset directory '{args.dataset_dir}', pass --probs-npz with verified split=='val' predictions "
            "or run validation export to evaluate unweighted vs weighted calibration."
        ),
        "checkpoint": ckpt_summary,
    }
    print(json.dumps(blocker, indent=2))
    return 1 if args.strict else 0


if __name__ == "__main__":
    sys.exit(main())
