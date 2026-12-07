use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;

const TARGETS: [(&str, &str); 3] = [
    ("CVD", "Cardiovascular Disease indicator"),
    ("CAD", "Coronary Artery Disease"),
    ("Stroke", "Stroke"),
];
const HORIZON: &str = "None (Retrospective classification)";
const CLINICAL_MODEL: &str = "Clinical-only MLP (GELU, fold 0)";
const RETFOUND_MODEL: &str = "RETFound ViT-Large (Nature CFP + LoRA final fold 0)";
const SCORE_DISCLAIMER: &str = "Experimental research model scores based on retrospective developmental cohort. These values reflect exploratory statistical associations, NOT a validated 5-year or 10-year cardiovascular risk probability, and do not constitute a medical diagnosis.";

pub(crate) fn target_scores(scores: &[f32]) -> Value {
    Value::Object(
        TARGETS
            .into_iter()
            .zip(scores)
            .map(|((name, _), score)| (name.to_owned(), json!(f64::from(*score))))
            .collect(),
    )
}

#[derive(Deserialize)]
pub(crate) struct Layer {
    weight: Vec<Vec<f32>>,
    bias: Vec<f32>,
}

#[derive(Deserialize)]
pub(crate) struct ClinicalHead {
    layers: [Layer; 3],
}

#[derive(Deserialize)]
pub(crate) struct ClinicalPreprocessing {
    age_mean: f64,
    age_std: f64,
    gender_categories_train_only: Vec<String>,
}

impl ClinicalHead {
    pub(crate) fn validate(&self, preprocessing: &ClinicalPreprocessing) -> Result<(), String> {
        for (layer, (input, output)) in self.layers.iter().zip([(3, 8), (8, 16), (16, 3)]) {
            if layer.weight.len() != output
                || layer
                    .weight
                    .iter()
                    .any(|row| row.len() != input || !finite(row))
                || layer.bias.len() != output
                || !finite(&layer.bias)
            {
                return Err("Invalid ClinicalHead layer dimensions or weights".into());
            }
        }
        if !preprocessing.age_mean.is_finite()
            || !preprocessing.age_std.is_finite()
            || preprocessing.age_std <= 0.0
            || preprocessing.gender_categories_train_only.is_empty()
        {
            return Err("Invalid ClinicalHead preprocessing configuration".into());
        }
        Ok(())
    }

    fn predict(&self, input: [f32; 3]) -> Vec<f32> {
        let mut values = input.to_vec();
        for (index, layer) in self.layers.iter().enumerate() {
            values = layer
                .weight
                .iter()
                .zip(&layer.bias)
                .map(|(row, bias)| {
                    let linear = row.iter().zip(&values).map(|(x, y)| x * y).sum::<f32>() + bias;
                    if index == 2 {
                        sigmoid(linear)
                    } else {
                        gelu(linear)
                    }
                })
                .collect();
        }
        values
    }

    pub(crate) fn evaluate(
        &self,
        preprocessing: &ClinicalPreprocessing,
        age: Option<f64>,
        sex: Option<&str>,
        source: &Value,
    ) -> (Value, Option<Vec<f32>>) {
        let (Some(age), Some(sex)) = (age, sex) else {
            return (
                json!({
                    "status": "NOT_PROVIDED",
                    "reason": "Age and Sex variables are required for clinical association evaluation.",
                    "is_experimental": true,
                }),
                None,
            );
        };
        let sex = sex.trim().to_lowercase();
        if !(0.0..=120.0).contains(&age)
            || !preprocessing.gender_categories_train_only.contains(&sex)
        {
            return (
                json!({
                    "status": "ERROR",
                    "error": "Clinical age/sex outside supported input domain",
                    "is_experimental": true,
                }),
                None,
            );
        }
        let input = [
            ((age - preprocessing.age_mean) / preprocessing.age_std) as f32,
            u8::from(matches!(sex.as_str(), "female" | "f")) as f32,
            u8::from(matches!(sex.as_str(), "male" | "m")) as f32,
        ];
        let scores = self.predict(input);
        (association(CLINICAL_MODEL, source, &scores), Some(scores))
    }
}

#[derive(Deserialize)]
pub(crate) struct CalibratorParams {
    pub a: f64,
    pub b: f64,
}

#[derive(Deserialize)]
pub(crate) struct TargetStacker {
    pub features: Vec<String>,
    pub scaler_mean: Vec<f64>,
    pub scaler_std: Vec<f64>,
    pub coef: Vec<f64>,
    pub intercept: f64,
    pub calibrator: CalibratorParams,
}

#[derive(Deserialize)]
pub(crate) struct FusionCalibrator {
    pub schema_version: u32,
    pub model_name: String,
    pub full: BTreeMap<String, TargetStacker>,
    pub no_demographics: BTreeMap<String, TargetStacker>,
}

#[derive(Debug, Clone, Serialize)]
pub(crate) struct FeatureContribution {
    pub feature: String,
    pub label: String,
    pub contribution: f64,
    pub direction: &'static str,
}

#[derive(Debug, Clone)]
pub(crate) struct TargetFusionPrediction {
    pub raw_logit: f64,
    pub cal_logit: f64,
    pub probability: f64,
    #[allow(dead_code)]
    pub contributions: BTreeMap<String, f64>,
    pub top_contributions: Vec<FeatureContribution>,
}

impl FusionCalibrator {
    pub(crate) fn validate(&self) -> Result<(), String> {
        if self.schema_version != 1 {
            return Err(format!(
                "Unsupported fusion_calibrator schema_version: {}",
                self.schema_version
            ));
        }
        if self.model_name.trim().is_empty() {
            return Err("Invalid fusion_calibrator: empty model_name".into());
        }
        for (mode_name, map) in [("full", &self.full), ("no_demographics", &self.no_demographics)] {
            for (target, _) in TARGETS {
                let stacker = map.get(target).ok_or_else(|| {
                    format!("Missing target {target} in fusion_calibrator.{mode_name}")
                })?;
                let n = stacker.features.len();
                if n == 0 || n > 10 {
                    return Err(format!(
                        "Invalid feature count ({n}) in fusion_calibrator.{mode_name}.{target}"
                    ));
                }
                if stacker.scaler_mean.len() != n
                    || stacker.scaler_std.len() != n
                    || stacker.coef.len() != n
                    || !stacker.scaler_mean.iter().all(|v| v.is_finite())
                    || !stacker
                        .scaler_std
                        .iter()
                        .all(|v| v.is_finite() && *v > 0.0)
                    || !stacker.coef.iter().all(|v| v.is_finite())
                    || !stacker.intercept.is_finite()
                    || !stacker.calibrator.a.is_finite()
                    || !stacker.calibrator.b.is_finite()
                {
                    return Err(format!(
                        "Invalid weights/scaler/calibrator in fusion_calibrator.{mode_name}.{target}"
                    ));
                }
            }
        }
        Ok(())
    }

    pub(crate) fn predict_target(
        &self,
        full_mode: bool,
        target: &str,
        features: &BTreeMap<&str, f64>,
    ) -> Result<TargetFusionPrediction, String> {
        let mode_map = if full_mode {
            &self.full
        } else {
            &self.no_demographics
        };
        let stacker = mode_map
            .get(target)
            .ok_or_else(|| format!("Missing fusion stacker for target {target}"))?;

        let mut raw_logit = stacker.intercept;
        let mut contributions = BTreeMap::new();
        let mut top = Vec::with_capacity(stacker.features.len());

        for i in 0..stacker.features.len() {
            let feat_name = &stacker.features[i];
            let z = match features.get(feat_name.as_str()) {
                Some(&x) if x.is_finite() => (x - stacker.scaler_mean[i]) / stacker.scaler_std[i],
                _ => 0.0,
            };
            let contrib = stacker.coef[i] * z;
            raw_logit += contrib;
            contributions.insert(feat_name.clone(), contrib);
            top.push(FeatureContribution {
                feature: feat_name.clone(),
                label: feature_display_label(feat_name),
                contribution: round_decimal(contrib, 6),
                direction: if contrib >= 0.0 {
                    "increases_association"
                } else {
                    "decreases_association"
                },
            });
        }

        top.sort_by(|a, b| {
            b.contribution
                .abs()
                .total_cmp(&a.contribution.abs())
                .then_with(|| a.feature.cmp(&b.feature))
        });

        let cal_logit = stacker.calibrator.a * raw_logit + stacker.calibrator.b;
        let probability = 1.0 / (1.0 + (-cal_logit).exp());
        Ok(TargetFusionPrediction {
            raw_logit,
            cal_logit,
            probability,
            contributions,
            top_contributions: top,
        })
    }
}

fn feature_display_label(name: &str) -> String {
    match name {
        "age" => "Age".into(),
        "sex_male" => "Sex (Male)".into(),
        "retfound_logit_CVD" => "RETFound CVD Logit".into(),
        "retfound_logit_CAD" => "RETFound CAD Logit".into(),
        "retfound_logit_Stroke" => "RETFound Stroke Logit".into(),
        "eyepacs_dr_prob_ge2" => "EyePACS DR (>=Moderate)".into(),
        "eyepacs_expected_severity" => "EyePACS Expected DR Severity".into(),
        "yolo_venous_beading" => "YOLO Venous Beading".into(),
        "vad" => "Vessel Area Density (VAD)".into(),
        "fractal_dimension_skeleton" => "Fractal Dimension (D0)".into(),
        "tortuosity_wmean" => "Vessel Tortuosity (W-DM)".into(),
        "mean_caliber_fov_pct" => "Mean Vessel Caliber (% FOV)".into(),
        other => other.to_owned(),
    }
}

pub(crate) fn evaluate_cvd(
    retfound_logits: Option<&[f32]>,
    retfound_scores: Option<&[f32]>,
    clinical: Value,
    retfound_source: &Value,
    fusion_calibrator: &FusionCalibrator,
    age: Option<f64>,
    sex: Option<&str>,
) -> Value {
    let retfound = match retfound_scores {
        Some(scores) => association(RETFOUND_MODEL, retfound_source, scores),
        None => json!({
            "status": "ERROR",
            "error": "RETFound inference failed",
            "is_experimental": true,
        }),
    };
    let targets = &retfound["targets"];
    let predictions = TARGETS
        .iter()
        .filter_map(|(name, _)| {
            targets
                .get(name)
                .map(|value| (name.to_lowercase(), value["score"].clone()))
        })
        .collect::<serde_json::Map<_, _>>();
    let targets = targets.as_object().cloned().unwrap_or_default();
    let fusion = fuse_calibrated(
        retfound_logits,
        &Value::Object(targets.clone()),
        &clinical,
        fusion_calibrator,
        age,
        sex,
    );
    json!({
        "status": retfound["status"],
        "is_experimental": true,
        "method": retfound["model"].as_str().unwrap_or("Unavailable"),
        "time_horizon": HORIZON,
        "calibrated_clinical_risk": false,
        "target_predictions": predictions,
        "targets": targets,
        "image_retfound": retfound,
        "clinical_tabular": clinical,
        "multimodal_fusion": fusion,
        "clinical_inputs": { "age": age, "sex": sex },
        "caveats": [
            "Retrospective developmental cohort association only",
            "Not future cardiovascular risk",
            "Not a medical diagnosis"
        ],
        "disclaimer": "Experimental research model scores from a retrospective development cohort; uncalibrated and not prospective risk or a medical diagnosis.",
    })
}

fn association(model: &str, source: &Value, scores: &[f32]) -> Value {
    let targets = TARGETS
        .into_iter()
        .zip(scores)
        .map(|((name, description), score)| {
            let score = f64::from(*score);
            (
                name.to_owned(),
                json!({
                    "score": round_decimal(score, 4),
                    "score_pct": round_decimal(score * 100.0, 1),
                    "description": description,
                }),
            )
        })
        .collect::<serde_json::Map<_, _>>();
    json!({
        "status": "CALCULATED",
        "model": model,
        "source": source,
        "is_experimental": true,
        "time_horizon": HORIZON,
        "calibrated_clinical_risk": false,
        "targets": targets,
        "disclaimer": SCORE_DISCLAIMER,
    })
}

fn fuse_calibrated(
    retfound_logits: Option<&[f32]>,
    image: &Value,
    clinical: &Value,
    calibrator: &FusionCalibrator,
    age: Option<f64>,
    sex: Option<&str>,
) -> Value {
    let Some(logits) = retfound_logits.filter(|l| l.len() == TARGETS.len()) else {
        return json!({
            "status": "UNAVAILABLE",
            "model": calibrator.model_name,
            "reason": "RETFound retinal logits are required for calibrated multimodal stacking.",
            "is_experimental": true,
            "calibrated_clinical_risk": false,
        });
    };

    if clinical["status"] == "ERROR" {
        return json!({
            "status": "UNAVAILABLE",
            "model": calibrator.model_name,
            "reason": "Invalid clinical age/sex inputs; multimodal stacking aborted.",
            "is_experimental": true,
            "calibrated_clinical_risk": false,
        });
    }

    let full_mode = clinical["status"] == "CALCULATED" && age.is_some() && sex.is_some();
    let mut features = BTreeMap::new();
    features.insert("retfound_logit_CVD", f64::from(logits[0]));
    features.insert("retfound_logit_CAD", f64::from(logits[1]));
    features.insert("retfound_logit_Stroke", f64::from(logits[2]));
    if full_mode {
        if let Some(a) = age {
            features.insert("age", a);
        }
        if let Some(s) = sex {
            let sex_norm = s.trim().to_lowercase();
            let sex_male = if matches!(sex_norm.as_str(), "male" | "m") {
                1.0
            } else {
                0.0
            };
            features.insert("sex_male", sex_male);
        }
    }

    let mut targets = serde_json::Map::new();
    let mut top_contributions_by_target = serde_json::Map::new();
    for (name, _) in TARGETS {
        let Ok(pred) = calibrator.predict_target(full_mode, name, &features) else {
            continue;
        };
        let mut entry = json!({
            "score": round_decimal(pred.probability, 4),
            "score_pct": round_decimal(pred.probability * 100.0, 1),
            "raw_logit": round_decimal(pred.raw_logit, 6),
            "cal_logit": round_decimal(pred.cal_logit, 6),
            "top_contributions": pred.top_contributions,
        });
        if let Some(clinical_score) = clinical["targets"][name]["score"].as_f64() {
            entry["clinical_score"] = json!(clinical_score);
        }
        if let Some(image_score) = image[name]["score"].as_f64() {
            entry["image_score"] = json!(image_score);
        }
        top_contributions_by_target.insert(name.to_owned(), json!(pred.top_contributions));
        targets.insert(name.to_owned(), entry);
    }

    let mode = if full_mode { "full" } else { "no_demographics" };
    let model_label = if full_mode {
        calibrator.model_name.clone()
    } else {
        format!("{} [No-Demographics Fallback]", calibrator.model_name)
    };
    let mut out = json!({
        "status": "CALCULATED",
        "mode": mode,
        "model": model_label,
        "is_experimental": true,
        "calibrated_clinical_risk": false,
        "time_horizon": HORIZON,
        "targets": targets,
        "top_contributions": top_contributions_by_target,
        "disclaimer": SCORE_DISCLAIMER,
    });
    if !full_mode {
        out["fallback_reason"] = json!(
            "Age and/or Sex omitted; evaluated calibrated retinal-only stacker fallback."
        );
    }
    out
}

fn round_decimal(value: f64, decimals: usize) -> f64 {
    // Decimal formatting handles binary values adjacent to an exact decimal tie.
    format!("{value:.decimals$}").parse().unwrap_or(value)
}

unsafe extern "C" {
    fn erff(x: f32) -> f32;
}

fn gelu(x: f32) -> f32 {
    // erff is part of macOS libSystem and accepts every f32 input.
    0.5 * x * (1.0 + unsafe { erff(x * std::f32::consts::FRAC_1_SQRT_2) })
}

pub(crate) fn sigmoid(logit: f32) -> f32 {
    1.0 / (1.0 + (-logit).exp())
}

fn finite(values: &[f32]) -> bool {
    values.iter().all(|value| value.is_finite())
}

pub(crate) const CAM_CHANNELS: usize = 768;
pub(crate) const CAM_SIDE: usize = 14;

#[derive(Deserialize)]
pub(crate) struct CamHead {
    norm_weight: Vec<f32>,
    norm_bias: Vec<f32>,
    norm_eps: f32,
    linear_weight: Vec<Vec<f32>>,
    linear_bias: Vec<f32>,
}

impl CamHead {
    pub(crate) fn validate(&self) -> Result<(), String> {
        if self.norm_weight.len() != CAM_CHANNELS
            || !finite(&self.norm_weight)
            || self.norm_bias.len() != CAM_CHANNELS
            || !finite(&self.norm_bias)
            || !self.norm_eps.is_finite()
            || self.norm_eps <= 0.0
            || self.linear_weight.len() != 5
            || self
                .linear_weight
                .iter()
                .any(|row| row.len() != CAM_CHANNELS || !finite(row))
            || self.linear_bias.len() != 5
            || !finite(&self.linear_bias)
        {
            return Err("Invalid analytical Grad-CAM head".into());
        }
        Ok(())
    }

    pub(crate) fn gradcam(&self, features: &[f32], class_index: usize) -> Result<Vec<f32>, String> {
        const AREA: usize = CAM_SIDE * CAM_SIDE;
        if features.len() != CAM_CHANNELS * AREA || class_index >= self.linear_weight.len() {
            return Err("Unexpected analytical Grad-CAM input".into());
        }
        let pooled = features
            .chunks_exact(AREA)
            .map(|plane| plane.iter().sum::<f32>() / AREA as f32)
            .collect::<Vec<_>>();
        let mean = pooled.iter().sum::<f32>() / CAM_CHANNELS as f32;
        let variance = pooled
            .iter()
            .map(|value| (value - mean).powi(2))
            .sum::<f32>()
            / CAM_CHANNELS as f32;
        let std_dev = (variance + self.norm_eps).sqrt();
        let normalized = pooled.iter().map(|value| (value - mean) / std_dev);
        let upstream = self.linear_weight[class_index]
            .iter()
            .zip(&self.norm_weight)
            .map(|(linear, gamma)| linear * gamma)
            .collect::<Vec<_>>();
        let upstream_mean = upstream.iter().sum::<f32>() / CAM_CHANNELS as f32;
        let correlation = upstream
            .iter()
            .zip(normalized.clone())
            .map(|(g, z)| g * z)
            .sum::<f32>()
            / CAM_CHANNELS as f32;

        // Differentiate LayerNorm, then distribute each pooled gradient over its feature plane.
        let weights = upstream.iter().zip(normalized).map(|(gradient, z)| {
            (gradient - upstream_mean - z * correlation) / (std_dev * AREA as f32)
        });
        let mut cam = vec![0.0; AREA];
        for (plane, weight) in features.chunks_exact(AREA).zip(weights) {
            for (pixel, activation) in cam.iter_mut().zip(plane) {
                *pixel += weight * activation;
            }
        }
        cam.iter_mut().for_each(|value| *value = value.max(0.0));
        Ok(cam)
    }
}
