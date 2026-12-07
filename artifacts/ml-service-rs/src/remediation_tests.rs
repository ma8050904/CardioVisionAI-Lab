use crate::heads::{
    CAM_CHANNELS, CAM_SIDE, CamHead, ClinicalHead, ClinicalPreprocessing, FusionCalibrator,
    evaluate_cvd, sigmoid,
};
use crate::vision::{LESION_CLASSES, segment};
use image::RgbImage;
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;

fn clinical_assets() -> (ClinicalHead, ClinicalPreprocessing, FusionCalibrator) {
    let head = serde_json::from_str::<ClinicalHead>(include_str!("../models/clinical_head.json"))
        .expect("exported ClinicalHead weights");
    let preprocessing = serde_json::from_str(include_str!("../models/preprocessing.json"))
        .expect("clinical preprocessing");
    head.validate(&preprocessing)
        .expect("compatible clinical assets");
    let fusion = serde_json::from_str::<FusionCalibrator>(include_str!(
        "../models/fusion_calibrator.json"
    ))
    .expect("exported FusionCalibrator");
    fusion.validate().expect("valid FusionCalibrator");
    (head, preprocessing, fusion)
}

#[test]
fn clinical_gelu_matches_independent_checkpoint_reference() {
    let (head, preprocessing, _) = clinical_assets();
    let (output, scores) = head.evaluate(&preprocessing, Some(58.0), Some("female"), &Value::Null);
    assert_eq!(output["status"], "CALCULATED");
    // Raw CPU PyTorch outputs from the source checkpoint pinned in exported_manifest.json.
    let expected = [0.472_577_78_f32, 0.491_966_87, 0.475_589_87];
    let scores = scores.expect("three clinical scores");
    assert_eq!(scores.len(), expected.len());
    for (actual, expected) in scores.into_iter().zip(expected) {
        assert!((actual - expected).abs() <= 5e-5, "{actual} != {expected}");
    }
}

#[test]
fn invalid_or_missing_association_inputs_behave_safely() {
    let (head, preprocessing, fusion) = clinical_assets();
    let logits = [0.0f32; 3];
    let scores = [0.5f32; 3];

    // Invalid clinical inputs must abort fusion (never silently drop invalid inputs).
    for (age, sex) in [(Some(500.0), Some("female")), (Some(58.0), Some("invalid"))] {
        let (clinical, c_scores) = head.evaluate(&preprocessing, age, sex, &Value::Null);
        assert_eq!(clinical["status"], "ERROR");
        assert!(c_scores.is_none());
        let output = evaluate_cvd(
            Some(&logits),
            Some(&scores),
            clinical,
            &Value::Null,
            &fusion,
            age,
            sex,
        );
        assert_eq!(output["multimodal_fusion"]["status"], "UNAVAILABLE");
        assert!(output["multimodal_fusion"].get("targets").is_none());
    }

    // Omitted Age/Sex must cleanly fall back to the calibrated no-demographics stacker.
    let (clinical, c_scores) = head.evaluate(&preprocessing, None, Some("female"), &Value::Null);
    assert_eq!(clinical["status"], "NOT_PROVIDED");
    assert!(c_scores.is_none());
    let fallback = evaluate_cvd(
        Some(&logits),
        Some(&scores),
        clinical,
        &Value::Null,
        &fusion,
        None,
        Some("female"),
    );
    assert_eq!(fallback["multimodal_fusion"]["status"], "CALCULATED");
    assert_eq!(fallback["multimodal_fusion"]["mode"], "no_demographics");
    assert_eq!(
        fallback["multimodal_fusion"]["calibrated_clinical_risk"],
        false
    );
    assert!(
        fallback["multimodal_fusion"]["top_contributions"]["CVD"]
            .as_array()
            .is_some_and(|a| a.len() == 3)
    );

    // Missing RETFound logits must produce UNAVAILABLE fusion.
    let (clinical, _) = head.evaluate(&preprocessing, Some(58.0), Some("female"), &Value::Null);
    let output = evaluate_cvd(
        None,
        None,
        clinical,
        &Value::Null,
        &fusion,
        Some(58.0),
        Some("female"),
    );
    assert_eq!(output["image_retfound"]["status"], "ERROR");
    assert!(output["image_retfound"].get("targets").is_none());
    assert_eq!(output["multimodal_fusion"]["status"], "UNAVAILABLE");
}

#[test]
fn fusion_calibrator_matches_python_parity_fixture() {
    let (head, preprocessing, fusion) = clinical_assets();
    let fixture_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../experiments/cardio_fusion/parity_fixture.json");
    let raw = std::fs::read_to_string(&fixture_path).expect("read parity_fixture.json");
    let fixture: Value = serde_json::from_str(&raw).expect("parse parity_fixture.json");
    let tol = fixture["tolerance_max_abs_diff"].as_f64().unwrap_or(1e-5);
    let cases = fixture["cases"].as_array().expect("fixture cases");
    assert_eq!(cases.len(), 4);

    let mut max_prob_diff = 0.0f64;
    let mut max_contrib_diff = 0.0f64;

    for case in cases {
        let case_id = case["case_id"].as_str().unwrap();
        let mode = case["mode"].as_str().unwrap();
        let full_mode = mode == "full";
        let inputs = &case["inputs"];

        let l_cvd = inputs["retfound_logit_CVD"].as_f64().unwrap();
        let l_cad = inputs["retfound_logit_CAD"].as_f64().unwrap();
        let l_str = inputs["retfound_logit_Stroke"].as_f64().unwrap();

        let mut feat_map = BTreeMap::new();
        feat_map.insert("retfound_logit_CVD", l_cvd);
        feat_map.insert("retfound_logit_CAD", l_cad);
        feat_map.insert("retfound_logit_Stroke", l_str);
        if full_mode {
            feat_map.insert("age", inputs["age"].as_f64().unwrap());
            feat_map.insert("sex_male", inputs["sex_male"].as_f64().unwrap());
        }

        for target in ["CVD", "CAD", "Stroke"] {
            let exp = &case["expected"][target];
            let pred = fusion
                .predict_target(full_mode, target, &feat_map)
                .expect("predict_target");

            let raw_diff = (pred.raw_logit - exp["raw_logit"].as_f64().unwrap()).abs();
            let cal_diff = (pred.cal_logit - exp["cal_logit"].as_f64().unwrap()).abs();
            let prob_diff = (pred.probability - exp["probability"].as_f64().unwrap()).abs();
            max_prob_diff = max_prob_diff.max(prob_diff);
            assert!(
                raw_diff < tol && cal_diff < tol && prob_diff < tol,
                "{case_id}/{target}: raw_diff={raw_diff} cal_diff={cal_diff} prob_diff={prob_diff}"
            );

            for (feat, exp_c) in exp["contributions"].as_object().unwrap() {
                let actual_c = pred.contributions[feat];
                let c_diff = (actual_c - exp_c.as_f64().unwrap()).abs();
                max_contrib_diff = max_contrib_diff.max(c_diff);
                assert!(
                    c_diff < tol,
                    "{case_id}/{target}/{feat}: contrib diff {c_diff} >= {tol}"
                );
            }
        }

        // Also verify end-to-end evaluate_cvd JSON contract on the same case
        let age = inputs["age"].as_f64();
        let sex = inputs["sex"].as_str();
        let (clinical, _) = head.evaluate(&preprocessing, age, sex, &Value::Null);
        let logits_f32 = [l_cvd as f32, l_cad as f32, l_str as f32];
        let scores_f32 = logits_f32.map(sigmoid);
        let cvd = evaluate_cvd(
            Some(&logits_f32),
            Some(&scores_f32),
            clinical,
            &Value::Null,
            &fusion,
            age,
            sex,
        );
        assert_eq!(cvd["multimodal_fusion"]["status"], "CALCULATED");
        assert_eq!(cvd["multimodal_fusion"]["mode"], mode);
        assert_eq!(cvd["calibrated_clinical_risk"], false);
        assert_eq!(cvd["multimodal_fusion"]["calibrated_clinical_risk"], false);
    }

    println!(
        "fusion_calibrator parity OK: max_prob_diff={max_prob_diff:.3e}, max_contrib_diff={max_contrib_diff:.3e}"
    );
}

#[test]
fn overlapping_segmentation_classes_count_each_source_pixel_once() {
    const SIDE: usize = 160;
    const PLANE: usize = SIDE * SIDE;
    let image = RgbImage::new(SIDE as u32, SIDE as u32);
    let mut logits = vec![-10.0; 4 * PLANE];
    logits[0] = 10.0;
    logits[PLANE] = 10.0;
    logits[PLANE + SIDE + 1] = 10.0;
    let thresholds = LESION_CLASSES
        .into_iter()
        .map(|name| (name.into(), 0.8))
        .collect();

    let result = segment(&image, &logits, &thresholds).expect("valid SegFormer output");
    assert_eq!(result.findings.len(), 2);
    assert_eq!(result.findings[0]["class"], "EX");
    assert_eq!(result.findings[0]["pixels"], 1);
    assert_eq!(result.findings[1]["class"], "SE");
    assert_eq!(result.findings[1]["pixels"], 2);
    assert_eq!(result.summary["lesion_pixels"], 2);
    assert_eq!(result.summary["lesion_ratio"], 2.0 / PLANE as f64);
    assert_eq!(result.image.dimensions(), image.dimensions());
    assert!(
        result.dark_lesion_mask.iter().all(|&v| !v),
        "EX and SE should not populate dark_lesion_mask"
    );

    // Activate MA (channel 2) and HE (channel 3) at distinct pixels
    logits[2 * PLANE + 5] = 10.0;
    logits[3 * PLANE + 10] = 10.0;
    let with_dark = segment(&image, &logits, &thresholds).expect("valid SegFormer dark output");
    assert_eq!(
        with_dark.dark_lesion_mask.iter().filter(|&&v| v).count(),
        2
    );
    assert!(with_dark.dark_lesion_mask[5]);
    assert!(with_dark.dark_lesion_mask[10]);
}

#[test]
fn invalid_gradcam_inputs_leave_subsequent_results_identical() {
    let head: CamHead = serde_json::from_str(include_str!("../models/eyepacs_cam_head.json"))
        .expect("exported analytical Grad-CAM weights");
    head.validate().expect("compatible Grad-CAM assets");
    let mut features = vec![0.0; CAM_CHANNELS * CAM_SIDE * CAM_SIDE];
    features[0] = 1.0;
    let expected = head.gradcam(&features, 0).expect("valid Grad-CAM");
    assert_eq!(expected.len(), CAM_SIDE * CAM_SIDE);
    assert!(head.gradcam(&features[1..], 0).is_err());
    assert!(head.gradcam(&features, 5).is_err());
    assert_eq!(
        head.gradcam(&features, 0)
            .expect("valid Grad-CAM after errors"),
        expected
    );
}

#[test]
fn knudtson_avr_math_and_abstention_gates_are_exact() {
    use crate::cv::avr::{DiscGeometry, equivalent_caliber, estimate_avr_on_grid};

    // Exact Knudtson pairing check matching HRF-AV/06_dr top-6 arteries & veins from auto_avr_metrics.json.
    let arteries = [
        4.4698967933654785_f64,
        4.465526580810547,
        4.375027656555176,
        4.0,
        3.6709675788879395,
        2.863694667816162,
    ];
    let veins = [
        6.741350173950195_f64,
        6.028519630432129,
        5.0,
        4.813765048980713,
        4.3343915939331055,
        2.838848829269409,
    ];
    let crae = equivalent_caliber(&arteries, 0.88).expect("valid CRAE");
    let crve = equivalent_caliber(&veins, 0.95).expect("valid CRVE");
    let avr = crae / crve;
    assert!((crae - 7.031840733486889).abs() < 1e-12, "CRAE mismatch: {crae}");
    assert!((crve - 10.932371854442023).abs() < 1e-12, "CRVE mismatch: {crve}");
    assert!((avr - 0.6432127288672241).abs() < 1e-12, "AVR mismatch: {avr}");
    assert!(equivalent_caliber(&arteries[..5], 0.88).is_none());

    // Clipped Zone B (< 90% FOV coverage) must cleanly abstain with null AVR.
    let side = 200usize;
    let empty = vec![false; side * side];
    let mut half_fov = vec![false; side * side];
    for y in 0..side {
        for x in 0..(side / 2) {
            half_fov[y * side + x] = true;
        }
    }
    let clipped = estimate_avr_on_grid(
        &empty,
        &empty,
        &half_fov,
        side,
        side,
        DiscGeometry {
            x: 95.0,
            y: 100.0,
            diameter_px: 40.0,
        },
        None,
        None,
    );
    assert_eq!(clipped.status, "insufficient_zone_b_coverage");
    assert!(clipped.avr.is_none());

    // Full FOV with zero vessels must abstain with insufficient_vessels.
    let full_fov = vec![true; side * side];
    let no_vessels = estimate_avr_on_grid(
        &empty,
        &empty,
        &full_fov,
        side,
        side,
        DiscGeometry {
            x: 100.0,
            y: 100.0,
            diameter_px: 40.0,
        },
        None,
        None,
    );
    assert_eq!(no_vessels.status, "insufficient_vessels");
    assert!(no_vessels.avr.is_none());
}

#[test]
fn lazy_avr_slot_synchronizes_concurrent_inference_cleanly() {
    use crate::engine::LazySlot;
    use std::sync::Arc;
    use std::time::Duration;

    let slot: Arc<LazySlot<u32>> = LazySlot::new_loading();
    let writer = Arc::clone(&slot);
    let handle = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(25));
        writer.set_result(Ok(768));
    });

    // Request arriving before background warmup finishes waits cleanly without racing or failing.
    let val = slot.with_ready(|v| Ok(*v)).expect("lazy AVR ready");
    assert_eq!(val, 768);
    handle.join().expect("writer joined");

    // Failed background load propagates error cleanly without hanging.
    let failed_slot: Arc<LazySlot<u32>> = LazySlot::new_loading();
    failed_slot.set_result(Err("simulated model load error".into()));
    let err = failed_slot.with_ready(|v| Ok(*v)).unwrap_err();
    assert!(err.contains("simulated model load error"));
}

#[test]
fn av_overlay_masks_out_of_fov_and_rim_artifacts() {
    use crate::cv::avr::{AvrMeasurement, DiscGeometry, render_av_zone_overlay};
    use image::{Rgb, RgbImage};

    let side = 768usize;
    let cx = side as f64 * 0.5;
    let cy = side as f64 * 0.5;
    let radius = 340.0_f64;

    let mut canvas = RgbImage::from_pixel(side as u32, side as u32, Rgb([0, 0, 0]));
    let mut fov = vec![false; side * side];
    for y in 0..side {
        for x in 0..side {
            let d = (x as f64 - cx).hypot(y as f64 - cy);
            if d <= radius {
                fov[y * side + x] = true;
                canvas.put_pixel(x as u32, y as u32, Rgb([120, 60, 40]));
            }
        }
    }

    // Populate noisy A/V predictions everywhere (including black corners & rim).
    let mut artery = vec![false; side * side];
    let mut vein = vec![false; side * side];
    // Corner & rim noise:
    artery[10 * side + 10] = true;
    vein[10 * side + 10] = true; // crossing in corner
    artery[5 * side + 760] = true; // artery in corner
    vein[760 * side + 5] = true; // vein in corner
    // Just inside raw FOV edge (2 px from radius=340 -> inside 5 px inward erosion rim):
    let rim_x = (cx + radius - 2.0) as usize;
    let rim_y = cy as usize;
    artery[rim_y * side + rim_x] = true;
    vein[rim_y * side + rim_x] = true;

    // Deep interior predictions (must remain intact; positioned away from disc/Zone B rings):
    let int_a = (cy as usize) * side + (cx as usize - 150);
    let int_v = (cy as usize) * side + (cx as usize - 170);
    let int_c = (cy as usize) * side + (cx as usize - 190);
    artery[int_a] = true;
    vein[int_v] = true;
    artery[int_c] = true;
    vein[int_c] = true;

    let mut avr = AvrMeasurement::abstained("insufficient_vessels", "synthetic", None);
    avr.disc = Some(DiscGeometry {
        x: cx,
        y: cy,
        diameter_px: 80.0,
    });

    let overlay = render_av_zone_overlay(&canvas, &artery, &vein, &fov, &avr);

    // 1. Out-of-FOV black corners must stay strictly pure black [0, 0, 0].
    assert_eq!(*overlay.get_pixel(10, 10), Rgb([0, 0, 0]));
    assert_eq!(*overlay.get_pixel(760, 5), Rgb([0, 0, 0]));
    assert_eq!(*overlay.get_pixel(5, 760), Rgb([0, 0, 0]));

    // 2. Dark rim (within 5 px inward of raw FOV boundary) must have zero A/V tint (only dimmed base).
    let expected_dimmed = Rgb([
        (120.0 * 0.75) as u8,
        (60.0 * 0.75) as u8,
        (40.0 * 0.75) as u8,
    ]);
    assert_eq!(*overlay.get_pixel(rim_x as u32, rim_y as u32), expected_dimmed);

    // 3. Deep interior artery (red), vein (blue), and crossing (cyan) remain intact.
    let pa = *overlay.get_pixel((cx as u32) - 150, cy as u32);
    let pv = *overlay.get_pixel((cx as u32) - 170, cy as u32);
    let pc = *overlay.get_pixel((cx as u32) - 190, cy as u32);
    assert!(pa[0] > 200 && pa[2] < 80, "expected red artery tint, got {pa:?}");
    assert!(pv[2] > 180 && pv[0] < 100, "expected blue vein tint, got {pv:?}");
    assert!(pc[1] > 180 && pc[2] > 160 && pc[0] < 80, "expected cyan crossing tint, got {pc:?}");

    // 4. Optic disc circle (white) and Zone B outer ring (yellow) remain intact.
    assert_eq!(*overlay.get_pixel((cx + 40.0) as u32, cy as u32), Rgb([255, 255, 255]));
    assert_eq!(*overlay.get_pixel((cx + 120.0) as u32, cy as u32), Rgb([255, 227, 106]));
}

#[test]
fn vascular_morphometry_vad_excludes_out_of_fov_and_rim_pixels() {
    use crate::cv::analyze_vascular;
    use image::{Rgb, RgbImage};

    let side = 320u32;
    let cx = side as f64 * 0.5;
    let cy = side as f64 * 0.5;
    let r = 130.0_f64;

    let build_fundus = |with_corner_noise: bool| -> RgbImage {
        let mut img = RgbImage::from_pixel(side, side, Rgb([0, 0, 0]));
        for y in 0..side {
            for x in 0..side {
                let d = (x as f64 - cx).hypot(y as f64 - cy);
                if d <= r {
                    // Uniform bright fundus interior with two dark vessel-like lines crossing center.
                    let on_vessel = ((x as i32 - 160).abs() <= 2 && d < 100.0)
                        || ((y as i32 - 160).abs() <= 2 && d < 100.0);
                    if on_vessel {
                        img.put_pixel(x, y, Rgb([60, 35, 30]));
                    } else {
                        img.put_pixel(x, y, Rgb([180, 120, 90]));
                    }
                } else if with_corner_noise && ((x < 25 && y < 25) || (x > side - 25 && y > side - 25)) {
                    // Isolated corner speckle outside retinal aperture (smaller than largest component).
                    if (x + y) % 3 == 0 {
                        img.put_pixel(x, y, Rgb([140, 140, 140]));
                    }
                }
            }
        }
        img
    };

    let clean = analyze_vascular(&build_fundus(false), None);
    let noisy = analyze_vascular(&build_fundus(true), None);
    assert!(clean.biomarkers.vad > 0.0, "expected nonzero interior VAD");
    assert_eq!(clean.biomarkers.vad, noisy.biomarkers.vad, "out-of-FOV corner noise leaked into VAD");
    assert_eq!(clean.biomarkers.vld, noisy.biomarkers.vld, "out-of-FOV corner noise leaked into VLD");
}
