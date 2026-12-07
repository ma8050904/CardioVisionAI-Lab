import sys
from pathlib import Path

import numpy as np
import pytest

SCRIPTS_DIR = Path(__file__).resolve().parents[3] / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from validate_eyepacs_calibration import (
    DEFAULT_CALIB_WEIGHTS,
    evaluate_calibration_arrays,
)


def test_validation_only_guard_rejects_test_split():
    probs = np.array([[0.7, 0.2, 0.1, 0.0, 0.0]], dtype=np.float64)
    labels = np.array([0], dtype=np.int64)
    with pytest.raises(ValueError, match="held-out validation"):
        evaluate_calibration_arrays(probs, labels, ["test"])


def test_raw_vs_weighted_comparison_computes_exact_metrics():
    # Two samples where calib_weights [1.0, 2.50, 1.0, 2.00, 1.0] flips sample 1 from Moderate -> Severe
    probs = np.array(
        [
            [0.90, 0.05, 0.03, 0.01, 0.01],
            [0.000344, 0.008888, 0.643064, 0.324348, 0.023356],
        ],
        dtype=np.float64,
    )
    labels = np.array([0, 2], dtype=np.int64)
    splits = ["val", "val"]

    report = evaluate_calibration_arrays(probs, labels, splits, calib_weights=DEFAULT_CALIB_WEIGHTS)
    assert report["status"] == "EVALUATED_VALIDATION_ONLY"
    assert report["raw_argmax"]["qwk"] == 1.0
    assert report["weighted_argmax"]["per_class"]["Moderate"]["sensitivity"] == 0.0
    assert report["weighted_argmax"]["per_class"]["Severe"]["f1"] == 0.0
    assert report["weighted_argmax"]["ece_10bin_renormalized"] > report["raw_argmax"]["ece_10bin_raw_top_class"]
    assert report["weighted_argmax"]["brier_renormalized"] > report["raw_argmax"]["brier_raw_probs"]
