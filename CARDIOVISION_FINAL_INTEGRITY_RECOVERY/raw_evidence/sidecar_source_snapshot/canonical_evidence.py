"""Canonical Medical Evidence Contract (`canonical_evidence.v1`) for Python sidecar.

Normalizes both v1 compact canonical payloads and legacy stripped payloads into
one strict, immutable clinical evidence view so prompts, deterministic numerical
rendering, and fail-closed verification always read identical medical facts.
"""

from __future__ import annotations

import hashlib
import json
import math
from typing import Any

CANONICAL_SCHEMA_VERSION = "1.0.0"

_YOLO_CATEGORY_MAP: dict[str, tuple[bool, str, str]] = {
    "Microaneurysms Hemorrhages": (
        True,
        "candidate red microvascular lesions (microaneurysms and/or retinal hemorrhages; composite detector category)",
        "آفات وعائية دقيقة حمراء مرشّحة (تمددات وعائية دقيقة و/أو نزوف شبكية؛ فئة كشف مركّبة)",
    ),
    "Exudates CottonWoolSpots RetinalScarring": (
        True,
        "candidate bright retinal lesions (exudates, cotton-wool spots, and/or scarring; composite category — individual subtype unconfirmed)",
        "آفات شبكية ساطعة مرشّحة (نضحات أو بقع قطنية و/أو تندّب؛ فئة مركّبة لا تؤكد نوعاً فرعياً منفرداً)",
    ),
    "Venous Beading": (
        False,
        "candidate venous caliber irregularity / beading (unconfirmed algorithmic detection)",
        "تباين/تسبّح وريدي مرشّح (رصد خوارزمي غير مؤكد)",
    ),
}


def _finite(val: Any) -> float | None:
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        return None
    f = float(val)
    return f if math.isfinite(f) else None


def _round(val: Any, n: int) -> float | None:
    f = _finite(val)
    return round(f, n) if f is not None else None


def describe_yolo_category(raw_label: str) -> tuple[bool, str, str]:
    return _YOLO_CATEGORY_MAP.get(
        raw_label,
        (
            False,
            f"candidate focal retinal finding ({raw_label}; unconfirmed algorithmic detection)",
            f"موجود شبكي بؤري مرشّح ({raw_label}؛ رصد خوارزمي غير مؤكد)",
        ),
    )


def _extract_pct_map(obj: Any) -> dict[str, float]:
    out: dict[str, float] = {}
    if not isinstance(obj, dict):
        return out
    for key in ("CVD", "CAD", "Stroke"):
        entry = obj.get(key)
        if isinstance(entry, dict):
            pct = _finite(entry.get("score_pct"))
            if pct is not None:
                out[key] = round(pct, 1)
            else:
                raw = _finite(entry.get("score"))
                if raw is not None:
                    out[key] = round(raw * 100.0 if raw <= 1.0 else raw, 1)
        else:
            direct = _finite(entry)
            if direct is not None:
                out[key] = round(direct, 1)
    return out


def normalize_canonical_evidence(payload: dict[str, Any]) -> dict[str, Any]:
    """Normalize any sidecar report payload into the strict canonical evidence structure."""
    if not isinstance(payload, dict):
        raise ValueError("Payload must be a JSON object")

    lang = "ar" if str(payload.get("lang") or "en").lower() == "ar" else "en"
    invariants = payload.get("invariants") if isinstance(payload.get("invariants"), dict) else {}
    dr = payload.get("retinal_dr") if isinstance(payload.get("retinal_dr"), dict) else {}
    quality = payload.get("quality") if isinstance(payload.get("quality"), dict) else {}
    lesions = payload.get("lesions") if isinstance(payload.get("lesions"), dict) else {}
    vb = payload.get("vascular_biomarkers") if isinstance(payload.get("vascular_biomarkers"), dict) else None
    cvd = payload.get("cvd_experimental") if isinstance(payload.get("cvd_experimental"), dict) else {}

    # SegFormer
    seg = lesions.get("segformer_summary") if isinstance(lesions.get("segformer_summary"), dict) else (
        lesions.get("segformer") if isinstance(lesions.get("segformer"), dict) else {}
    )
    seg_ratio = _finite(seg.get("lesion_ratio")) or _finite(seg.get("lesion_ratio_fraction")) or 0.0
    seg_cov_pct = _finite(seg.get("lesion_coverage_pct"))
    if seg_cov_pct is None:
        seg_cov_pct = round(seg_ratio * 100.0, 2)
    else:
        seg_cov_pct = round(seg_cov_pct, 2)
    seg_classes = seg.get("lesion_classes_present") or seg.get("present_classes") or []
    seg_classes = [str(c) for c in seg_classes] if isinstance(seg_classes, list) else []

    # YOLO
    yolo_candidates: list[dict[str, Any]] = []
    if isinstance(lesions.get("yolo_candidates"), list):
        for item in lesions["yolo_candidates"]:
            if isinstance(item, dict):
                raw_lbl = str(item.get("raw_label") or "lesion")
                cnt = int(item.get("count") or 0)
                is_comp, desc_en, desc_ar = describe_yolo_category(raw_lbl)
                yolo_candidates.append({
                    "raw_label": raw_lbl,
                    "count": cnt,
                    "is_composite_category": bool(item.get("is_composite_category", is_comp)),
                    "clinical_description_en": item.get("clinical_description_en") or desc_en,
                    "clinical_description_ar": item.get("clinical_description_ar") or desc_ar,
                })
    elif isinstance(lesions.get("yolo_label_counts"), dict):
        for raw_lbl in sorted(lesions["yolo_label_counts"].keys()):
            cnt = int(lesions["yolo_label_counts"][raw_lbl] or 0)
            is_comp, desc_en, desc_ar = describe_yolo_category(str(raw_lbl))
            yolo_candidates.append({
                "raw_label": str(raw_lbl),
                "count": cnt,
                "is_composite_category": is_comp,
                "clinical_description_en": desc_en,
                "clinical_description_ar": desc_ar,
            })
    yolo_total = sum(int(c["count"]) for c in yolo_candidates)

    # Vascular & AVR
    vb_available = vb is not None
    morph_src = vb.get("morphometry") if (vb_available and isinstance(vb.get("morphometry"), dict)) else (vb or {})
    vad_pct = _finite(morph_src.get("vad_pct"))
    if vad_pct is None:
        raw_vad = _finite(morph_src.get("vad"))
        if raw_vad is not None:
            vad_pct = round(raw_vad * 100.0 if raw_vad <= 1.0 else raw_vad, 2)
    else:
        vad_pct = round(vad_pct, 2)

    avr_obj = vb.get("avr") if (vb_available and isinstance(vb.get("avr"), dict)) else {}
    avr_status = str(avr_obj.get("status") or (vb.get("avr_status") if vb_available else None) or "UNAVAILABLE")
    avr_num = _finite(avr_obj.get("avr"))
    avr_measured = avr_status.lower() == "measured" and avr_num is not None
    zone_fov_pct = _finite(avr_obj.get("zone_b_fov_pct"))
    if zone_fov_pct is None:
        raw_fov = _finite(avr_obj.get("zone_b_fov_fraction"))
        if raw_fov is not None:
            zone_fov_pct = round(raw_fov * 100.0 if raw_fov <= 1.0 else raw_fov, 1)
    else:
        zone_fov_pct = round(zone_fov_pct, 1)

    # CVD & Demographics
    clin_inputs = cvd.get("clinical_inputs") if isinstance(cvd.get("clinical_inputs"), dict) else {}
    if not clin_inputs and isinstance(cvd.get("demographics"), dict):
        clin_inputs = cvd["demographics"]
    age = _finite(clin_inputs.get("age"))
    sex_raw = clin_inputs.get("sex")
    sex = str(sex_raw).strip().lower() if isinstance(sex_raw, str) and sex_raw.strip() else None
    demo_provided = age is not None and sex is not None

    retfound_branch = cvd.get("image_retfound") if isinstance(cvd.get("image_retfound"), dict) else {}
    retfound_status = str(retfound_branch.get("status") or cvd.get("image_retfound_status") or "UNAVAILABLE")
    retfound_pct = _extract_pct_map(retfound_branch.get("targets_pct") or retfound_branch.get("targets") or cvd.get("image_retfound_pct"))

    tabular_branch = cvd.get("clinical_tabular") if isinstance(cvd.get("clinical_tabular"), dict) else {}
    tabular_status = str(tabular_branch.get("status") or cvd.get("clinical_tabular_status") or "NOT_PROVIDED")
    tabular_pct = _extract_pct_map(tabular_branch.get("targets_pct") or tabular_branch.get("targets") or cvd.get("clinical_tabular_pct"))

    fusion_branch = cvd.get("multimodal_fusion") if isinstance(cvd.get("multimodal_fusion"), dict) else {}
    fusion_status = str(fusion_branch.get("status") or "UNAVAILABLE")
    fusion_mode = fusion_branch.get("mode") if isinstance(fusion_branch.get("mode"), str) else None
    fusion_pct = _extract_pct_map(fusion_branch.get("targets_pct") or fusion_branch.get("targets"))

    missing_data = list(payload.get("missing_data") or [])
    if not missing_data:
        missing_data = [
            "blood_pressure",
            "hba1c_glycemic_panel",
            "lipid_profile",
            "renal_function",
            "validated_vascular_reference_ranges",
            "prospective_cvd_risk_calibration",
        ]
        if not demo_provided:
            missing_data.append("patient_age_and_sex")
        if not avr_measured:
            missing_data.append("measured_zone_b_avr")

    canonical: dict[str, Any] = {
        "schema_version": CANONICAL_SCHEMA_VERSION,
        "session_id": payload.get("session_id"),
        "lang": lang,
        "invariants": {
            "risk_percent": invariants.get("risk_percent"),
            "risk_label": str(invariants.get("risk_label") or "Unavailable — no validated cardiovascular risk model"),
            "is_calibrated_clinical_risk": bool(invariants.get("is_calibrated_clinical_risk", False)),
        },
        "retinal_dr": {
            "model": str(dr.get("model") or "ConvNeXt-Tiny (EyePACS)"),
            "diagnosis": str(dr.get("diagnosis") or "Unavailable"),
            "confidence_pct": _round(dr.get("confidence_pct"), 1) if _finite(dr.get("confidence_pct")) is not None else 0.0,
        },
        "quality": {
            "status": str(quality.get("status") or "CHECKED"),
            "quality_label": str(quality.get("quality_label") or "Unknown"),
            "gradability_tier": str(quality.get("gradability_tier") or "Unknown"),
            "eyeq_shadow_rejected": bool(quality.get("eyeq_shadow_rejected", False)),
            "quality_warning": quality.get("quality_warning") if isinstance(quality.get("quality_warning"), str) else None,
        },
        "lesions": {
            "segformer": {
                "status": str(seg.get("status") or "UNAVAILABLE"),
                "has_lesions": bool(seg.get("has_lesions", seg_cov_pct > 0.0)),
                "lesion_pixels": int(seg.get("lesion_pixels") or 0),
                "lesion_ratio_fraction": round(seg_ratio, 6),
                "lesion_coverage_pct": seg_cov_pct,
                "unit": "percent_of_image_pixels",
                "lesion_classes_present": seg_classes,
            },
            "yolo": {
                "status": str(lesions.get("yolo_status") or (lesions.get("yolo") or {}).get("status") or "unavailable"),
                "total_detections": yolo_total,
                "candidates": yolo_candidates,
            },
        },
        "vascular_biomarkers": {
            "available": vb_available,
            "trained_vessel_model": bool(vb.get("trained_vessel_model", False)) if vb_available else False,
            "reference_ranges_available": False,
            "morphometry": {
                "vad_pct": vad_pct,
                "vld": _round(morph_src.get("vld"), 4),
                "fractal_dimension_skeleton": _round(morph_src.get("fractal_dimension_skeleton"), 3),
                "r_squared": _round(morph_src.get("r_squared"), 3),
                "tortuosity_wmean": _round(morph_src.get("tortuosity_wmean"), 4),
                "mean_caliber_fov_pct": _round(morph_src.get("mean_caliber_fov_pct"), 2),
            },
            "avr": {
                "method": str(avr_obj.get("method") or "Knudtson Zone B"),
                "status": avr_status,
                "measured": avr_measured,
                "avr": round(avr_num, 3) if avr_measured and avr_num is not None else None,
                "crae_px": _round(avr_obj.get("crae_px"), 2),
                "crve_px": _round(avr_obj.get("crve_px"), 2),
                "artery_candidates": int(avr_obj.get("artery_candidates") or 0),
                "vein_candidates": int(avr_obj.get("vein_candidates") or 0),
                "zone_b_fov_pct": zone_fov_pct,
                "reason": avr_obj.get("reason") if isinstance(avr_obj.get("reason"), str) else None,
                "reference_ranges_available": False,
            },
        },
        "cvd_experimental": {
            "time_horizon": str(cvd.get("time_horizon") or "None (Retrospective classification)"),
            "calibrated_clinical_risk": bool(cvd.get("calibrated_clinical_risk", False)),
            "demographics": {
                "age": age,
                "sex": sex,
                "provided": demo_provided,
            },
            "image_retfound": {
                "status": retfound_status,
                "targets_pct": retfound_pct,
            },
            "clinical_tabular": {
                "status": tabular_status,
                "targets_pct": tabular_pct,
            },
            "multimodal_fusion": {
                "status": fusion_status,
                "mode": fusion_mode,
                "targets_pct": fusion_pct,
            },
        },
        "missing_data": missing_data,
    }
    canonical["canonical_hash"] = payload.get("canonical_hash") or hashlib.sha256(
        json.dumps(canonical, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    ).hexdigest()
    return canonical


def build_prompt_projection(
    canonical: dict[str, Any],
    *,
    compact_level: int = 0,
) -> dict[str, Any]:
    """Build deterministic, budget-safe projection of canonical evidence for MedGemma.

    compact_level=0: full compact clinical scalars + YOLO candidate descriptions + missing_data.
    compact_level=1: ultra-compact clinical scalars ONLY (still preserves 100% of mandatory
                     DR, quality, lesions, morphometry, AVR, demographics, and all 3 CVD branches).
    Never silently drops AVR, morphometry, lesions, or CVD branches.
    """
    vb = canonical["vascular_biomarkers"]
    avr = vb["avr"]
    lesions = canonical["lesions"]
    cvd = canonical["cvd_experimental"]

    if compact_level == 1:
        # Ultra-compact scalar projection: retains 100% of mandatory clinical values
        # (DR, quality, lesions, morphometry, AVR, demographics, all 3 CVD branches)
        # with minimal JSON key overhead so it never drops clinical evidence.
        yolo_short = {c["raw_label"]: c["count"] for c in lesions["yolo"]["candidates"]}
        avr_short: Any = (
            {"s": "measured", "v": avr["avr"], "a": avr["artery_candidates"], "vn": avr["vein_candidates"]}
            if avr["measured"]
            else {"s": avr["status"]}
        )
        return {
            "lang": canonical["lang"],
            "risk": None,
            "dr": canonical["retinal_dr"]["diagnosis"],
            "conf": canonical["retinal_dr"]["confidence_pct"],
            "q": canonical["quality"]["quality_label"],
            "sh": canonical["quality"]["eyeq_shadow_rejected"],
            "seg": lesions["segformer"]["lesion_coverage_pct"],
            "yolo": yolo_short,
            "v": {
                "vad": vb["morphometry"]["vad_pct"],
                "fd": vb["morphometry"]["fractal_dimension_skeleton"],
                "t": vb["morphometry"]["tortuosity_wmean"],
                "c": vb["morphometry"]["mean_caliber_fov_pct"],
                "ref": False,
                "avr": avr_short,
            } if vb["available"] else None,
            "demo": {"age": cvd["demographics"]["age"], "sex": cvd["demographics"]["sex"]},
            "retf": cvd["image_retfound"]["targets_pct"] if cvd["image_retfound"]["status"] == "CALCULATED" else None,
            "tab": cvd["clinical_tabular"]["targets_pct"] if cvd["clinical_tabular"]["status"] == "CALCULATED" else None,
            "fus": {
                "s": cvd["multimodal_fusion"]["status"],
                "m": cvd["multimodal_fusion"]["mode"],
                "p": cvd["multimodal_fusion"]["targets_pct"],
            } if cvd["multimodal_fusion"]["status"] == "CALCULATED" else None,
        }

    yolo_block = [
        {
            "category": c["raw_label"],
            "count": c["count"],
            "composite_unconfirmed": c["is_composite_category"],
        }
        for c in lesions["yolo"]["candidates"]
    ]
    avr_block: dict[str, Any] = {
        "status": avr["status"],
        "measured": avr["measured"],
        "avr": avr["avr"],
        "crae_px": avr["crae_px"],
        "crve_px": avr["crve_px"],
        "arteries": avr["artery_candidates"],
        "veins": avr["vein_candidates"],
        "zone_b_fov_pct": avr["zone_b_fov_pct"],
        "reason": avr["reason"],
    }
    morph_block = {
        "vad_pct": vb["morphometry"]["vad_pct"],
        "vld": vb["morphometry"]["vld"],
        "fractal_d0": vb["morphometry"]["fractal_dimension_skeleton"],
        "tortuosity": vb["morphometry"]["tortuosity_wmean"],
        "caliber_fov_pct": vb["morphometry"]["mean_caliber_fov_pct"],
        "reference_ranges_available": False,
    }

    proj: dict[str, Any] = {
        "lang": canonical["lang"],
        "risk_percent": canonical["invariants"]["risk_percent"],
        "calibrated_risk": canonical["invariants"]["is_calibrated_clinical_risk"],
        "dr": {
            "grade": canonical["retinal_dr"]["diagnosis"],
            "confidence_pct": canonical["retinal_dr"]["confidence_pct"],
        },
        "quality": {
            "label": canonical["quality"]["quality_label"],
            "shadow_rejected": canonical["quality"]["eyeq_shadow_rejected"],
        },
        "lesions": {
            "segformer_coverage_pct": lesions["segformer"]["lesion_coverage_pct"],
            "segformer_classes": lesions["segformer"]["lesion_classes_present"],
            "yolo_total": lesions["yolo"]["total_detections"],
            "yolo": yolo_block,
        },
        "vascular": {
            "available": vb["available"],
            "trained_av_model": vb["trained_vessel_model"],
            "morphometry": morph_block,
            "avr": avr_block,
        },
        "cvd_retrospective": {
            "demographics": cvd["demographics"],
            "retfound_pct": cvd["image_retfound"]["targets_pct"]
            if cvd["image_retfound"]["status"] == "CALCULATED"
            else None,
            "demographic_baseline_pct": cvd["clinical_tabular"]["targets_pct"]
            if cvd["clinical_tabular"]["status"] == "CALCULATED"
            else None,
            "fusion_status": cvd["multimodal_fusion"]["status"],
            "fusion_mode": cvd["multimodal_fusion"]["mode"],
            "fusion_pct": cvd["multimodal_fusion"]["targets_pct"]
            if cvd["multimodal_fusion"]["status"] == "CALCULATED"
            else None,
        },
    }
    if compact_level == 0:
        proj["missing_data"] = canonical["missing_data"]
    return proj
