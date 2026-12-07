#!/usr/bin/env python3
"""
ONE-SHOT LOCKED FINAL EVALUATION on Quarantined 46-Record RET-Amrita Test Set.

CRITICAL PROTOCOL:
- Run ONLY ONCE after model selection and `artifacts/ml-service-rs/models/fusion_calibrator.json`
  are completely frozen based strictly on the 184-record development nested CV.
- Evaluates both:
  (A) Full quarantined test set (n=46)
  (B) Duplicate-excluded test set (n=41), removing the 5 documented cross-split
      duplicate test endpoints from DATA_SPLIT_EXECUTION_TRACE.md:
      record_id in {'70', '93', '165', '228', '229'}.
"""

import base64
import csv
import hashlib
import json
import math
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np

from train_and_ablate import (
    ARTIFACT_PATH,
    CLINICAL_FEATURES,
    DEV_FEATURES_PATH,
    TARGETS,
    build_feature_matrix,
    evaluate_predictions,
    fit_frozen_final_model,
    load_dev_dataset,
    predict_from_spec,
)

ROOT = Path(__file__).resolve().parents[2]
FUSION_DIR = ROOT / "experiments/cardio_fusion"
SPLITS_PATH = FUSION_DIR / "raw_refs/frozen_patient_splits.csv"
MANIFEST_PATH = Path("/tmp/ret_amrita_cache/CardioVisionAI-Datasets/CVD/RET-Amrita/final/ret_amrita_manifest.csv")
IMAGES_ROOT = Path("/tmp/ret_amrita_cache/CardioVisionAI-Datasets/CVD/RET-Amrita/audit/extracted")
SERVER_URL = "http://127.0.0.1:18001/inference"
TEST_RESULTS_PATH = FUSION_DIR / "locked_test_results.json"

# 5 known cross-split duplicate test endpoints (DATA_SPLIT_EXECUTION_TRACE.md Section 3.2)
CROSS_SPLIT_DUPLICATE_TEST_IDS = {"70", "93", "165", "228", "229"}


def prob_to_logit(p: float) -> float:
    p_clip = min(max(float(p), 1e-6), 1.0 - 1e-6)
    return math.log(p_clip / (1.0 - p_clip))


def call_inference(opener: urllib.request.OpenerDirector, img_path: Path, age: float, sex: str) -> dict | None:
    b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
    payload = json.dumps({"image_base64": b64, "age": age, "sex": sex, "lang": "en"}).encode("utf-8")
    req = urllib.request.Request(
        SERVER_URL,
        data=payload,
        headers={"Content-Type": "application/json"},
    )
    try:
        with opener.open(req, timeout=60) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")
        print(f"  [WARN] HTTP {e.code} for {img_path.name}: {detail[:160]}", flush=True)
        return None


def extract_test_image_signals(resp: dict) -> dict[str, float]:
    probs = resp.get("all_probs") or {}
    p0 = float(probs.get("Normal", 0.0))
    p1 = float(probs.get("Mild", 0.0))
    p2 = float(probs.get("Moderate", 0.0))
    p3 = float(probs.get("Severe", 0.0))
    p4 = float(probs.get("Proliferative", 0.0))
    dr_referable_prob = p2 + p3 + p4
    dr_expected_severity = 0.0 * p0 + 1.0 * p1 + 2.0 * p2 + 3.0 * p3 + 4.0 * p4

    seg_summary = resp.get("segformer_summary") or {}
    lesion_ratio = float(seg_summary.get("lesion_ratio", 0.0) or 0.0)
    segformer_log_area_burden = math.log(1.0 + 1000.0 * max(0.0, lesion_ratio))

    yolo_boxes = resp.get("yolo_boxes") or []
    vb_count = float(sum(1 for b in yolo_boxes if int(b.get("class_id", -1)) == 3))

    vb = resp.get("vascular_biomarkers") or {}
    def _opt(val):
        return float(val) if val is not None else float("nan")

    cvd_exp = resp.get("cvd_experimental") or {}
    t_preds = cvd_exp.get("target_predictions") or {}
    retf_cvd = float(t_preds.get("cvd", 0.5))
    retf_cad = float(t_preds.get("cad", 0.5))
    retf_stroke = float(t_preds.get("stroke", 0.5))

    # Also capture legacy production heuristic blend for direct before/after comparison
    legacy_fusion = (cvd_exp.get("multimodal_fusion") or {}).get("targets") or {}
    legacy_cvd = float((legacy_fusion.get("CVD") or {}).get("score", retf_cvd))
    legacy_cad = float((legacy_fusion.get("CAD") or {}).get("score", retf_cad))
    legacy_stroke = float((legacy_fusion.get("Stroke") or {}).get("score", retf_stroke))

    return {
        "dr_referable_prob": dr_referable_prob,
        "dr_expected_severity": dr_expected_severity,
        "segformer_log_area_burden": segformer_log_area_burden,
        "yolo_venous_beading_count": vb_count,
        "vad": _opt(vb.get("vad")),
        "fractal_dimension_skeleton": _opt(vb.get("fractal_dimension_skeleton")),
        "tortuosity_wmean": _opt(vb.get("tortuosity_wmean")),
        "mean_caliber_fov_pct": _opt(vb.get("mean_caliber_fov_pct")),
        "retfound_prob_CVD": retf_cvd,
        "retfound_prob_CAD": retf_cad,
        "retfound_prob_Stroke": retf_stroke,
        "retfound_logit_CVD": prob_to_logit(retf_cvd),
        "retfound_logit_CAD": prob_to_logit(retf_cad),
        "retfound_logit_Stroke": prob_to_logit(retf_stroke),
        "legacy_blend_CVD": legacy_cvd,
        "legacy_blend_CAD": legacy_cad,
        "legacy_blend_Stroke": legacy_stroke,
    }


def main():
    assert ARTIFACT_PATH.is_file(), f"Frozen artifact missing: {ARTIFACT_PATH}"
    artifact_bytes = ARTIFACT_PATH.read_bytes()
    artifact_sha256 = hashlib.sha256(artifact_bytes).hexdigest()
    artifact = json.loads(artifact_bytes.decode("utf-8"))
    print(f"Loaded frozen artifact: {ARTIFACT_PATH} (SHA-256: {artifact_sha256})", flush=True)

    # Also fit frozen Clinical-only comparator strictly on 184 dev records for fair test comparison
    dev_rows, dev_folds = load_dev_dataset()
    l2_grid = [{"C": c, "l1_ratio": 0.0} for c in [0.005, 0.01, 0.03, 0.1, 0.3, 1.0, 3.0]]
    clin_specs = {}
    for t in TARGETS:
        y_dev = np.array([int(r[t]) for r in dev_rows], dtype=int)
        X_dev_clin = build_feature_matrix(dev_rows, CLINICAL_FEATURES, t)
        clin_specs[t] = fit_frozen_final_model(X_dev_clin, y_dev, dev_folds, l2_grid, CLINICAL_FEATURES, cal_mode="platt")

    # Unseal quarantined 46-record test set ONCE
    splits = list(csv.DictReader(open(SPLITS_PATH)))
    test_ids = {str(r["record_id"]) for r in splits if r["split"] == "test"}
    assert len(test_ids) == 46, f"Expected 46 test records, got {len(test_ids)}"
    assert CROSS_SPLIT_DUPLICATE_TEST_IDS.issubset(test_ids)

    manifest = list(csv.DictReader(open(MANIFEST_PATH)))
    test_manifest = [r for r in manifest if str(r["record_id"]) in test_ids]
    print(f"Unsealing quarantined test split ONCE: {len(test_ids)} records, {len(test_manifest)} images", flush=True)

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    by_rid = defaultdict(list)
    meta_by_rid = {}
    t0 = time.time()
    for idx, row in enumerate(test_manifest, start=1):
        rid = str(row["record_id"])
        age = float(row["age"])
        sex_str = str(row["gender"]).strip().lower()
        sex_male = 1.0 if sex_str == "male" else 0.0
        cad = 1 if str(row["cad"]).strip().lower() == "yes" else 0
        stroke = 1 if str(row["stroke"]).strip().lower() == "yes" else 0
        cvd = 1 if (cad or stroke) else 0
        meta_by_rid[rid] = {"age": age, "sex_male": sex_male, "CVD": cvd, "CAD": cad, "Stroke": stroke}

        resp = call_inference(opener, IMAGES_ROOT / row["archive_path"], age, sex_str)
        if resp is not None:
            by_rid[rid].append(extract_test_image_signals(resp))
        if idx % 25 == 0 or idx == len(test_manifest):
            print(f"  [{idx}/{len(test_manifest)}] elapsed={time.time()-t0:.1f}s", flush=True)

    # Aggregate per test record_id
    test_records = []
    signal_keys = [
        "dr_referable_prob",
        "dr_expected_severity",
        "segformer_log_area_burden",
        "yolo_venous_beading_count",
        "vad",
        "fractal_dimension_skeleton",
        "tortuosity_wmean",
        "mean_caliber_fov_pct",
        "retfound_prob_CVD",
        "retfound_prob_CAD",
        "retfound_prob_Stroke",
        "retfound_logit_CVD",
        "retfound_logit_CAD",
        "retfound_logit_Stroke",
        "legacy_blend_CVD",
        "legacy_blend_CAD",
        "legacy_blend_Stroke",
    ]
    for rid in sorted(test_ids, key=lambda x: int(x)):
        imgs = by_rid.get(rid, [])
        agg = {}
        for k in signal_keys:
            vals = [x[k] for x in imgs if math.isfinite(x[k])]
            agg[k] = float(np.mean(vals)) if vals else None
        # Compute record-level RETFound logit from record-mean probability (matching OOF aggregation)
        for t in TARGETS:
            p_mean = agg[f"retfound_prob_{t}"]
            agg[f"retfound_logit_{t}"] = prob_to_logit(p_mean) if p_mean is not None else 0.0
        rec = {
            "record_id": rid,
            "is_cross_split_duplicate": rid in CROSS_SPLIT_DUPLICATE_TEST_IDS,
            "n_images_ok": len(imgs),
            **meta_by_rid[rid],
            **agg,
        }
        test_records.append(rec)

    def eval_subset(subset: list[dict], subset_name: str) -> dict[str, Any]:
        out = {"n_records": len(subset), "targets": {}}
        print(f"\n=== LOCKED TEST EVALUATION: {subset_name} (n={len(subset)}) ===")
        for t in TARGETS:
            y = np.array([r[t] for r in subset], dtype=int)
            p_clin, p_retf, p_legacy, p_full, p_nodemo = [], [], [], [], []
            for r in subset:
                x_full = {
                    "age": r["age"],
                    "sex_male": r["sex_male"],
                    "retfound_logit_CVD": r["retfound_logit_CVD"],
                    "retfound_logit_CAD": r["retfound_logit_CAD"],
                    "retfound_logit_Stroke": r["retfound_logit_Stroke"],
                }
                p_clin.append(predict_from_spec(clin_specs[t], x_full)["probability"])
                p_retf.append(float(r[f"retfound_prob_{t}"]))
                p_legacy.append(float(r[f"legacy_blend_{t}"]))
                p_full.append(predict_from_spec(artifact["full"][t], x_full)["probability"])
                p_nodemo.append(predict_from_spec(artifact["no_demographics"][t], x_full)["probability"])

            out["targets"][t] = {
                "clinical_only": evaluate_predictions(y, np.array(p_clin)),
                "retfound_only": evaluate_predictions(y, np.array(p_retf)),
                "legacy_heuristic_blend": evaluate_predictions(y, np.array(p_legacy)),
                "calibrated_stacker_full": evaluate_predictions(y, np.array(p_full)),
                "calibrated_stacker_no_demo": evaluate_predictions(y, np.array(p_nodemo)),
            }

            print(f"\n  Target: {t} (pos={int(y.sum())}/{len(y)})")
            for label, key in [
                ("Clinical Only (Age+Sex)", "clinical_only"),
                ("RETFound Only (Fold-0)", "retfound_only"),
                ("Legacy 0.85/0.15 Blend", "legacy_heuristic_blend"),
                ("Calibrated Stacker (Full)", "calibrated_stacker_full"),
                ("Calibrated Stacker (No-Demo)", "calibrated_stacker_no_demo"),
            ]:
                m = out["targets"][t][key]
                print(
                    f"    {label:<30} "
                    f"AUROC={m['auroc']:.4f} [{m['auroc_95ci'][0]:.3f},{m['auroc_95ci'][1]:.3f}]  "
                    f"AUPRC={m['auprc']:.4f} [{m['auprc_95ci'][0]:.3f},{m['auprc_95ci'][1]:.3f}]  "
                    f"Brier={m['brier']:.4f}  ECE={m['ece']:.4f}"
                )
        return out

    full_46 = eval_subset(test_records, "Full Quarantined Test (n=46)")
    clean_41 = eval_subset(
        [r for r in test_records if not r["is_cross_split_duplicate"]],
        "Duplicate-Excluded Test (n=41)",
    )

    payload = {
        "artifact_path": str(ARTIFACT_PATH.relative_to(ROOT)),
        "artifact_sha256": artifact_sha256,
        "excluded_duplicate_test_ids": sorted(CROSS_SPLIT_DUPLICATE_TEST_IDS, key=int),
        "full_46": full_46,
        "duplicate_excluded_41": clean_41,
    }
    TEST_RESULTS_PATH.write_text(json.dumps(payload, indent=2))
    print(f"\nSaved locked one-shot test evaluation to {TEST_RESULTS_PATH}")


if __name__ == "__main__":
    main()
