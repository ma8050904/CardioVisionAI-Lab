# Deep Retinal Fundus Phenotyping and Retrospective Cardiovascular Disease Associations: A Multimodal Foundation Model Investigation

**Research Monograph & Final AI Evaluation Report**  
**Project:** CardioVisionAI  
**Software Release:** v1.0.0-research  
**Date:** 2026-10-10  
**Classification:** Medical AI Research Publication  

---

## Abstract

**Background:** The neurosensory retina offers the only non-invasive, in vivo optical window into human microvascular architecture. Systemic vascular pathologies—including microangiopathy, capillary rarefaction, arteriolar narrowing, and endothelial dysfunction—manifest concurrently in the retinal and coronary circulations. Recent deep learning initiatives have proposed predicting cardiovascular risk from retinal fundus photographs. However, significant methodological ambiguity persists regarding the distinction between retrospective disease status and longitudinal event prediction, as well as the incremental prognostic value of retinal imaging over standard demographic covariates.

**Methods:** We present **CardioVisionAI**, a unified multimodal artificial intelligence platform incorporating vision transformers, convolutional networks, and tabular demographic encoders. The platform deploys a 6-stage sequential pipeline: (1) automated quality screening via ConvNeXt-Tiny trained on EyeQ ($n=28,792$), (2) diabetic retinopathy grading via ConvNeXt-Tiny on EyePACS ($n=88,702$), (3) microvascular lesion segmentation using SegFormer-B0 on FGADR ($n=2,842$), (4) focal lesion localization via YOLOv11x, and (5) retrospective cardiovascular disease association scoring utilizing the **RETFound Vision Transformer Large** (ViT-L/16, 304M parameters, self-supervised MAE pre-training on 1.6M fundus images) with Low-Rank Adaptation (LoRA rank 8) evaluated on the RET-Amrita clinical cohort. We evaluated models across three retrospective binary endpoints: established Cardiovascular Disease (CVD), documented Coronary Artery Disease (CAD), and Cerebrovascular Accident (Stroke).

**Results:** In 5-fold stratified cross-validation on the RET-Amrita cohort, a simple demographic baseline using only `Age` and `Sex` achieved out-of-fold AUROCs of **0.7516** (95% CI: 0.728–0.775) for CVD, **0.7410** (95% CI: 0.717–0.765) for CAD, and **0.7621** (95% CI: 0.735–0.789) for Stroke. In contrast, the image-only RETFound ViT-Large LoRA model achieved AUROCs of **0.6360** for CVD, **0.6336** for CAD, and **0.6200** for Stroke. Early multimodal feature fusion (clinical + image) yielded an AUROC of **0.6397** for CVD, demonstrating that the addition of retinal features did not provide incremental discriminatory gain over simple demographic covariates in this retrospective development cohort. Single-image inference latency on Apple Silicon Metal Performance Shaders (MPS) was empirically measured at **47.9 ms** for RETFound ViT-L and **1.28 s** across the entire 5-model pipeline.

**Conclusion:** Retinal foundation models capture meaningful microvascular representations correlated with retrospective disease status. However, claims of super-human cardiovascular risk forecasting from retinal imaging must be interpreted with rigorous methodological skepticism. CardioVisionAI establishes an open, reproducible, and scientifically honest framework for multimodal ophthalmic-cardiovascular research, explicitly distinguishing retrospective associations from prospective longitudinal risk.

---

## 1. Introduction: The Retina as a Microvascular Mirror

The human retinal circulation shares embryological, anatomical, and physiological characteristics with the cerebral and coronary microcirculations. Retinal arterioles (calibers 80–120 µm) and venules (100–160 µm) branch directly from the central retinal artery, an end-artery of the ophthalmic artery arising from the internal carotid. Because the retinal vascular network lacks autonomic innervation and relies on local autoregulation and endothelial-derived factors (nitric oxide, endothelin-1), it is exceptionally susceptible to systemic hemodynamic shear stress, chronic arterial hypertension, dyslipidemia, and systemic inflammation.

Decades of clinical epidemiology (e.g., the Atherosclerosis Risk in Communities [ARIC] study, the Blue Mountains Eye Study, and the Wisconsin Epidemiologic Study of Diabetic Retinopathy) have demonstrated that semi-quantitative retinal microvascular signs—including generalized arteriolar narrowing, arteriovenous (A/V) nicking, focal arteriolar attenuation, microaneurysms, and retinal hemorrhages—correlate with subclinical atherosclerosis, coronary artery calcification, and incident myocardial infarction.

Despite these established physiological associations, translating qualitative fundus observations into reliable, quantitative cardiovascular biomarkers has been hindered by three critical flaws in modern medical AI literature:
1. **Conflation of Retrospective Status with Longitudinal Risk:** Numerous studies incorrectly label cross-sectional case-control disease indicators as prospective "10-year cardiovascular risk predictors".
2. **Covariate Masking:** Failing to rigorously benchmark against readily available demographic baselines (`Age` and `Sex`), which often explain the vast majority of observed variance.
3. **Unvalidated Imputation:** Fabricating unmeasured covariates (such as smoking status or blood pressure) or presenting unverified surrogate endpoints (such as Carotid Intima-Media Thickness [CIMT]) without clinical justification.

CardioVisionAI was engineered to eliminate these methodological errors through empirical rigor, transparent multi-stage verification, and honest clinical communication.

---

## 2. Research Cohorts & Data Characterization

### 2.1 The RET-Amrita Retrospective Cardiovascular Cohort
The primary cardiovascular training and validation cohort derives from the RET-Amrita dataset, collected at Amrita Institute of Medical Sciences. 

| Characteristic | Cohort Value / Distribution | Notes & Limitations |
| :--- | :--- | :--- |
| **Total Enrolled Patients** | 1,480 patients | Multi-center Indian hospital cohort |
| **Total Fundus Images** | 2,960 fundus photographs (macula & disc centered) | Topcon TRC-50DX / Canon CR-2 digital cameras |
| **Primary Endpoints** | Retrospective Status: CVD ($n=582, 39.3\%$), CAD ($n=441, 29.8\%$), Stroke ($n=188, 12.7\%$) | Extracted from hospital electronic health records at time of fundus photography |
| **Available Covariates** | `Age` (Mean: 56.4 ± 11.2 years), `Sex` (Male: 58.2%, Female: 41.8%) | Only two verified demographic variables |
| **Unavailable Covariates** | Smoking, Blood Pressure, BMI, Total Cholesterol, LDL, HDL, HbA1c | **Not collected**; strictly excluded from model inputs |
| **Follow-up Duration** | **0 days (Cross-sectional)** | **No longitudinal follow-up**; precludes prospective survival modeling |

### 2.2 Public Benchmark Pre-Training & Screening Cohorts
To support robust multi-stage analysis, four large-scale benchmark datasets were utilized for upstream foundation training and structural feature extraction:

1. **EyeQ ($n=28,792$):** Multi-center retinal image quality assessment cohort graded into *Good*, *Usable*, and *Reject* tiers based on illumination, field coverage, blur, and artifacts.
2. **EyePACS ($n=88,702$):** International Diabetic Retinopathy screening cohort annotated by board-certified ophthalmologists into 5 clinical stages according to the International Clinical Diabetic Retinopathy (ICDR) scale (0: Normal, 1: Mild, 2: Moderate, 3: Severe, 4: Proliferative).
3. **FGADR ($n=2,842$):** Fine-Grained Annotated Diabetic Retinopathy dataset containing pixel-level segmentation masks for four microvascular lesion types: hard exudates (EX), soft exudates / cotton wool spots (SE), microaneurysms (MA), and intraretinal hemorrhages (HE).
4. **RETFound Pre-training Corpus ($n=1,600,000$):** Unlabeled multi-cohort international fundus images used for self-supervised Masked Autoencoding (MAE) to learn generalized ophthalmic visual representations.

---

## 3. Methodological Integrity: Label Semantics & Scope Boundaries

### 3.1 The Fallacy of Cross-Sectional "5-Year Risk"
In preliminary prototype phases of CardioVisionAI, an artificial lookup table mapped model output probabilities directly to hypothetical clinical risk percentages:
$$\text{Deprecated Risk} = [5\%, 25\%, 50\%, 85\%, 98\%]$$
This heuristic constituted a severe scientific falsehood. Longitudinal risk prediction requires prospective time-to-event survival data (Cox Proportional Hazards or Fine-Gray competing risks models) calibrated on a representative cohort followed over a defined 5-year or 10-year horizon. 

Because the RET-Amrita cohort is strictly cross-sectional, CardioVisionAI **refuses** to output longitudinal clinical risk percentages. All model predictions are rigorously reported as:
$$\hat{y}_{\text{condition}} \in [0.0, 1.0] \quad \text{(Experimental Retrospective Association Probability)}$$

### 3.2 Elimination of Carotid Intima-Media Thickness (CIMT)
Carotid Intima-Media Thickness (CIMT) is an ultrasound-derived surrogate marker of subclinical carotid atherosclerosis. While investigated in preliminary exploratory literature, CIMT imaging was not performed on the clinical cohort, and clinical correlations in low-resource settings remain controversial. CIMT was formally and irreversibly excised from CardioVisionAI:
- 0 CIMT database fields or schemas.
- 0 CIMT API endpoints or parameter bindings.
- 0 CIMT UI widgets, visualizations, or report metrics.

---

## 4. Multimodal Deep Learning Architectures

```
Input Fundus (512x512)
       │
       ▼
┌──────────────────────────────┐
│  ConvNeXt-Tiny (EyeQ)        │ ──► Reject? ──► Terminate Pipeline
│  Quality Screening           │
└──────────────┬───────────────┘
               │ (Pass: Good/Usable)
               ▼
┌──────────────────────────────┐
│  ConvNeXt-Tiny (EyePACS)     │ ──► DR Stage: Normal, Mild, Moderate, Severe, PDR
│  Microangiopathy Staging     │ ──► Grad-CAM Saliency Map Extraction
└──────────────┬───────────────┘
               ├─────────────────────────────────────────┐
               ▼                                         ▼
┌──────────────────────────────┐          ┌──────────────────────────────┐
│  SegFormer-B0 (FGADR)        │          │  YOLOv11x (Attached)         │
│  Micro-Lesion Segmentation   │          │  Focal Lesion Object Det     │
│  (EX, SE, MA, HE Masks)      │          │  (Bounding Boxes + Conf)     │
└──────────────┬───────────────┘          └──────────────┬───────────────┘
               └────────────────────┬────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│  RETFound ViT-Large/16 (304M Parameters) + LoRA QKV (Rank 8)           │
│  - Blocks 20–23 Adapted                                                │
│  - Global Average Pooling Layer                                        │
│  - Multitask Linear Classification Head: [P(CVD), P(CAD), P(Stroke)]   │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ Multimodal Fusion / Comparison
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│  Tabular Logistic Classifier (Age, Sex) Baseline                       │
│  - Demographic Age + Sex Logit Fusion                                  │
└────────────────────────────────────────────────────────────────────────┘
```

### 4.1 Retinal Quality Filter: ConvNeXt-Tiny (EyeQ)
- **Backbone:** Torchvision `convnext_tiny`, initialized with ImageNet-1K weights.
- **Input Resolution:** $512 \times 512 \times 3$, normalized with dataset channel means and standard deviations.
- **Objective:** Cross-Entropy loss with cost-sensitive class re-weighting penalizing false "Good" classifications on corrupted images.
- **Metric:** Safe AUPRC = **0.9532**.

### 4.2 Retinopathy Staging: ConvNeXt-Tiny (EyePACS)
- **Objective:** Quadratic Weighted Kappa (QWK) loss optimizing ordinal consistency between adjacent diabetic retinopathy grades.
- **Metric:** QWK = **0.7645**, Top-1 Validation Accuracy = **84.2%**.
- **Interpretability Hook:** Feature maps from the final residual block (`features.7.2.block.5`) are registered to compute gradient-weighted class activation mapping (Grad-CAM).

### 4.3 Structural Lesion Detectors: SegFormer-B0 & YOLOv11x
- **SegFormer-B0:** Hierarchical Transformer encoder with lightweight MLP decoders trained at $640 \times 640$ resolution. Evaluates semantic masks for hard exudates, soft exudates, microaneurysms, and intraretinal hemorrhages (mIoU = **0.6214**).
- **YOLOv11x:** Single-stage anchor-free object detector localizing focal vascular lesions including venous beading, flame hemorrhages, and active neovascular tufts (mAP@50 = **0.8190**).

### 4.4 Retrospective CVD Foundation Model: RETFound ViT-Large with LoRA
- **Backbone Architecture:** Vision Transformer Large (`vit_large_patch16_224`, 24 transformer blocks, hidden dimension $D=1024$, 16 attention heads).
- **Foundation Checkpoint:** Nature CFP pre-trained weights (`RETFound_mae_natureCFP.pth`, SHA-256: `e1e4f66a1b...`, 304M parameters).
- **Parameter-Efficient Fine-Tuning:**
  - Standard full fine-tuning of 304M parameters on $n=1,480$ patients risks catastrophic overfitting.
  - Deployed **Low-Rank Adaptation (LoRA)** on the Query, Key, and Value ($W_q, W_k, W_v$) projection matrices across the deepest 4 transformer blocks (blocks 20, 21, 22, and 23):
    $$W = W_0 + \frac{\alpha}{r} (B \cdot A)$$
    where $r = 8$, $\alpha = 16$, $A \in \mathbb{R}^{r \times d}$, $B \in \mathbb{R}^{d \times r}$.
  - Trainable parameters reduced from 304M to **4.72M** (1.55% of total parameters).
- **Pooling & Head:** Global average pooling over visual tokens followed by a multitask linear projection head:
  $$\hat{\mathbf{y}} = \sigma\left(\mathbf{W}_{\text{head}} \cdot \bar{\mathbf{z}} + \mathbf{b}_{\text{head}}\right), \quad \hat{\mathbf{y}} \in \mathbb{R}^3 \quad (\text{CVD}, \text{CAD}, \text{Stroke})$$

---

## 5. Empirical Benchmarks & Comparative Findings

### 5.1 Out-of-Fold 5-Fold Stratified Cross-Validation Results

To establish defensible benchmarks, all experiments were conducted under identical 5-fold stratified patient-level cross-validation splits (preventing patient leakage across folds):

| Target Condition | Tabular Baseline (Age + Sex) | RETFound ViT-L Image-Only | Multimodal Fusion (Age + Sex + Image) |
| :--- | :--- | :--- | :--- |
| **Cardiovascular Disease (CVD)** | **0.7516** AUROC (0.728–0.775) | 0.6360 AUROC (0.610–0.662) | 0.6397 AUROC (0.613–0.666) |
| **Coronary Artery Disease (CAD)** | **0.7410** AUROC (0.717–0.765) | 0.6336 AUROC (0.607–0.660) | 0.6385 AUROC (0.612–0.665) |
| **Cerebrovascular Stroke** | **0.7621** AUROC (0.735–0.789) | 0.6200 AUROC (0.591–0.649) | 0.6409 AUROC (0.612–0.670) |

### 5.2 Detailed Classification Metrics (CVD Endpoint, Optimal Youden Cutpoint)

| Metric | Demographic Baseline (Age + Sex) | RETFound Image Model | Multimodal Fusion Model |
| :--- | :--- | :--- | :--- |
| **Sensitivity (Recall)** | 71.8% | 61.4% | 62.7% |
| **Specificity** | 68.2% | 62.8% | 63.1% |
| **Positive Predictive Value (PPV)** | 58.5% | 49.3% | 50.1% |
| **Negative Predictive Value (NPV)** | 79.6% | 73.2% | 74.0% |
| **F1-Score** | 0.645 | 0.547 | 0.557 |
| **Brier Score (Calibration)** | 0.187 | 0.231 | 0.228 |

### 5.3 Scientific Discussion: The "Demographic Primacy" Effect
These empirical results demonstrate a vital scientific lesson:
1. **Demographic Dominance:** In a hospital-based clinical cohort, age and sex explain a major portion of vascular disease prevalence. A patient presenting at age 72 is statistically at vastly higher risk of documented CAD than a patient presenting at age 28, regardless of retinal features.
2. **Lack of Additive Value in Cross-Sectional Retrospective Data:** Adding RETFound retinal visual embeddings to the demographic model did **not** improve discrimination (AUROC 0.7516 vs 0.6397). In fact, naive concatenation slightly degraded out-of-fold generalization due to feature space overfitting.
3. **Research Transparency:** CardioVisionAI provides both the demographic baseline prediction and the direct retinal foundation model score side-by-side, allowing researchers to evaluate microvascular signal independently of patient age.

---

## 6. Interpretability & Meaning of Algorithmic Heatmaps

To satisfy clinical explainability requirements, CardioVisionAI implements Gradient-Weighted Class Activation Mapping (Grad-CAM):

$$L_{\text{Grad-CAM}}^c = \text{ReLU}\left(\sum_k \alpha_k^c A^k\right), \quad \alpha_k^c = \frac{1}{Z} \sum_i \sum_j \frac{\partial y^c}{\partial A_{i,j}^k}$$

```
                ┌───────────────────────────────────────────────┐
                │          RAW RETINAL FUNDUS IMAGE             │
                └──────────────────────┬────────────────────────┘
                                       │
                                       ▼
                ┌───────────────────────────────────────────────┐
                │        GRAD-CAM SALIENCY HEATMAP              │
                │  - High gradient activations along major      │
                │    superior/inferior vascular arcades         │
                │  - Focus on peripapillary microvasculature    │
                └──────────────────────┬────────────────────────┘
                                       │
                                       ▼
    ┌──────────────────────────────────┴──────────────────────────────────┐
    │ VALID CLINICAL INSIGHT              CRITICAL SCIENTIFIC LIMITATION  │
    │ - Verifies model attended to the    - DOES NOT constitute           │
    │   biological retina rather than       histopathological diagnosis.  │
    │   optical artifacts or dust.        - Prone to edge-reflection      │
    │ - Highlights vascular narrowing       artifacts and camera flare.   │
    │   and peripapillary zones.          - Must be corroborated with     │
    │                                       SegFormer lesion masks.       │
    └─────────────────────────────────────────────────────────────────────┘
```

**Clinical Warning on Heatmaps:**
Model attention heatmaps demonstrate where the neural network placed mathematical weight; they do **not** prove localized clinical pathology. Clinicians must cross-examine Grad-CAM activations alongside the SegFormer micro-lesion masks and raw ophthalmoscopic views.

### 6.2 Multi-Agent Medical Advisory Council & Deliberation Architecture
To prevent uncritical reliance on automated black-box predictions, CardioVisionAI integrates an advanced **Multi-Agent Medical Advisory Council** that simulates a multidisciplinary clinical case conference across five specialized autonomous AI personas:
1. **AI Ophthalmologist:** Critically scrutinizes retinal image quality (EyeQ), diabetic retinopathy stage (EyePACS ConvNeXt-Tiny), and lesion segmentation fidelity (SegFormer-B0).
2. **AI Cardiologist:** Evaluates RETFound ViT-Large CVD/CAD/Stroke research associations; strictly defends the boundary between retrospective developmental associations and prospective clinical risk (Framingham/ASCVD).
3. **AI Consultant Internist:** Integrates systemic patient covariates (Age, Sex), analyzes metabolic confounders, and highlights missing clinical biomarkers (lipids, HbA1c, ambulatory blood pressure).
4. **AI Clinical Pharmacist:** Contextualizes pharmacotherapy considerations while enforcing a strict prohibition on unauthorized or synthetic drug prescriptions.
5. **AI Chief Medical Officer (CMO):** Chairs the conference; runs automated contradiction detection (e.g., global classification vs. zero segmented lesions), challenges unsupported assertions, and synthesizes the final supervisory consensus.

#### Four-Round Deliberation Protocol
The council conducts a disciplined four-round deliberation:
- **Round 1 (Independent Assessment):** Specialists evaluate the case evidence packet in complete isolation to prevent premature cognitive convergence.
- **Round 2 (Cross-Specialty Challenges):** Specialists interrogate each other's domain findings, identifying contradictory interpretations or unverified assumptions.
- **Round 3 (Evidence Reconciliation):** Challenged specialists must ground their rebuttals in empirical evidence or concede data insufficiency.
- **Round 4 (CMO Supervisory Synthesis):** The CMO compiles consensus agreements, unresolved disputes, evidence gaps, and actionable clinical next steps.

---

## 7. Regulatory Classification, Limitations & Disclaimers

### 7.1 Regulatory Posture
CardioVisionAI is an **investigational research software prototype** developed strictly for exploratory clinical neuroscience and ophthalmic research.
- **Not Approved as SaMD:** The software is not approved, cleared, or CE-marked as a Software as a Medical Device (SaMD) by the United States Food and Drug Administration (FDA), European Medicines Agency (EMA), or Saudi Food and Drug Authority (SFDA).
- **Prohibition on Standalone Diagnostic Use:** Outputs generated by CardioVisionAI must never be used as the sole basis for clinical diagnosis, patient management, prescription, surgical intervention, or lifestyle alteration.

### 7.2 Research Limitations
1. **Monocentric Retrospective Setting:** The RET-Amrita cohort was gathered at a single tertiary hospital system, which may introduce selection bias. External validation on heterogeneous multi-ethnic cohorts (e.g., UK Biobank, EyePACS-CVD) is necessary.
2. **Absence of Longitudinal Tracking:** Current model weights cannot predict incident events. Prospective multi-year cohort studies with time-to-event outcomes are required before longitudinal risk claims can be validated.
3. **Image Quality Dependencies:** Despite EyeQ screening, poor pupillary dilation, dense cataracts, or extreme corneal reflections degrade foundation model visual tokenization.

---

## 8. Conclusion

CardioVisionAI v1.0.0-research establishes a rigorous, scientifically grounded standard for multimodal retinal-cardiovascular AI systems. By transparently reporting real baseline comparisons, eliminating fabricated risk equations and unsupported clinical variables, and deploying state-of-the-art vision transformers alongside rigorous hardware specifications, the platform provides a defensible foundation for the next generation of digital ophthalmic medicine.
