//! Canonical Medical Evidence Contract (`canonical_evidence.v1`).
//!
//! Single typed, versioned, immutable representation of native retinal &
//! exploratory cardiovascular inference outputs shared across Rust, API
//! gateway, MedGemma sidecar, report persistence, frontend, and Medical
//! Specialists Council.

use std::collections::BTreeMap;

use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::cv::VascularBiomarkers;

pub const CANONICAL_SCHEMA_VERSION: &str = "1.0.0";

fn round_n(val: f64, decimals: i32) -> f64 {
    let factor = 10f64.powi(decimals);
    (val * factor).round() / factor
}

fn yolo_candidate_metadata(raw_label: &str) -> (bool, &'static str, &'static str) {
    match raw_label {
        "Microaneurysms Hemorrhages" => (
            true,
            "candidate red microvascular lesions (microaneurysms and/or retinal hemorrhages; composite detector category)",
            "آفات وعائية دقيقة حمراء مرشّحة (تمددات وعائية دقيقة و/أو نزوف شبكية؛ فئة كشف مركّبة)",
        ),
        "Exudates CottonWoolSpots RetinalScarring" => (
            true,
            "candidate bright retinal lesions (exudates, cotton-wool spots, and/or scarring; composite category — individual subtype unconfirmed)",
            "آفات شبكية ساطعة مرشّحة (نضحات أو بقع قطنية و/أو تندّب؛ فئة مركّبة لا تؤكد نوعاً فرعياً منفرداً)",
        ),
        "Venous Beading" => (
            false,
            "candidate venous caliber irregularity / beading (unconfirmed algorithmic detection)",
            "تباين/تسبّح وريدي مرشّح (رصد خوارزمي غير مؤكد)",
        ),
        _ => (
            false,
            "candidate focal retinal finding (unconfirmed algorithmic detection)",
            "موجود شبكي بؤري مرشّح (رصد خوارزمي غير مؤكد)",
        ),
    }
}

fn extract_targets_pct(branch: &Value) -> Value {
    let targets = &branch["targets"];
    let mut map = serde_json::Map::new();
    for key in ["CVD", "CAD", "Stroke"] {
        if let Some(pct) = targets[key]["score_pct"].as_f64() {
            if pct.is_finite() {
                map.insert(key.to_string(), json!(round_n(pct, 1)));
            }
        }
    }
    Value::Object(map)
}

fn round_opt(val: Option<f64>, decimals: i32) -> Option<f64> {
    val.filter(|v| v.is_finite()).map(|v| round_n(v, decimals))
}

#[allow(clippy::too_many_arguments)]
pub fn build_canonical_evidence(
    source_hash: &str,
    size: [u32; 2],
    diagnosis: &str,
    confidence: f64,
    quality: &Value,
    segformer_summary: &Value,
    yolo_status: &str,
    yolo_boxes_val: &Value,
    gradcam_status: &str,
    vascular: &VascularBiomarkers,
    cvd: &Value,
    model_provenance: &Value,
) -> Value {
    let empty_vec: Vec<Value> = Vec::new();
    let yolo_boxes = yolo_boxes_val.as_array().unwrap_or(&empty_vec);
    let mut yolo_counts: BTreeMap<String, usize> = BTreeMap::new();
    for b in yolo_boxes {
        let label = b["label"].as_str().unwrap_or("lesion").to_string();
        *yolo_counts.entry(label).or_insert(0) += 1;
    }
    let yolo_candidates: Vec<Value> = yolo_counts
        .iter()
        .map(|(raw_label, &count)| {
            let (is_composite, desc_en, desc_ar) = yolo_candidate_metadata(raw_label);
            json!({
                "raw_label": raw_label,
                "count": count,
                "is_composite_category": is_composite,
                "clinical_description_en": desc_en,
                "clinical_description_ar": desc_ar,
            })
        })
        .collect();

    let seg_ratio = segformer_summary["lesion_ratio"]
        .as_f64()
        .filter(|v| v.is_finite())
        .unwrap_or(0.0);
    let seg_coverage_pct = round_n(seg_ratio * 100.0, 2);
    let seg_classes = segformer_summary["lesion_classes_present"]
        .as_array()
        .cloned()
        .unwrap_or_default();

    let avr = &vascular.avr;
    let avr_measured = avr.status == "measured" && avr.avr.map(|v| v.is_finite()).unwrap_or(false);
    let avr_val = if avr_measured {
        avr.avr.map(|v| round_n(v, 3))
    } else {
        None
    };
    let crae_px = avr.crae_px.filter(|v| v.is_finite()).map(|v| round_n(v, 2));
    let crve_px = avr.crve_px.filter(|v| v.is_finite()).map(|v| round_n(v, 2));
    let zone_b_fov_pct = avr
        .zone_b_fov_fraction
        .filter(|v| v.is_finite())
        .map(|v| round_n(v * 100.0, 1));

    let vad_pct = round_n(
        if vascular.vad <= 1.0 {
            vascular.vad * 100.0
        } else {
            vascular.vad
        },
        2,
    );

    let age = cvd["clinical_inputs"]["age"].clone();
    let sex = cvd["clinical_inputs"]["sex"].clone();
    let demo_provided = !age.is_null() && !sex.is_null();

    let mut missing_data: Vec<&'static str> = vec![
        "blood_pressure",
        "hba1c_glycemic_panel",
        "lipid_profile",
        "renal_function",
        "longitudinal_medical_history",
        "validated_vascular_reference_ranges",
        "prospective_cvd_risk_calibration",
    ];
    if !demo_provided {
        missing_data.push("patient_age_and_sex");
    }
    if !avr_measured {
        missing_data.push("measured_zone_b_avr");
    }

    let clinical_limitations = vec![
        "Automated retinal screening outputs are unvalidated decision-support observations, not a standalone clinical diagnosis.",
        "No validated normal or abnormal clinical reference intervals are supplied for retinal vessel morphometry or Zone B AVR.",
        "Cardiovascular, coronary artery disease, and stroke scores are exploratory retrospective cohort associations, not calibrated 5- or 10-year prospective clinical risk estimates (e.g., Framingham or ASCVD).",
        "Negative or empty focal detections do not exclude subclinical diabetic retinopathy or non-DR ocular pathology.",
        "In-person dilated ophthalmic examination and primary-care cardiometabolic evaluation are required before clinical decisions.",
    ];

    let body = json!({
        "schema_version": CANONICAL_SCHEMA_VERSION,
        "session_id": null,
        "created_at": null,
        "image": {
            "sha256": source_hash,
            "width": size[0],
            "height": size[1],
        },
        "invariants": {
            "risk_percent": null,
            "risk_label": "Unavailable — no validated cardiovascular risk model",
            "is_calibrated_clinical_risk": false,
        },
        "quality": {
            "status": quality["status"].as_str().unwrap_or("CHECKED"),
            "quality_label": quality["quality_label"].as_str().unwrap_or("Unknown"),
            "gradability_tier": quality["gradability_tier"].as_str().unwrap_or("Unknown"),
            "is_acceptable": quality["is_acceptable"].as_bool().unwrap_or(true),
            "eyeq_shadow_rejected": quality["eyeq_shadow_rejected"].as_bool().unwrap_or(false),
            "quality_warning": quality["quality_warning"].clone(),
        },
        "retinal_dr": {
            "model": model_provenance["dr_model"].as_str().unwrap_or("ConvNeXt-Tiny (EyePACS)"),
            "diagnosis": diagnosis,
            "confidence_pct": round_n(confidence, 1),
        },
        "lesions": {
            "segformer": {
                "status": segformer_summary["status"].as_str().unwrap_or("UNAVAILABLE"),
                "has_lesions": segformer_summary["has_lesions"].as_bool().unwrap_or(seg_ratio > 0.0),
                "lesion_pixels": segformer_summary["lesion_pixels"].as_u64().unwrap_or(0),
                "total_pixels": segformer_summary["total_pixels"].as_u64().unwrap_or((size[0] as u64) * (size[1] as u64)),
                "lesion_ratio_fraction": round_n(seg_ratio, 6),
                "lesion_coverage_pct": seg_coverage_pct,
                "unit": "percent_of_image_pixels",
                "lesion_classes_present": seg_classes,
            },
            "yolo": {
                "status": yolo_status,
                "total_detections": yolo_boxes.len(),
                "candidates": yolo_candidates,
            },
            "gradcam_status": gradcam_status,
        },
        "vascular_biomarkers": {
            "available": true,
            "trained_vessel_model": vascular.trained_vessel_model,
            "reference_ranges_available": false,
            "morphometry": {
                "vad_pct": vad_pct,
                "vld": round_n(vascular.vld, 4),
                "fractal_dimension_skeleton": round_opt(vascular.fractal_dimension_skeleton, 3),
                "r_squared": round_opt(vascular.r_squared, 3),
                "tortuosity_wmean": round_opt(vascular.tortuosity_wmean, 4),
                "tortuosity_median": round_opt(vascular.tortuosity_median, 4),
                "mean_caliber_fov_pct": round_opt(vascular.mean_caliber_fov_pct, 2),
                "excluded_lesion_px": vascular.excluded_lesion_px,
            },
            "avr": {
                "method": avr.method,
                "status": avr.status,
                "measured": avr_measured,
                "avr": avr_val,
                "crae_px": crae_px,
                "crve_px": crve_px,
                "artery_candidates": avr.artery_candidates,
                "vein_candidates": avr.vein_candidates,
                "zone_b_fov_pct": zone_b_fov_pct,
                "reason": avr.reason.clone(),
                "reference_ranges_available": false,
            },
        },
        "cvd_experimental": {
            "time_horizon": cvd["time_horizon"].as_str().unwrap_or("None (Retrospective classification)"),
            "calibrated_clinical_risk": false,
            "demographics": {
                "age": age,
                "sex": sex,
                "provided": demo_provided,
            },
            "image_retfound": {
                "status": cvd["image_retfound"]["status"].as_str().unwrap_or("UNAVAILABLE"),
                "targets_pct": extract_targets_pct(&cvd["image_retfound"]),
            },
            "clinical_tabular": {
                "status": cvd["clinical_tabular"]["status"].as_str().unwrap_or("NOT_PROVIDED"),
                "targets_pct": extract_targets_pct(&cvd["clinical_tabular"]),
            },
            "multimodal_fusion": {
                "status": cvd["multimodal_fusion"]["status"].as_str().unwrap_or("UNAVAILABLE"),
                "mode": cvd["multimodal_fusion"]["mode"].clone(),
                "targets_pct": extract_targets_pct(&cvd["multimodal_fusion"]),
            },
        },
        "missing_data": missing_data,
        "clinical_limitations": clinical_limitations,
        "provenance": {
            "dr_model": model_provenance["dr_model"].clone(),
            "quality_model": model_provenance["quality_model"].clone(),
            "lesion_segmentation": model_provenance["lesion_segmentation"].clone(),
            "lesion_detection": model_provenance["lesion_detection"].clone(),
            "av_vessel_segmentation": model_provenance["av_vessel_segmentation"].clone(),
            "optic_disc_detection": model_provenance["optic_disc_detection"].clone(),
            "avr_protocol": model_provenance["avr_protocol"].clone(),
            "cvd_image_foundation": model_provenance["cvd_image_foundation"].clone(),
            "cvd_association": model_provenance["cvd_association"].clone(),
        },
    });

    let serialized = serde_json::to_string(&body).unwrap_or_default();
    let canonical_hash = format!("{:x}", Sha256::digest(serialized.as_bytes()));
    let mut out = body;
    out["canonical_hash"] = json!(canonical_hash);
    out
}
