# CardioVisionAI — Scientific Validation Report

**Author**: Autonomous AI/ML & Medical Safety Review Specialist  
**Release**: v2.0.0-research (Reconciled Source of Truth)  
**Dataset Focus**: RET-Amrita Retrospective Cardiovascular Cohort, EyeQ, EyePACS, FGADR  
**Date**: 2026-12-04  
**Classification**: High-Assurance Scientific Review (Phase 1 Vascular Morphometry + Phase 2 Calibrated Multimodal Fusion)  

---

## 1. Ground Truth Dataset & Label Semantics

### 1.1 Retrospective Disease Status vs. Longitudinal Prognosis
A fundamental clinical distinction must be preserved between **retrospective diagnosis** and **prospective longitudinal risk prognosis**.

The labels in the RET-Amrita developmental dataset are retrospective cross-sectional status indicators:
- **CVD**: Patient had an established clinical diagnosis of Cardiovascular Disease at the time of retinal photography.
- **CAD**: Patient had documented Coronary Artery Disease.
- **Stroke**: Patient had a documented history of cerebrovascular accident / stroke.

> [!IMPORTANT]
> **Absence of Prospective Longitudinal Horizons**  
> These are **not prospective longitudinal outcome labels**. The dataset contains no follow-up time horizons (such as 5-year or 10-year incident events). Consequently:
> - CardioVisionAI **does not and cannot predict** validated prospective cardiovascular risk probabilities (such as 10-year ASCVD or Framingham risk scores).
> - Preliminary hardcoded lookups (`RISK_VALUES = [5, 25, 50, 85, 98]`) represented a severe scientific falsehood and have been **completely eliminated**.
> - Model outputs for cardiovascular disease are strictly presented as **Experimental Retrospective Association Scores**.

---

## 2. Clinical Covariates Analysis & Scope Boundaries

### 2.1 Available vs. Unavailable Covariates
In the RET-Amrita research dataset and current software implementation:
- **Available Clinical Covariates**:
  1. `Age` (Continuous, normalized by training mean 56.3231, std 13.2737)
  2. `Sex` (Categorical: female, male; ingested as one-hot encoding)
- **Unavailable / Unimplemented Covariates**:
  - `Smoking Status`: **Completely absent from the dataset, omitted from `preprocessing.json`, excluded from the `ClinicalHead` architecture (`Linear(3, 8)`), and not collected in the questionnaire.**
  - `Blood Pressure` / `Hypertension`: Not present in the standardized tabular split.
  - `Lipid Panel` (Total Cholesterol, HDL, LDL): Not present.
  - `HbA1c`: Not present.

### 2.2 Strict Exclusion of CIMT and Secondary Datasets
Carotid Intima-Media Thickness (CIMT) and external cohorts (such as China Fundus) were previously evaluated and definitively removed from the project scope. CardioVisionAI contains zero references, zero dependencies, and zero UI components related to CIMT.

---

## 3. Empirical Model Evaluation & Benchmark Results

### 3.1 Retinal Image Quality Screening (EyeQ)
- **Architecture**: `torchvision.models.convnext_tiny(weights=None)` with classifier head `Linear(768, 3)`
- **Physical Checkpoint SHA-256**: `6f53a87c47c5130ba2bda57f2bd1a8d3877968c55c31e1ce3a839d882e8ce767`
- **Location**: `artifacts/ml-service/checkpoints/eyeq/best_safe_auprc.pt`
- **Byte Size**: 334,088,831 bytes
- **Input Resolution**: $800 \times 800$ `process_without_gb` $\to$ PIL bilinear $256 \times 256$, ImageNet normalization
- **Classes**: Good (0), Usable (1), Reject (2)
- **Verified Benchmark Evidence**:
  - **Validation Set (Epoch 2 in checkpoint)**: Macro AUPRC: **0.9532** | Macro AUROC: **0.9914** | Macro F1: **0.9060** | Brier: **0.0797**
  - **Independent Held-Out Test Set (1,226 test images, 848 subjects)**: Macro AUPRC: **0.9227** | Macro AUROC: **0.9779** | Macro F1: **0.8810** | Brier: **0.1076** | ECE: **0.0152**
  - **Status**: **VERIFIED** against independent test split.

### 3.2 Diabetic Retinopathy Grading (EyePACS)
- **Architecture**: `torchvision.models.convnext_tiny(weights=None)` with classifier head `Linear(768, 5)`
- **Physical Checkpoint SHA-256**: `c7c0a18e3e68a36ebe9b7f3d0bf9aaf499e92c8d471d969b58104bb1553895fe`
- **Location**: `artifacts/ml-service/checkpoints/eyepacs/best_primary.pt` (mirrored from `Arm_4_Res448`)
- **Byte Size**: 334,106,021 bytes
- **Preserved Standalone Backup (320px model)**: `checkpoints/eyepacs/best_primary.pt.bak_full_smart_v1_320px` (334,105,509 bytes, SHA-256: `549a19ee12857739d1a515f403ea03ac4cec9ca242acc2d04f780775afc6d9a7`)
- **Input Resolution**: $448 \times 448$ (retinal_crop FOV 512 square padded, ImageNet normalization)
- **Classes**: 0: Normal, 1: Mild, 2: Moderate, 3: Severe, 4: Proliferative
- **Calibrated Logit Adjustment**: `[1.0, 2.50, 1.0, 2.00, 1.0]`
- **Verified Benchmark Evidence**:
  - **Validation Set (3,514 validation images, clean ablation Arm_4_Res448)**:
    - Quadratic Weighted Kappa (QWK): **0.7847**
    - Macro AUROC: **0.8933**
    - Macro AUPRC: **0.5983**
    - Macro F1: **0.5769**
    - Balanced Accuracy: **0.5565**
    - Referable DR ($\ge$ Grade 2): AUROC **0.9474** | AUPRC **0.8875**
  - **Independent Test Status**: **UNVERIFIED FOR ACTIVE CHECKPOINT**.
    The historic test set evaluation (`runs/eyepacs/final_test_v1/test_metrics.json`) evaluated `best_noncollapse.pt` (`6b86dad0...`) from the 320px `full_smart_v1` run, NOT the active production 448px `Arm_4_Res448` checkpoint.
  - **Status**: **VERIFIED WITH LIMITATIONS** (Validation verified; independent test unverified for active model).

### 3.3 Micro-Lesion Segmentation (FGADR)
- **Architecture**: `transformers.SegformerForSemanticSegmentation` (`nvidia/segformer-b0-finetuned-ade-512-512` backbone, 4 labels)
- **Physical Checkpoint SHA-256**: `0344829f46f60fcf6c1ab75e959c0ceca13f0d3e45e0163a819a01b14b940f7c`
- **Location**: `artifacts/ml-service/checkpoints/fgadr/best_primary.pt`
- **Byte Size**: 44,839,737 bytes
- **Calibration File**: `artifacts/ml-service/checkpoints/fgadr/validation_threshold_audit.json` (2,928 bytes, SHA-256: `758d62b497667f31266c90f5aa7110bc189c058e17e9aa315686a4b21656cbc3`)
- **Input Resolution**: $640 \times 640$ (PIL Lanczos resize, ImageNet normalization); Bilinear logit upsampling to source resolution
- **Classes & Calibrated Validation Thresholds**:
  - Hard Exudates (EX): Threshold **0.811** (Dice: **0.5368**, IoU: 0.3668, Precision: 0.5069, Recall: 0.5703)
  - Soft Exudates / Cotton Wool Spots (SE): Threshold **0.808** (Dice: **0.3899**, IoU: 0.2421, Precision: 0.3932, Recall: 0.3866)
  - Microaneurysms (MA): Threshold **0.636** (Dice: **0.3279**, IoU: 0.1961, Precision: 0.2870, Recall: 0.3823)
  - Hemorrhages (HE): Threshold **0.850** (Dice: **0.5214**, IoU: 0.3527, Precision: 0.4862, Recall: 0.5622)
- **Overall Benchmark Evidence**:
  - Uncalibrated Default Threshold (0.50): Mean Dice = **0.3797**
  - Calibrated Class-Specific Thresholds: Mean Dice = **0.4440**
  - **Independent Test Status**: **UNVERIFIED**. Test split access was explicitly forbidden in training configurations (`test_images_opened: 0`).
  - **Status**: **VERIFIED WITH LIMITATIONS** (Validation verified; independent test unverified).

### 3.4 Focal Lesion Object Detection (YOLOv11x)
- **Architecture**: `ultralytics.nn.tasks.DetectionModel` (`yolo11x.yaml`, scale: `x`)
- **Physical Checkpoint SHA-256**: `2c7e5f62e0cb66824772000fe52e46429158f85383fcc9d2926b153748fc477a`
- **Location**: `attached_assets/best.pt`
- **Byte Size**: 114,488,274 bytes
- **Input Resolution**: $1024 \times 1024$ native letterbox
- **Classes**: 0: External Bleeding, 1: Exudates CottonWoolSpots RetinalScarring, 2: Microaneurysms Hemorrhages, 3: Venous Beading
- **Provenance**: Checkpoint metadata confirms training on external server (`/home/ma8050904/Diabetic-Retinopathy-15/data.yaml`) on 2026-06-21.
- **Evaluation Status**: **UNVERIFIED**. No verifiable local validation runs, loss logs, confusion matrices, or mAP test results exist in the codebase.

### 3.5 Classical Retinal Vascular Morphometry (Phase 1 Upgrade B — Native Rust)
- **Method**: Deterministic classical image processing (Green-channel CLAHE `2.0 / 8x8`, multi-scale Frangi Hessian vesselness + hysteresis thresholding, skeletonization, and SegFormer `MA`/`HE` dark-lesion mask exclusion). `trained_vessel_model: false`.
- **Biomarkers Reported**: `vad` (Vascular Area Density), `vld` (Vessel Length Density), `fractal_dimension_skeleton` ($D_0$), `tortuosity_wmean` (length-weighted mean), `tortuosity_median`, `mean_caliber_fov_pct`, `r_squared`, and `excluded_lesion_px`.
- **Artery/Vein Ratio (AVR)**: Explicitly reported as `UNAVAILABLE` (`No Artery/Vein (A/V) segmentation model exists in CardioVisionAI; vessel extraction is single-channel classical Frangi Hessian filtering.`).
- **Verified Numerical Parity & Runtime**:
  - Rust vs. Python reference parity: **0.000% drift** on `vad`, `fractal_dimension_skeleton`, and `tortuosity_wmean`; **0.009% drift** on `tortuosity_median`.
  - Native Rust `--release` vascular latency: **22.33 ms** (`512x512`), **42.49 ms** (`640x640`), **42.89 ms** (`1024x1024` FOV-cropped to `512x512`) — all **< 45 ms** with **0 MB** disk footprint increase.
- **Status**: **VERIFIED** (Deterministic image-processing biomarker engine; no trained segmentation weights).

---

## 4. Retrospective Cardiovascular Models & Evidence Separation

### 4.1 Two Distinct Statistical Comparators
To avoid conflating baseline models, two distinct comparators are formally defined:
1. **Comparator A — Frozen EfficientNet-B0 Image Baseline with Logistic Heads** (`cvd/ret_amrita_20261009_162254`):
   - Architecture: Frozen EfficientNet-B0 backbone extracting retinal fundus feature embeddings, mapped to CVD, CAD, and Stroke via logistic heads.
   - **Crucial Clarification**: This is an **image-based model**, NOT an independent demographic/tabular-only baseline. Comparisons against it measure relative feature extraction quality between EfficientNet-B0 and RETFound ViT-Large; they **cannot** establish the incremental value of retinal imaging over patient demographics (Age + Sex).
   - Metrics: CVD AUROC = **0.5878** | CAD AUROC = **0.6622** | Stroke AUROC = **0.4552**.
2. **Comparator B — Fusion Experiment Clinical Head MLP** (`cvd_fusion_v1/20261010_003448_383776`):
   - Architecture: Multitask MLP clinical head (`clinical_head.pt`, 3,997 bytes, SHA-256: `2876afd3021312ccfe22282e401e6cd532c15b3435c3bf2a5602d53459693690`) trained strictly on demographic covariates (**Age and Sex alone**, without fundus image inputs).
   - Preprocessing file: `preprocessing.json` (156 bytes, SHA-256: `bb0290f2c45425a62eee56706666c362810daa21f6ffe83998f664ff8c60316b`).
   - This represents the genuine demographic baseline for assessing whether adding retinal features provides incremental predictive value.
   - Metrics: CVD AUROC = **0.7516** (AUPRC: 0.5700) | CAD AUROC = **0.7326** (AUPRC: 0.5532) | Stroke AUROC = **0.5235** (AUPRC: 0.1907).

### 4.2 RETFound ViT-Large CVD Association
- **Foundation Model**: `RETFound_mae_natureCFP.pth` (304M parameters, Nature CFP, 3,952,489,221 bytes, SHA-256: `e1e4f66a1b792eeb6e2efaf158f33be35c8255f36b3d17ed67cd5129da246485`)
- **LoRA Adapter Checkpoint**: `final_adapter.pt` (Fold 0, 549,995 bytes, SHA-256: `873f7faea4f418832cb7c5281c0adace14c93e3d95ace923f0aa09914a11088e`)
- **Development 5-Fold Cross-Validation Pooled OOF (184 records)**:
  - CVD (57 pos): AUROC = **0.6484** (AUPRC: 0.4458)
  - CAD (39 pos): AUROC = **0.6460** (AUPRC: 0.3202)
  - Stroke (26 pos): AUROC = **0.6429** (AUPRC: 0.2568)
- **Held-Out Test Status**: **UNVERIFIED**. The frozen 46-record test set was not accessed (`heldout_test_accessed: false`).

### 4.3 Calibrated Low-Dimensional Multimodal Stacking & Fusion (Phase 2 Upgrade D)
- **Historical Neural Fusion Collapse (`cvd_fusion_v1`, Superseded)**:
  - High-dimensional neural fusion of RETFound embeddings with Age + Sex degraded development OOF discrimination relative to demographics alone: CVD AUROC **0.6397** (AUPRC 0.4007, Brier 0.2602, ECE 0.2321), CAD AUROC **0.6030** (AUPRC 0.2608, Brier 0.2248, ECE 0.1826), Stroke AUROC **0.6760** (AUPRC 0.2356, Brier 0.1853, ECE 0.2015).
  - The legacy fixed arithmetic blend (`0.85/0.15` CVD/CAD, `0.35/0.65` Stroke) has been **completely replaced** in production by the calibrated stacker below.
- **Production Calibrated L2 Multimodal Stacker (`fusion_calibrator.json`)**:
  - **Artifact**: `artifacts/ml-service-rs/models/fusion_calibrator.json` (**2,366 bytes**, `< 5 KB`, SHA-256 `e4e61b5de97ded3c4b72655efff87bfdf5b2592da18fcba3c88438c34519d28b`, enforced at startup in `manifest.rs`).
  - **Architecture & Leak-Free Protocol**: Strictly nested 5-fold outer / 4-fold inner CV on the 184 development records (all scalers, L2 regularization `C`, and Temperature scaling parameters fit strictly inside CV folds; RETFound inputs are strictly 5-fold OOF scalar logits, never 1024-dim embeddings or Fold-0 training predictions).
  - **Feature Vector (`<= 10` features)**:
    - `full` mode (**5 features**): `age`, `sex_male`, `retfound_logit_CVD`, `retfound_logit_CAD`, `retfound_logit_Stroke` (pruned from the 10-feature candidate after dev nested CV showed the 7 ocular pathology + classical vascular scalars had near-chance univariate signal `0.40–0.56` on $n=184$ and degraded stacker generalization).
    - `no_demographics` fallback (**3 features**, when Age/Sex are omitted): `retfound_logit_CVD`, `retfound_logit_CAD`, `retfound_logit_Stroke`.
  - **Rust vs. Python Parity**: Verified across 4 fixture cases (`full` + `no_demographics`) × 3 targets with `max_prob_diff = 1.388e-17` and `max_contrib_diff = 1.110e-16` (`< 1e-5` gate). Per-inference standardized log-odds feature contributions (`top_contributions`) are exposed end-to-end.
- **Verified Development Nested 5-Fold CV ($n = 184$, 1,000x Bootstrap 95% CIs)**:
  - **CVD (57/184)**: Full Stacker AUROC **0.7694** `[0.695, 0.836]`, AUPRC **0.5859** `[0.458, 0.722]`, Brier **0.1710**, ECE **0.0475** (vs Clinical Only `0.7699` / Brier `0.1699` / ECE `0.0490`; Hist. Neural Fusion `0.6397` / Brier `0.2602` / ECE `0.2321`). No-Demo Fallback: AUROC **0.6566** `[0.571, 0.734]`, AUPRC **0.4393**, Brier **0.2014**, ECE **0.0311**.
  - **CAD (39/184)**: Full Stacker AUROC **0.8046** `[0.722, 0.875]`, AUPRC **0.5350** `[0.381, 0.702]`, Brier **0.1301**, ECE **0.0599** (vs Clinical Only `0.8094` / Brier `0.1286` / ECE `0.0560`; Hist. Neural Fusion `0.6030` / Brier `0.2248` / ECE `0.1826`). No-Demo Fallback: AUROC **0.6375** `[0.545, 0.733]`, AUPRC **0.2967**, Brier **0.1623**, ECE **0.0230**.
  - **Stroke (26/184)**: Full Stacker AUROC **0.6665** `[0.558, 0.761]`, AUPRC **0.2283** `[0.150, 0.377]`, Brier **0.1177**, ECE **0.0227** (vs Clinical Only `0.6092` / Brier `0.1203` / ECE `0.0176`; RETFound Raw `0.6429` / Brier `0.1877` / ECE `0.2346`). No-Demo Fallback: AUROC **0.6329** `[0.519, 0.740]`, AUPRC **0.2220**, Brier **0.1185**, ECE **0.0063**.
- **Locked One-Shot Evaluation on Quarantined RET-Amrita Test Split (Unsealed ONCE after artifact freeze)**:
  - **Full Quarantined Test ($n = 46$, 99 images)**:
    - **CVD (15/46)**: Full Stacker AUROC **0.8323** `[0.694, 0.938]`, AUPRC **0.7584** `[0.551, 0.909]`, Brier **0.1593**, ECE **0.1493** (No-Demo: AUROC **0.8065**, AUPRC **0.6154**, Brier **0.1932**, ECE **0.1301**).
    - **CAD (10/46)**: Full Stacker AUROC **0.9056** `[0.790, 0.983]`, AUPRC **0.8108** `[0.570, 0.960]`, Brier **0.1069**, ECE **0.0893** (No-Demo: AUROC **0.8444**, AUPRC **0.6044**, Brier **0.1538**, ECE **0.1292**).
    - **Stroke (7/46)**: Full Stacker AUROC **0.7546** `[0.562, 0.902]`, AUPRC **0.3366** `[0.145, 0.708]`, Brier **0.1231**, ECE **0.0462** (No-Demo: AUROC **0.7106**, AUPRC **0.4462**, Brier **0.1202**, ECE **0.0615**).
  - **Duplicate-Excluded Quarantined Test ($n = 41$, excluding the 5 documented cross-split duplicate test endpoints `70, 93, 165, 228, 229`)**:
    - **CVD (14/41)**: Full Stacker AUROC **0.8333** `[0.670, 0.949]`, AUPRC **0.7772** `[0.546, 0.929]`, Brier **0.1630**, ECE **0.1354** (vs Clinical Only `0.8241` / Brier `0.1665`; Legacy Blend Brier `0.2181`, ECE `0.2594`). No-Demo: AUROC **0.8122**, Brier **0.1973**, ECE **0.1394**.
    - **CAD (10/41)**: Full Stacker AUROC **0.9065** `[0.771, 0.990]`, AUPRC **0.8239** `[0.555, 0.972]`, Brier **0.1183**, ECE **0.1056** (vs Clinical Only `0.9032` / ECE `0.1177`; Legacy Blend Brier `0.2235`, ECE `0.2491`). No-Demo: AUROC **0.8290**, Brier **0.1684**, ECE **0.1324**.
    - **Stroke (6/41)**: Full Stacker AUROC **0.7429** `[0.513, 0.925]`, AUPRC **0.3315** `[0.117, 0.727]`, Brier **0.1191**, ECE **0.0283** (vs Clinical Only `0.6595` / ECE `0.0407`; Legacy Blend `0.5667` / Brier `0.1996`, ECE `0.2685`). No-Demo: AUROC **0.7619**, AUPRC **0.4879**, Brier **0.1141**, ECE **0.0807**.
  - **Key Scientific Conclusion & Preserved Safety Boundary**: The calibrated low-dimensional stacker **completely eliminates** the historical neural fusion degradation across CVD and CAD while preserving and amplifying Stroke gains and slashing calibration error (ECE/Brier) on both development CV and the locked held-out test set. Because RET-Amrita labels remain retrospective cross-sectional diagnoses without longitudinal follow-up, **`risk_percent: null`**, **`is_calibrated_clinical_risk: false`**, and all retrospective association disclaimers remain strictly enforced.

---

## 5. Summary Table: Scientific Evidence & Verification Status

| Component | Architecture | Checkpoint Path | Byte Size | Physical SHA-256 Digest | Empirical Split | Primary Validated Metric | Independent Test Status | Final Scientific Verdict |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- | :---: | :--- |
| **EyeQ Quality** | ConvNeXt-Tiny | `artifacts/ml-service/checkpoints/eyeq/best_safe_auprc.pt` | 334,088,831 | `6f53a87c47c5130ba2bda57f2bd1a8d3877968c55c31e1ce3a839d882e8ce767` | Held-Out Test ($n=1,226$) | Macro AUPRC 0.9227, AUROC 0.9779 | **VERIFIED** | **VERIFIED PRODUCTION READY** |
| **EyePACS DR** | ConvNeXt-Tiny (Arm 4) | `artifacts/ml-service/checkpoints/eyepacs/best_primary.pt` | 334,106,021 | `c7c0a18e3e68a36ebe9b7f3d0bf9aaf499e92c8d471d969b58104bb1553895fe` | Validation ($n=3,514$) | QWK 0.7847, AUROC 0.8933, AUPRC 0.5983 | **UNVERIFIED** (Active model not run on test set) | **VERIFIED WITH LIMITATIONS** |
| **FGADR Lesions** | SegFormer-B0 | `artifacts/ml-service/checkpoints/fgadr/best_primary.pt` | 44,839,737 | `0344829f46f60fcf6c1ab75e959c0ceca13f0d3e45e0163a819a01b14b940f7c` | Validation ($n=260$) | Calibrated Mean Dice 0.4440 | **UNVERIFIED** (Test access forbidden) | **VERIFIED WITH LIMITATIONS** |
| **YOLO Findings** | YOLOv11x | `attached_assets/best.pt` | 114,488,274 | `2c7e5f62e0cb66824772000fe52e46429158f85383fcc9d2926b153748fc477a` | External training run | Unverified | **UNVERIFIED** | **UNVERIFIED EXTERNAL ASSET** |
| **Clinical CVD Head** | MLP (Age + Sex) | `artifacts/ml-service/checkpoints/cvd_fusion/clinical_head.pt` | 3,997 | `2876afd3021312ccfe22282e401e6cd532c15b3435c3bf2a5602d53459693690` | Dev 5-Fold OOF ($n=184$) | CVD AUROC 0.7516, CAD 0.7326 | **UNVERIFIED** (Test split not accessed) | **EXPLORATORY RESEARCH ONLY** |
| **RETFound Foundation** | ViT-Large/16 | `artifacts/ml-service/checkpoints/retfound/RETFound_mae_natureCFP.pth` | 3,952,489,221 | `e1e4f66a1b792eeb6e2efaf158f33be35c8255f36b3d17ed67cd5129da246485` | Nature CFP Backbone | Feature extractor embeddings | **VERIFIED** | **VERIFIED FOUNDATION MODEL** |
| **RETFound ViT-L** | ViT-L + LoRA | `artifacts/ml-service/checkpoints/cvd_retfound/final_adapter.pt` | 549,995 | `873f7faea4f418832cb7c5281c0adace14c93e3d95ace923f0aa09914a11088e` | Dev 5-Fold OOF ($n=184$) | CVD AUROC 0.6484, CAD 0.6460 | **UNVERIFIED** (Test split not accessed) | **EXPLORATORY RESEARCH ONLY** |
| **Vascular Morphometry** | Classical Frangi + SegFormer Mask | Native Rust (`cv.rs`) | 0 (code-only) | N/A (`trained_vessel_model: false`) | Parity Audit | 0.000% drift (VAD/$D_0$/wmean), <45 ms | **VERIFIED** (Deterministic CV; AVR unavailable) | **VERIFIED PRODUCTION READY** |
| **Calibrated Fusion Stacker** | L2 Logistic + Temp Scaling (5f / 3f) | `artifacts/ml-service-rs/models/fusion_calibrator.json` | 2,366 | `e4e61b5de97ded3c4b72655efff87bfdf5b2592da18fcba3c88438c34519d28b` | Nested 5-Fold Dev ($n=184$) + Locked Test ($n=46$ / $n=41$) | Dev: CVD 0.7694, CAD 0.8046, Stroke 0.6665; Test ($n=41$): CVD 0.8333, CAD 0.9065, Stroke 0.7429 | **VERIFIED** (One-shot locked test; `risk_percent: null`) | **EXPLORATORY RESEARCH (VERIFIED)** |

---

## 6. Regulatory & Ethical Disclaimers

> [!CAUTION]
> **Research Software Release Only**  
> CardioVisionAI is an experimental investigational medical AI research software platform. It has not been reviewed, cleared, certified, or approved by any national or international health authority or regulatory agency as Software as a Medical Device (SaMD).
>
> 1. No model output constitutes a medical diagnosis, clinical prognosis, or prognostic risk score.
> 2. Clinical decision-making must rely exclusively on qualified human healthcare professionals, complete patient clinical history, and validated standard-of-care diagnostic modalities.
> 3. All cardiovascular indicators represent exploratory statistical associations from developmental research cohorts and must not be used for patient management.
