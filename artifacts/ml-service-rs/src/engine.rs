use crate::base64;
use crate::coreml::{self, Model};
use crate::cv;
use crate::heads::{
    self, CAM_CHANNELS, CAM_SIDE, CamHead, ClinicalHead, ClinicalPreprocessing, FusionCalibrator,
};
use crate::manifest::Manifest;
use crate::vision;
use image::RgbImage;
use image::codecs::jpeg::JpegEncoder;
use serde::{Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Instant;

const EYEQ_CLASSES: [&str; 3] = ["Good", "Usable", "Reject"];
const DR_CLASSES: [&str; 5] = ["Normal", "Mild", "Moderate", "Severe", "Proliferative"];
const EYEQ_INPUT: [usize; 4] = [1, 3, 256, 256];
const EYEQ_OUTPUT: &[(&str, &[usize])] = &[("logits", &[1, 3])];
const EYEPACS_INPUT: [usize; 4] = [1, 3, 448, 448];
const EYEPACS_OUTPUT: &[(&str, &[usize])] = &[
    ("logits", &[1, 5]),
    ("features_last", &[1, CAM_CHANNELS, CAM_SIDE, CAM_SIDE]),
];
const SEGFORMER_INPUT: [usize; 4] = [1, 3, 640, 640];
const SEGFORMER_OUTPUT: &[(&str, &[usize])] = &[("logits", &[1, 4, 160, 160])];
const RETFOUND_INPUT: [usize; 4] = [1, 3, 224, 224];
const RETFOUND_OUTPUT: &[(&str, &[usize])] = &[("logits", &[1, 3])];
const AV_VESSEL_INPUT: [usize; 4] = [1, 3, cv::AV_SIZE, cv::AV_SIZE];
const AV_VESSEL_OUTPUT: &[(&str, &[usize])] = &[("av_logits", &[1, 2, cv::AV_SIZE, cv::AV_SIZE])];
const OPTIC_DISC_INPUT: [usize; 4] = [1, 3, cv::DISC_INPUT_SIZE, cv::DISC_INPUT_SIZE];
const OPTIC_DISC_OUTPUT: &[(&str, &[usize])] =
    &[("prediction", &[1, 1, 2, cv::DISC_INPUT_SIZE, cv::DISC_INPUT_SIZE])];

pub(crate) enum AvrSlotState<T> {
    Loading,
    Ready(T),
    Failed(String),
}

pub(crate) struct LazySlot<T> {
    state: Mutex<AvrSlotState<T>>,
    ready: Condvar,
}

impl<T> LazySlot<T> {
    pub(crate) fn new_loading() -> Arc<Self> {
        Arc::new(Self {
            state: Mutex::new(AvrSlotState::Loading),
            ready: Condvar::new(),
        })
    }

    pub(crate) fn set_result(&self, result: Result<T, String>) {
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        *guard = match result {
            Ok(val) => AvrSlotState::Ready(val),
            Err(err) => AvrSlotState::Failed(err),
        };
        self.ready.notify_all();
    }

    pub(crate) fn with_ready<R>(&self, f: impl FnOnce(&T) -> Result<R, String>) -> Result<R, String> {
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        while matches!(*guard, AvrSlotState::Loading) {
            guard = self.ready.wait(guard).unwrap_or_else(|e| e.into_inner());
        }
        match &*guard {
            AvrSlotState::Ready(val) => f(val),
            AvrSlotState::Failed(err) => Err(err.clone()),
            AvrSlotState::Loading => unreachable!(),
        }
    }
}

struct AvrModels {
    av_vessel: Model,
    optic_disc: Model,
}

pub struct Engine {
    eyeq: Model,
    eyepacs: Model,
    segformer: Model,
    yolo: Model,
    retfound: Model,
    avr_models: Arc<LazySlot<AvrModels>>,
    clinical: ClinicalHead,
    covariates: ClinicalPreprocessing,
    fusion_calibrator: FusionCalibrator,
    cam_head: CamHead,
    thresholds: BTreeMap<String, f64>,
    manifest: Value,
}

pub enum InferenceError {
    InvalidImage(String),
    QualityRejected(String),
    Model(String),
}

#[derive(Serialize)]
pub struct Inference {
    pub response: Value,
    pub gradcam: Value,
    pub retfound_probabilities: Option<Value>,
    pub clinical_probabilities: Option<Value>,
}

impl Engine {
    pub fn load(root: &Path) -> Result<Self, String> {
        let t0 = Instant::now();
        let manifest = Manifest::verify(root)?;
        let verify_ms = t0.elapsed().as_millis();

        let clinical: ClinicalHead = read_asset(root, &manifest, "clinical_head")?;
        let covariates: ClinicalPreprocessing = read_asset(root, &manifest, "preprocessing")?;
        clinical.validate(&covariates)?;
        let fusion_calibrator: FusionCalibrator =
            read_asset(root, &manifest, "fusion_calibrator")?;
        fusion_calibrator.validate()?;
        let cam_head: CamHead = read_asset(root, &manifest, "eyepacs_cam_head")?;
        cam_head.validate()?;
        let calibration: vision::Calibration =
            read_asset(root, &manifest, "validation_threshold_audit")?;
        if manifest.model_manifest["segformer"]["sha256"] != calibration.checkpoint_sha256 {
            return Err("SegFormer calibration checkpoint mismatch".into());
        }
        let thresholds = calibration.thresholds()?;

        let load_and_warmup = |root: &Path,
                               name: &str,
                               path: &Path,
                               compute_units: &str,
                               cache_key: &str,
                               input_name: &str,
                               shape: Option<[usize; 4]>,
                               outputs: Option<&[(&str, &[usize])]>,
                               is_yolo: bool|
         -> Result<Model, String> {
            coreml::set_startup_qos();
            let model = Model::load(&root.join(path), compute_units, Some(cache_key))
                .map_err(|error| format!("{name}: {error}"))?;
            if is_yolo {
                let input = vec![0.0; 3 * 1024 * 1024];
                vision::predict_yolo(&model, &input, 1024, 1024)
                    .map_err(|error| format!("YOLO warmup: {error}"))?;
            } else if let (Some(shape), Some(outputs)) = (shape, outputs) {
                let input = vec![0.0; shape.iter().product()];
                model
                    .predict_named(input_name, &input, &shape, outputs)
                    .map_err(|error| format!("{name} warmup: {error}"))?;
            }
            Ok(model)
        };

        let model_spec = |name: &str| -> Result<(PathBuf, String, String), String> {
            let entry = manifest.model(name)?;
            let key = manifest.model_fingerprint(name)?;
            Ok((entry.path.clone(), entry.compute_units.clone(), key))
        };

        let spec_retfound = model_spec("retfound")?;
        let spec_yolo = model_spec("yolo")?;
        let spec_eyepacs = model_spec("eyepacs")?;
        let spec_eyeq = model_spec("eyeq")?;
        let spec_segformer = model_spec("segformer")?;
        let spec_av_vessel = model_spec("av_vessel")?;
        let spec_optic_disc = model_spec("optic_disc")?;

        // Load and warm up the 5 core models synchronously for fast cold-start /health readiness.
        let t_models = Instant::now();
        let (retfound, yolo, eyepacs, eyeq, segformer) = std::thread::scope(|scope| {
            let h_retfound = scope.spawn(|| {
                load_and_warmup(
                    root,
                    "retfound",
                    &spec_retfound.0,
                    &spec_retfound.1,
                    &spec_retfound.2,
                    "image",
                    Some(RETFOUND_INPUT),
                    Some(RETFOUND_OUTPUT),
                    false,
                )
            });
            let h_yolo = scope.spawn(|| {
                load_and_warmup(
                    root,
                    "yolo",
                    &spec_yolo.0,
                    &spec_yolo.1,
                    &spec_yolo.2,
                    "image",
                    None,
                    None,
                    true,
                )
            });
            let h_eyepacs = scope.spawn(|| {
                load_and_warmup(
                    root,
                    "eyepacs",
                    &spec_eyepacs.0,
                    &spec_eyepacs.1,
                    &spec_eyepacs.2,
                    "image",
                    Some(EYEPACS_INPUT),
                    Some(EYEPACS_OUTPUT),
                    false,
                )
            });
            let h_eyeq = scope.spawn(|| {
                load_and_warmup(
                    root,
                    "eyeq",
                    &spec_eyeq.0,
                    &spec_eyeq.1,
                    &spec_eyeq.2,
                    "image",
                    Some(EYEQ_INPUT),
                    Some(EYEQ_OUTPUT),
                    false,
                )
            });
            let h_segformer = scope.spawn(|| {
                load_and_warmup(
                    root,
                    "segformer",
                    &spec_segformer.0,
                    &spec_segformer.1,
                    &spec_segformer.2,
                    "image",
                    Some(SEGFORMER_INPUT),
                    Some(SEGFORMER_OUTPUT),
                    false,
                )
            });

            let join = |handle: std::thread::ScopedJoinHandle<'_, Result<Model, String>>,
                        name: &str|
             -> Result<Model, String> {
                handle
                    .join()
                    .map_err(|_| format!("{name}: startup loader thread panicked"))?
            };
            Ok::<_, String>((
                join(h_retfound, "retfound")?,
                join(h_yolo, "yolo")?,
                join(h_eyepacs, "eyepacs")?,
                join(h_eyeq, "eyeq")?,
                join(h_segformer, "segformer")?,
            ))
        })?;
        let core_models_ms = t_models.elapsed().as_millis();
        eprintln!(
            "CardioVision ML: startup complete (verify={}ms, core_load+warmup={}ms, time_to_health={}ms)",
            verify_ms,
            core_models_ms,
            t0.elapsed().as_millis()
        );

        // Lazy-load and warm up the 2 AVR models in a background thread immediately after core startup.
        let avr_models = LazySlot::new_loading();
        let bg_slot = Arc::clone(&avr_models);
        let bg_root = root.to_path_buf();
        std::thread::spawn(move || {
            let t_bg = Instant::now();
            let result = std::thread::scope(|scope| {
                let h_disc = scope.spawn(|| {
                    let model = Model::load(
                        &bg_root.join(&spec_optic_disc.0),
                        &spec_optic_disc.1,
                        Some(&spec_optic_disc.2),
                    )
                    .map_err(|e| format!("optic_disc: {e}"))?;
                    let input = vec![0.0f32; OPTIC_DISC_INPUT.iter().product()];
                    model
                        .predict_named("image", &input, &OPTIC_DISC_INPUT, OPTIC_DISC_OUTPUT)
                        .map_err(|e| format!("optic_disc warmup: {e}"))?;
                    Ok::<_, String>(model)
                });
                let h_av = scope.spawn(|| {
                    let model = Model::load(
                        &bg_root.join(&spec_av_vessel.0),
                        &spec_av_vessel.1,
                        Some(&spec_av_vessel.2),
                    )
                    .map_err(|e| format!("av_vessel: {e}"))?;
                    let input = vec![0.0f32; AV_VESSEL_INPUT.iter().product()];
                    model
                        .predict_named("fundus_rgb", &input, &AV_VESSEL_INPUT, AV_VESSEL_OUTPUT)
                        .map_err(|e| format!("av_vessel warmup: {e}"))?;
                    Ok::<_, String>(model)
                });
                let optic_disc = h_disc
                    .join()
                    .map_err(|_| "optic_disc: background loader panicked".to_string())??;
                let av_vessel = h_av
                    .join()
                    .map_err(|_| "av_vessel: background loader panicked".to_string())??;
                Ok::<_, String>(AvrModels {
                    av_vessel,
                    optic_disc,
                })
            });
            match &result {
                Ok(_) => eprintln!(
                    "CardioVision ML: background_avr_ready (avr_load+warmup={}ms, since_start={}ms)",
                    t_bg.elapsed().as_millis(),
                    t0.elapsed().as_millis()
                ),
                Err(err) => eprintln!("CardioVision ML: background AVR load failed: {err}"),
            }
            bg_slot.set_result(result);
        });

        Ok(Self {
            eyeq,
            eyepacs,
            segformer,
            yolo,
            retfound,
            avr_models,
            clinical,
            covariates,
            fusion_calibrator,
            cam_head,
            thresholds,
            manifest: manifest.model_manifest,
        })
    }

    pub fn model_manifest(&self) -> &Value {
        &self.manifest
    }

    pub fn infer(
        &self,
        image_bytes: &[u8],
        age: Option<f64>,
        sex: Option<&str>,
    ) -> Result<Inference, InferenceError> {
        let image = cv::decode_rgb(image_bytes).map_err(InferenceError::InvalidImage)?;
        let quality = self.quality(&image)?;
        let (dr_input, bbox) = cv::eyepacs_tensor(&image);
        let dr_outputs = self
            .eyepacs
            .predict(&dr_input, &EYEPACS_INPUT, EYEPACS_OUTPUT)
            .map_err(InferenceError::Model)?;
        let dr_probabilities = softmax(&dr_outputs[0]);
        let index = selected_class(&dr_probabilities, &[1.0, 2.50, 1.0, 2.00, 1.0])
            .map_err(InferenceError::Model)?;
        let diagnosis = DR_CLASSES[index];
        let confidence = f64::from(dr_probabilities[index]) * 100.0;

        let cam = self
            .cam_head
            .gradcam(&dr_outputs[1], index)
            .map_err(InferenceError::Model)?;
        let (cam_overlay, cam_stats) =
            cv::gradcam_overlay(&image, bbox, &cam, CAM_SIDE as u32, CAM_SIDE as u32);
        let (gradcam_base64, gradcam_status) = match encode_jpeg(&cam_overlay, 85) {
            Ok(jpeg) => (jpeg, "ok"),
            Err(error) => {
                tracing::warn!(%error, "Grad-CAM JPEG encoding failed");
                (String::new(), "unavailable")
            }
        };
        let gradcam = json!({
            "target_class_idx": index,
            "crop_box_xyxy": bbox,
            "raw_cam_max": cam_stats.raw_cam_max,
            "cam_min": cam_stats.cam_min,
            "cam_max": cam_stats.cam_max,
            "cam_mean": cam_stats.cam_mean,
            "cam_argmax_xy": cam_stats.cam_argmax_xy,
        });

        let segmentation = self
            .segformer
            .predict(
                &cv::segformer_tensor(&image),
                &SEGFORMER_INPUT,
                SEGFORMER_OUTPUT,
            )
            .and_then(|output| vision::segment(&image, &output[0], &self.thresholds))
            .and_then(|result| {
                Ok((
                    encode_jpeg(&result.image, 85)?,
                    result.findings,
                    result.summary,
                    result.dark_lesion_mask,
                ))
            });
        let (segformer_base64, segformer_findings, segformer_summary, dark_lesion_mask) =
            match segmentation {
                Ok((jpeg, findings, summary, dark_mask)) => {
                    (Some(jpeg), findings, summary, Some(dark_mask))
                }
                Err(error) => {
                    tracing::warn!(%error, "SegFormer inference failed");
                    (
                        None,
                        Vec::new(),
                        json!({ "status": "UNAVAILABLE", "reason": "SegFormer inference failed" }),
                        None,
                    )
                }
            };
        let detection = vision::detect(
            &self.yolo,
            &cv::yolo_input(&image),
            &image,
            &self.manifest["yolo"]["class_mapping"],
        )
        .and_then(|(overlay, boxes)| Ok((encode_jpeg(&overlay, 85)?, boxes)));
        let (yolo_base64, yolo_boxes, yolo_status) = match detection {
            Ok((jpeg, boxes)) => (Some(jpeg), Some(boxes), "ok"),
            Err(error) => {
                tracing::warn!(%error, "YOLO inference failed");
                (None, None, "unavailable")
            }
        };

        let (clinical, clinical_scores) =
            self.clinical
                .evaluate(&self.covariates, age, sex, &self.manifest["cvd_clinical"]);
        let retfound = self.retfound.predict(
            &cv::retfound_tensor(&image),
            &RETFOUND_INPUT,
            RETFOUND_OUTPUT,
        );
        let (retfound_logits, retfound_scores) = match retfound {
            Ok(mut output) => {
                let logits = output.swap_remove(0);
                let scores = logits.iter().copied().map(heads::sigmoid).collect::<Vec<_>>();
                (Some(logits), Some(scores))
            }
            Err(error) => {
                tracing::warn!(%error, "RETFound inference failed");
                (None, None)
            }
        };
        let cvd = heads::evaluate_cvd(
            retfound_logits.as_deref(),
            retfound_scores.as_deref(),
            clinical,
            &self.manifest["retfound"],
            &self.fusion_calibrator,
            age,
            sex,
        );
        let fusion_mode = cvd["multimodal_fusion"]["mode"].as_str();
        let mut vascular = cv::analyze_vascular(&image, dark_lesion_mask.as_deref());
        let av_overlay = match self
            .avr_models
            .with_ready(|avr| cv::analyze_av_and_avr(&image, &avr.optic_disc, &avr.av_vessel))
        {
            Ok(av) => {
                vascular.biomarkers.trained_vessel_model = true;
                vascular.biomarkers.avr = av.avr;
                av.overlay
            }
            Err(error) => {
                tracing::warn!(%error, "A/V segmentation / AVR pipeline failed");
                vascular.biomarkers.trained_vessel_model = false;
                vascular.biomarkers.avr = cv::AvrMeasurement::abstained(
                    "UNAVAILABLE",
                    format!("A/V + Zone B AVR pipeline failed: {error}"),
                    None,
                );
                None
            }
        };
        let vessel = encode_jpeg(av_overlay.as_ref().unwrap_or(&vascular.overlay), 92).ok();
        let source_hash = format!("{:x}", Sha256::digest(image.as_raw()));
        let size = [image.width(), image.height()];
        let provenance = |model_key: &str, kind: &str| {
            let model = &self.manifest[model_key];
            json!({
                "kind": kind,
                "source_image_sha256": source_hash,
                "source_size": size,
                "coordinate_system": "source RGB image pixel coordinates",
                "model": model,
                "preprocessing": model["preprocessing"],
            })
        };
        let mut gradcam_provenance = provenance("eyepacs", "model_attention");
        gradcam_provenance["target_class"] = json!(diagnosis);
        gradcam_provenance["crop_box_xyxy"] = json!(bbox);
        gradcam_provenance["mapping"] = json!(
            "CAM inverse-resized to fov square; padding removed; placed inside source crop box"
        );
        let mut segformer_provenance = provenance("segformer", "model_segmentation");
        segformer_provenance["thresholds"] = json!(self.thresholds);
        segformer_provenance["mask_union_pixels"] = segformer_summary["lesion_pixels"].clone();
        let vessel_status = if vessel.is_some() {
            "GENERATED"
        } else {
            "UNAVAILABLE"
        };
        let model_provenance = json!({
            "quality_model": "ConvNeXt-Tiny (EyeQ)",
            "dr_model": "ConvNeXt-Tiny (EyePACS)",
            "lesion_segmentation": "SegFormer-B0 (FGADR)",
            "lesion_detection": self.manifest["yolo"]["model"],
            "av_vessel_segmentation": "MobileNetV2 U-Net (Retinal A/V 768px)",
            "optic_disc_detection": "Eyened VascX disc_may26 (CC BY-NC 4.0)",
            "avr_protocol": "Knudtson Zone B (0.5-1.0 DD from disc margin; >=90% FOV coverage & >=6 A/6 V required)",
            "cvd_image_foundation": "RETFound ViT-Large (Nature CFP + LoRA Fold 0)",
            "cvd_clinical_head": if cvd["clinical_tabular"]["status"] == "CALCULATED" {
                "Clinical-only MLP (GELU, fold 0)"
            } else {
                "Clinical-only MLP (GELU, fold 0; covariates not provided)"
            },
            "cvd_association": match fusion_mode {
                Some("full") => {
                    "Calibrated L2 multimodal stacker calculated (Clinical Age/Sex + RETFound logits, temperature-calibrated)"
                }
                Some("no_demographics") => {
                    "Calibrated L2 retinal-only stacker fallback calculated (Age/Sex omitted; temperature-calibrated RETFound logits)"
                }
                _ => {
                    "Independent exploratory research branches; calibrated multimodal stacker unavailable"
                }
            },
        });
        let yolo_boxes_json = json!(yolo_boxes);
        let canonical_evidence = crate::canonical::build_canonical_evidence(
            &source_hash,
            size,
            diagnosis,
            confidence,
            &quality,
            &segformer_summary,
            yolo_status,
            &yolo_boxes_json,
            gradcam_status,
            &vascular.biomarkers,
            &cvd,
            &model_provenance,
        );
        let response = json!({
            "diagnosis": diagnosis,
            "confidence": confidence,
            "risk_percent": null,
            "risk_label": "Unavailable — no validated cardiovascular risk model",
            "gradcam_base64": gradcam_base64,
            "gradcam_status": gradcam_status,
            "yolo_status": yolo_status,
            "vessel_base64": vessel,
            "vascular_biomarkers": vascular.biomarkers,
            "yolo_base64": yolo_base64,
            "yolo_boxes": yolo_boxes,
            "all_probs": probability_map(&DR_CLASSES, &dr_probabilities),
            "gemini_detections": [],
            "quality": quality,
            "is_valid_retina": true,
            "cvd_experimental": cvd,
            "is_calibrated_clinical_risk": false,
            "segformer_base64": segformer_base64,
            "segformer_findings": segformer_findings,
            "segformer_summary": segformer_summary,
            "model_manifest": self.manifest,
            "source_image": {
                "sha256": source_hash,
                "hash_definition": "decoded RGB pixel bytes",
                "width": size[0],
                "height": size[1],
            },
            "visualization_provenance": {
                "gradcam": gradcam_provenance,
                "segformer": segformer_provenance,
                "yolo": provenance("yolo", "model_detection"),
                "vessel": {
                    "kind": if vascular.biomarkers.trained_vessel_model {
                        "model_av_segmentation_and_morphometry"
                    } else {
                        "computed_image_processing"
                    },
                    "model": if vascular.biomarkers.trained_vessel_model {
                        self.manifest["av_vessel"].clone()
                    } else {
                        Value::Null
                    },
                    "optic_disc_model": if vascular.biomarkers.trained_vessel_model {
                        self.manifest["optic_disc"].clone()
                    } else {
                        Value::Null
                    },
                    "source_image_sha256": source_hash,
                    "source_size": size,
                    "coordinate_system": "768x768 FOV-cropped model grid for A/V + Zone B AVR; source RGB coordinates for Frangi morphometry",
                    "preprocessing": "768x768 MobileNetV2 U-Net A/V segmentation + VascX disc_may26 optic-disc detector + Knudtson Zone B AVR with explicit abstention; paired with Frangi Hessian morphometry (SegFormer MA/HE dark-lesion exclusion)",
                    "trained_vessel_model": vascular.biomarkers.trained_vessel_model,
                    "avr_status": vascular.biomarkers.avr.status,
                    "status": vessel_status,
                },
            },
            "model_provenance": model_provenance,
            "canonical_evidence": canonical_evidence,
            "research_disclaimer": "CardioVisionAI is an experimental research system. Retinal classifications and experimental scores reflect statistical associations in development cohorts. They do NOT provide diagnostic certainty, prospective 5/10-year risk assessment, or therapeutic validation.",
        });
        Ok(Inference {
            response,
            gradcam,
            retfound_probabilities: retfound_scores.as_deref().map(heads::target_scores),
            clinical_probabilities: clinical_scores.as_deref().map(heads::target_scores),
        })
    }

    fn quality(&self, image: &RgbImage) -> Result<Value, InferenceError> {
        let usability = cv::assess_image_usability(image);
        let tier = usability["gradability_tier"].as_str().unwrap_or("Unknown");
        if usability["is_interpretable"] != true {
            let reason = usability["reason"].as_str().unwrap_or("invalid_field");
            return Err(InferenceError::QualityRejected(format!(
                "Image rejected: uninterpretable or non-retinal image ({reason})"
            )));
        }
        let tensor = match cv::eyeq_tensor(image) {
            Ok(tensor) => tensor,
            Err(error) => {
                let message = format!("ValueError: {error}");
                return Ok(json!({
                    "status": "PREPROCESSING_ERROR",
                    "quality_label": "Unknown",
                    "quality_index": null,
                    "is_acceptable": true,
                    "confidence": null,
                    "mode": "shadow_monitoring",
                    "eyeq_shadow_rejected": false,
                    "preprocessing_error": message,
                    "quality_warning": format!("EyeQ preprocessing failed ({message}); governed by independent retinal interpretability safeguard."),
                    "usability": usability,
                    "gradability_tier": tier,
                    "decision_rule": "EyeQ preprocessing error; governed by interpretability safeguard",
                    "model": self.manifest["eyeq"],
                    "probabilities": {},
                }));
            }
        };
        let eyeq = self
            .eyeq
            .predict(&tensor, &EYEQ_INPUT, EYEQ_OUTPUT)
            .map_err(InferenceError::Model)?;
        let probabilities = softmax(&eyeq[0]);
        let index = selected_class(&probabilities, &[1.0; 3]).map_err(InferenceError::Model)?;
        let label = EYEQ_CLASSES[index];
        let warning = match (tier, label) {
            ("Partially Interpretable", _) => Some(
                "Partially interpretable retinal photograph (media haze, partial shadow, or reduced focus); research analysis completed automatically — interpret subtle lesions with caution.",
            ),
            (_, "Reject") => Some(
                "Suboptimal image quality noted by EyeQ shadow monitor (illumination, contrast, or focus variation); research analysis completed automatically — interpret findings with caution.",
            ),
            (_, "Usable") => Some(
                "Acceptable retinal quality (Usable) with minor illumination or focus variation.",
            ),
            _ => None,
        };
        Ok(json!({
            "status": "CHECKED",
            "quality_label": label,
            "quality_index": index,
            "is_acceptable": true,
            "confidence": f64::from(probabilities[index]),
            "mode": "shadow_monitoring",
            "eyeq_shadow_rejected": label == "Reject",
            "gradability_tier": tier,
            "quality_warning": warning,
            "usability": usability,
            "decision_rule": format!("EyeQ shadow monitoring (non-blocking); gradability_tier={tier}"),
            "model": self.manifest["eyeq"],
            "probabilities": probability_map(&EYEQ_CLASSES, &probabilities),
        }))
    }
}

fn read_asset<T: DeserializeOwned>(
    root: &Path,
    manifest: &Manifest,
    name: &str,
) -> Result<T, String> {
    let path = root.join(manifest.asset(name)?);
    let file = File::open(&path).map_err(|error| format!("{}: {error}", path.display()))?;
    serde_json::from_reader(BufReader::new(file))
        .map_err(|error| format!("{}: {error}", path.display()))
}

fn softmax(logits: &[f32]) -> Vec<f32> {
    let max = logits.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let mut probabilities: Vec<_> = logits.iter().map(|logit| (logit - max).exp()).collect();
    let sum = probabilities.iter().sum::<f32>();
    probabilities
        .iter_mut()
        .for_each(|probability| *probability /= sum);
    probabilities
}

fn selected_class(probabilities: &[f32], calibration: &[f32]) -> Result<usize, String> {
    probabilities
        .iter()
        .zip(calibration)
        .enumerate()
        .map(|(index, (probability, weight))| (index, probability * weight))
        .max_by(|(i, a), (j, b)| a.total_cmp(b).then_with(|| j.cmp(i)))
        .map(|(index, _)| index)
        .ok_or_else(|| "Classifier returned no scores".into())
}

fn probability_map(classes: &[&str], probabilities: &[f32]) -> Value {
    Value::Object(
        classes
            .iter()
            .zip(probabilities)
            .map(|(name, probability)| ((*name).to_owned(), json!(f64::from(*probability))))
            .collect(),
    )
}

fn encode_jpeg(image: &RgbImage, quality: u8) -> Result<String, String> {
    let mut jpeg = Vec::new();
    JpegEncoder::new_with_quality(&mut jpeg, quality)
        .encode_image(image)
        .map_err(|error| error.to_string())?;
    Ok(base64::encode(&jpeg))
}
