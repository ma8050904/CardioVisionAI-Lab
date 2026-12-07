# Patient-Input Requirements Reconciliation

**Date:** 2026-10-10  
**Status:** OPEN_REQUIREMENT_DEVIATION (Formal Scope Boundary)  
**Document Reference:** CardioVisionAI Clinical Input Contract  

---

## 1. Specification vs. Implementation Analysis

| Input Parameter | Original Product Spec | Research Implementation (v1.0.0) | Scientific Rationale & Dataset Limitations | Authorization Status |
| :--- | :--- | :--- | :--- | :--- |
| **Age** | Required (Integer) | Required (Zod-validated: 1–120, normalized to `[0,1]`) | Fully supported by RET-Amrita retrospective dataset (`Age` column available for all 184 patients). | **APPROVED** (100% compliant) |
| **Sex** | Required (M / F) | Required (Zod-validated: 'M' or 'F', one-hot encoded `[is_male, is_female]`) | Fully supported by RET-Amrita retrospective dataset (`Sex` column available for all 184 patients). | **APPROVED** (100% compliant) |
| **Smoking** | Required (Binary / Categorical) | **EXCLUDED** from inference pipeline; not prompted in UI | **Dataset Limitation:** The underlying RET-Amrita cohort (184 hospital patients) did not record smoking history. Zero synthetic or imputed values are passed to prevent clinical hallucination. | **OPEN_REQUIREMENT_DEVIATION** (Engineering scope boundary; pending longitudinal dataset with tobacco history) |

## 2. Inviolable Governance Principles
1. **Zero Synthetic Imputation:** Under no circumstances will synthetic, default, or randomized smoking values be generated or passed to the inference engine.
2. **UI & API Alignment:** The frontend intake form does not request smoking status, and the API gateway (`api-server/server.ts` and `artifacts/ml-service/inference_engine.py`) explicitly rejects smoking fields to maintain scientific honesty.
3. **Research-Only Labeling:** Outputs reflect retrospective observational correlations from RET-Amrita (Age, Sex, Fundus Image), and are explicitly labeled as **Research Decision-Support Estimates**, NOT prospective 5- or 10-year clinical risk.
