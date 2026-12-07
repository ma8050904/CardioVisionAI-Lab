# Evaluation Protocol: 184-Patient Retrospective Research Cohort

**Date:** 2026-10-10  
**Cohort Name:** RET-Amrita Multi-Disease Fundus Dataset  
**Target Architecture:** RETFound ViT-Large LoRA + Multitask Clinical Head  
**Evaluation Status:** `SCIENTIFIC_VALIDATION_STATUS: EXPLORATORY_ONLY`  

---

## 1. Cohort Profile and Privacy Preservation
- **Total Patient Records:** 184 developmental records.
- **De-identification:** All primary patient identifiers are stripped; records are referenced via anonymized hashes (`sha256(subject_id)[:12]`) and sequential indexes (`record_001` through `record_184`).
- **Duplicate & Pairing Disclosures:** Perceptual hash screenings were conducted during exploratory phases, but formal bilateral eye-pairing auditing and near-duplicate image deduplication across patients remain **open research limitations**. Claims of guaranteed zero duplicates are retracted as unverified.

## 2. 5-Fold Stratified Cross-Validation Design
- **Splits:** 5-fold patient-level stratification based on recorded disease status.
- **Class Distributions:**
  - **CVD:** 57 positive (30.98%), 127 negative (69.02%)
  - **CAD:** 39 positive (21.20%), 145 negative (78.80%)
  - **Stroke:** 26 positive (14.13%), 158 negative (85.87%)
- **Evaluation Caveats:** Training records document developer inspection and viewing of held-out evaluation instances during hyperparameter tuning. Consequently, cross-validation metrics represent developmental exploratory performance, NOT prospective, unbiased clinical validation.

## 3. Checkpoint Lineage: Inner Selection vs. Outer Evaluation
- **Inner-Fold Selection Checkpoint (`best_adapter.pt`)**:
  - Path: `runs/cvd_retfound_v3/20261009_204641_948678/fold_0/best_adapter.pt` (SHA256: `bea79970f1c0c03fdc5367f39cce96a7345bc5154d33aee849a16d8b6b7875d5`)
  - Role: Selected strictly during the inner-loop epoch search for minimal validation loss on fold-0 inner splits.
- **Outer-Fold Evaluation & Runtime Checkpoint (`final_adapter.pt`)**:
  - Path: `runs/cvd_retfound_v3/20261009_204641_948678/fold_0/final_adapter.pt` (SHA256: `d1d3e99abd1a6f5174ca96f33c64a3bf6fce099cfdb659ce847fe0b6a0d61dda`)
  - Role: Refitted model checkpoint used to generate the outer-fold OOF predictions (`oof_predictions.csv`) and deployed in the live inference engine (`inference_engine.py`).
- **Multitask Clinical Head (`clinical_head.pt`)**:
  - Path: `runs/cvd_fusion_v1/20261010_003448_383776/fold_0/clinical_head.pt` (SHA256: `2876afd3021312ccfe22282e401e6cd532c15b3435c3bf2a5602d53459693690`)
  - Role: Multitask MLP trained strictly on Age and Sex.
- **Selection Rationale & Retraction:** Fold 0 was selected as a representative developmental baseline configuration for engineering integration. Earlier claims attributing Fold-0 selection to an empirical median validation loss across outer folds are retracted as unsupported.
- **Exploratory Performance Interpretation:**
  - 5-Fold OOF AUROC (CVD: 0.6397, CAD: 0.6030, Stroke: 0.6760) represents retrospective developmental classification on this single-center cohort.
  - Adding retinal image features degrades CVD (-0.1119) and CAD (-0.1296) performance compared to the clinical head MLP alone.
  - All outputs are strictly exploratory research decision support and do NOT constitute validated longitudinal risk or diagnostic decisions.
