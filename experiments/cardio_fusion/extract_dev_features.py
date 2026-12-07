#!/usr/bin/env python3
"""
Leak-Free Feature Extraction for RET-Amrita Development Split (184 records, 401 images).

Quarantine Guard:
- Strictly filters to split == 'development' (184 records) from frozen_patient_splits.csv.
- Never opens, reads, or runs inference on the 46 quarantined test records.
- Extracts ONLY frozen ocular pathology (EyePACS, SegFormer, YOLO) and classical
  Phase 1 vascular morphometry from the native Rust Core ML server (127.0.0.1:18001).
- NEVER uses Fold-0 RETFound predictions on development records; joins strict 5-fold
  Out-Of-Fold (OOF) RETFound logits from retfound_v3_20261031_oof.csv.
"""

import base64
import csv
import json
import math
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
FUSION_DIR = ROOT / "experiments/cardio_fusion"
SPLITS_PATH = FUSION_DIR / "raw_refs/frozen_patient_splits.csv"
RETFOUND_OOF_PATH = FUSION_DIR / "raw_refs/retfound_v3_20261031_oof.csv"
MANIFEST_PATH = Path("/tmp/ret_amrita_cache/CardioVisionAI-Datasets/CVD/RET-Amrita/final/ret_amrita_manifest.csv")
IMAGES_ROOT = Path("/tmp/ret_amrita_cache/CardioVisionAI-Datasets/CVD/RET-Amrita/audit/extracted")
SERVER_URL = "http://127.0.0.1:18001/inference"


def prob_to_logit(p: float) -> float:
    p_clip = min(max(float(p), 1e-6), 1.0 - 1e-6)
    return math.log(p_clip / (1.0 - p_clip))


def call_inference(opener: urllib.request.OpenerDirector, img_path: Path) -> dict | None:
    b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
    payload = json.dumps({"image_base64": b64, "lang": "en"}).encode("utf-8")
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


def extract_image_features(resp: dict) -> dict:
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

    per_class_area = {"EX": 0.0, "SE": 0.0, "MA": 0.0, "HE": 0.0}
    for f in resp.get("segformer_findings") or []:
        cls = f.get("class")
        if cls in per_class_area:
            per_class_area[cls] = float(f.get("area_fraction", 0.0) or 0.0)

    yolo_boxes = resp.get("yolo_boxes") or []
    vb_count = sum(1 for b in yolo_boxes if int(b.get("class_id", -1)) == 3)
    vb_flag = 1.0 if vb_count > 0 else 0.0

    vb = resp.get("vascular_biomarkers") or {}
    def _opt_float(val):
        return float(val) if val is not None else float("nan")

    return {
        "dr_referable_prob": dr_referable_prob,
        "dr_expected_severity": dr_expected_severity,
        "segformer_lesion_ratio": lesion_ratio,
        "segformer_log_area_burden": segformer_log_area_burden,
        "seg_ex_area": per_class_area["EX"],
        "seg_se_area": per_class_area["SE"],
        "seg_ma_area": per_class_area["MA"],
        "seg_he_area": per_class_area["HE"],
        "yolo_venous_beading_count": float(vb_count),
        "yolo_venous_beading_flag": vb_flag,
        "vad": _opt_float(vb.get("vad")),
        "fractal_dimension_skeleton": _opt_float(vb.get("fractal_dimension_skeleton")),
        "tortuosity_wmean": _opt_float(vb.get("tortuosity_wmean")),
        "mean_caliber_fov_pct": _opt_float(vb.get("mean_caliber_fov_pct")),
    }


def main():
    # 1. Load frozen splits (strictly quarantine test records)
    splits = list(csv.DictReader(open(SPLITS_PATH)))
    dev_folds = {str(r["record_id"]): int(r["cv_fold"]) for r in splits if r["split"] == "development"}
    test_ids = {str(r["record_id"]) for r in splits if r["split"] == "test"}
    assert len(dev_folds) == 184, f"Expected 184 dev records, got {len(dev_folds)}"
    assert len(test_ids) == 46, f"Expected 46 test records, got {len(test_ids)}"
    assert dev_folds.keys().isdisjoint(test_ids), "Dev and test IDs overlap!"

    # 2. Load strict 5-fold OOF RETFound predictions (184 dev records)
    oof_rows = list(csv.DictReader(open(RETFOUND_OOF_PATH)))
    assert len(oof_rows) == 184, f"Expected 184 OOF rows, got {len(oof_rows)}"
    oof_by_id = {}
    for r in oof_rows:
        rid = str(r["record_id"])
        assert rid in dev_folds, f"OOF record_id {rid} not in dev split!"
        assert int(r["fold"]) == dev_folds[rid], f"Fold mismatch for {rid}"
        oof_by_id[rid] = {
            "CVD": int(r["CVD_actual"]),
            "CAD": int(r["CAD_actual"]),
            "Stroke": int(r["Stroke_actual"]),
            "retfound_oof_prob_CVD": float(r["CVD_score"]),
            "retfound_oof_prob_CAD": float(r["CAD_score"]),
            "retfound_oof_prob_Stroke": float(r["Stroke_score"]),
            "retfound_oof_logit_CVD": prob_to_logit(float(r["CVD_score"])),
            "retfound_oof_logit_CAD": prob_to_logit(float(r["CAD_score"])),
            "retfound_oof_logit_Stroke": prob_to_logit(float(r["Stroke_score"])),
        }

    # 3. Filter manifest to DEV ONLY
    manifest = list(csv.DictReader(open(MANIFEST_PATH)))
    dev_manifest = [r for r in manifest if str(r["record_id"]) in dev_folds]
    assert len(dev_manifest) == 401, f"Expected 401 dev images, got {len(dev_manifest)}"

    # Resume support if partially extracted
    img_out_path = FUSION_DIR / "dev_image_features.csv"
    existing = {}
    if img_out_path.exists():
        for r in csv.DictReader(open(img_out_path)):
            existing[r["image_id"]] = r
        print(f"Loaded {len(existing)} already-extracted dev image rows.", flush=True)

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    t0 = time.time()
    image_records = []
    rejected_count = 0

    feature_keys = [
        "dr_referable_prob",
        "dr_expected_severity",
        "segformer_lesion_ratio",
        "segformer_log_area_burden",
        "seg_ex_area",
        "seg_se_area",
        "seg_ma_area",
        "seg_he_area",
        "yolo_venous_beading_count",
        "yolo_venous_beading_flag",
        "vad",
        "fractal_dimension_skeleton",
        "tortuosity_wmean",
        "mean_caliber_fov_pct",
    ]
    img_fieldnames = ["image_id", "record_id", "cv_fold", "archive_path", "status"] + feature_keys

    for idx, row in enumerate(dev_manifest, start=1):
        img_id = str(row["image_id"])
        rid = str(row["record_id"])
        assert rid not in test_ids, "Quarantine violation!"

        if img_id in existing:
            image_records.append(existing[img_id])
            continue

        img_path = IMAGES_ROOT / row["archive_path"]
        resp = call_inference(opener, img_path)
        if resp is None:
            rejected_count += 1
            rec = {
                "image_id": img_id,
                "record_id": rid,
                "cv_fold": dev_folds[rid],
                "archive_path": row["archive_path"],
                "status": "REJECTED",
            }
            for k in feature_keys:
                rec[k] = ""
        else:
            feats = extract_image_features(resp)
            rec = {
                "image_id": img_id,
                "record_id": rid,
                "cv_fold": dev_folds[rid],
                "archive_path": row["archive_path"],
                "status": "OK",
                **{k: ("" if math.isnan(v) else f"{v:.8f}") for k, v in feats.items()},
            }
        image_records.append(rec)

        if idx % 25 == 0 or idx == len(dev_manifest):
            elapsed = time.time() - t0
            done_new = idx - len(existing)
            rate = done_new / elapsed if elapsed > 0 and done_new > 0 else 0.0
            print(f"[{idx}/{len(dev_manifest)}] elapsed={elapsed:.1f}s rate={rate:.2f} img/s rejected={rejected_count}", flush=True)
            with open(img_out_path, "w", newline="") as f:
                w = csv.DictWriter(f, fieldnames=img_fieldnames)
                w.writeheader()
                w.writerows(image_records)

    # 4. Aggregate per record_id (184 dev records)
    demo_by_id = {}
    for row in dev_manifest:
        rid = str(row["record_id"])
        age = float(row["age"])
        sex_str = str(row["gender"]).strip().lower()
        assert sex_str in {"male", "female"}, f"Unexpected gender {sex_str} for {rid}"
        sex_male = 1.0 if sex_str == "male" else 0.0
        cad = 1 if str(row["cad"]).strip().lower() == "yes" else 0
        stroke = 1 if str(row["stroke"]).strip().lower() == "yes" else 0
        cvd = 1 if (cad or stroke) else 0
        # Sanity check labels match OOF file
        assert oof_by_id[rid]["CVD"] == cvd
        assert oof_by_id[rid]["CAD"] == cad
        assert oof_by_id[rid]["Stroke"] == stroke
        demo_by_id[rid] = {"age": age, "sex_male": sex_male}

    by_rid = defaultdict(list)
    for rec in image_records:
        if rec["status"] == "OK":
            by_rid[str(rec["record_id"])].append(rec)

    rec_fieldnames = [
        "record_id",
        "cv_fold",
        "n_images_ok",
        "CVD",
        "CAD",
        "Stroke",
        "age",
        "sex_male",
    ] + feature_keys + [
        "retfound_oof_prob_CVD",
        "retfound_oof_prob_CAD",
        "retfound_oof_prob_Stroke",
        "retfound_oof_logit_CVD",
        "retfound_oof_logit_CAD",
        "retfound_oof_logit_Stroke",
    ]

    record_rows = []
    missing_img_rids = []
    for rid in sorted(dev_folds.keys(), key=lambda x: int(x)):
        ok_imgs = by_rid.get(rid, [])
        if not ok_imgs:
            missing_img_rids.append(rid)
        agg = {}
        for k in feature_keys:
            vals = [float(r[k]) for r in ok_imgs if r[k] not in ("", None)]
            agg[k] = float(np.mean(vals)) if vals else float("nan")
        row_out = {
            "record_id": rid,
            "cv_fold": dev_folds[rid],
            "n_images_ok": len(ok_imgs),
            "CVD": oof_by_id[rid]["CVD"],
            "CAD": oof_by_id[rid]["CAD"],
            "Stroke": oof_by_id[rid]["Stroke"],
            "age": f"{demo_by_id[rid]['age']:.4f}",
            "sex_male": f"{demo_by_id[rid]['sex_male']:.1f}",
            **{k: ("" if math.isnan(v) else f"{v:.8f}") for k, v in agg.items()},
            "retfound_oof_prob_CVD": f"{oof_by_id[rid]['retfound_oof_prob_CVD']:.8f}",
            "retfound_oof_prob_CAD": f"{oof_by_id[rid]['retfound_oof_prob_CAD']:.8f}",
            "retfound_oof_prob_Stroke": f"{oof_by_id[rid]['retfound_oof_prob_Stroke']:.8f}",
            "retfound_oof_logit_CVD": f"{oof_by_id[rid]['retfound_oof_logit_CVD']:.8f}",
            "retfound_oof_logit_CAD": f"{oof_by_id[rid]['retfound_oof_logit_CAD']:.8f}",
            "retfound_oof_logit_Stroke": f"{oof_by_id[rid]['retfound_oof_logit_Stroke']:.8f}",
        }
        record_rows.append(row_out)

    rec_out_path = FUSION_DIR / "dev_record_features.csv"
    with open(rec_out_path, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=rec_fieldnames)
        w.writeheader()
        w.writerows(record_rows)

    print(f"DONE! Saved {len(record_rows)} dev records to {rec_out_path}.", flush=True)
    print(f"Records with 0 OK images: {len(missing_img_rids)} {missing_img_rids}", flush=True)


if __name__ == "__main__":
    main()
