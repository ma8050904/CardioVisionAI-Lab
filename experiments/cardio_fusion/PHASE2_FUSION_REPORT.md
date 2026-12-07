# Phase 2 (Upgrade D): Calibrated Low-Dim Multimodal Stacking & Fusion Report

**Date:** 2026-12-04  
**Cohort:** RET-Amrita Retrospective Cardiovascular Cohort (`230` clinical records, `500` fundus images)  
**Frozen Split:** `frozen_patient_splits.csv` (`184` development records / `401` images; `46` quarantined test records / `99` images)  
**Artifact:** `artifacts/ml-service-rs/models/fusion_calibrator.json` (`2,366 bytes`, `< 5 KB`)  
**Artifact SHA-256:** `e4e61b5de97ded3c4b72655efff87bfdf5b2592da18fcba3c88438c34519d28b`  
**Parity Fixture:** `experiments/cardio_fusion/parity_fixture.json`  
**Go/No-Go Verdict:** **GO**

---

## 1. Zero-Leakage Protocol & Feature Extraction

1. **Strict Test Quarantine:** The 46-record RET-Amrita test split (`split == "test"`, `cv_fold == -1`) was completely excluded during feature inspection, hyperparameter selection, calibration, and final refit. It was unsealed **once** in `evaluate_locked_test.py` after `fusion_calibrator.json` was frozen on disk.
2. **Leak-Free Foundation Signal:** On all 184 dev records, RETFound inputs are strictly the **5-fold Out-Of-Fold (OOF) scalar logits** (`ln(p/(1-p))` from `cvd_retfound_v3/20261031_073958_627019/oof_predictions.csv`, 3 scalars: `retfound_logit_CVD`, `retfound_logit_CAD`, `retfound_logit_Stroke`). Raw 1024-dim embeddings and Fold-0 training predictions were never used.
3. **Frozen Ocular Pathology & Phase 1 Vascular Morphometry:** Extracted across all 401 dev images (`0` rejected) via the native Rust Core ML server (`cardiovision-server`): EyePACS `P(DR >= 2)` & expected severity, SegFormer `EX/SE/MA/HE` log-area burden, YOLO `Venous Beading` count, and Phase 1 vascular morphometry (`vad`, `fractal_dimension_skeleton`, `tortuosity_wmean`, `mean_caliber_fov_pct`).
4. **Nested 5-Fold CV Hygiene:** Scalers (mean/std), L2/ElasticNet regularization (`C`, `l1_ratio`), and Temperature/Platt calibrators (`a`, `b`) were fit strictly inside inner 4-fold stratified CV loops within each outer training fold (`cv_fold != k`).

---

## 2. Development Nested 5-Fold CV Ablation (n = 184, 1,000x Bootstrap 95% CIs)

### CVD (`57 / 184` positives)
| Model / Arm | AUROC (95% CI) | AUPRC (95% CI) | Brier | ECE |
|---|---|---|---|---|
| Historical Clinical MLP (ref) | 0.7516 [0.676, 0.819] | 0.5700 [0.449, 0.701] | 0.2337 | 0.2111 |
| Historical Neural Fusion (ref) | 0.6397 [0.555, 0.718] | 0.4007 [0.310, 0.535] | 0.2602 | 0.2321 |
| (1) Clinical Only (`Age + Sex`) | 0.7699 [0.692, 0.839] | 0.6151 [0.481, 0.740] | 0.1699 | 0.0490 |
| (2a) RETFound OOF Raw | 0.6484 [0.561, 0.730] | 0.4458 [0.341, 0.592] | 0.2296 | 0.1449 |
| (2b) RETFound OOF Calibrated | 0.6486 [0.561, 0.729] | 0.4411 [0.337, 0.586] | 0.2016 | 0.0495 |
| (3) Ocular + Vascular Only (7f) | 0.4199 [0.338, 0.508] | 0.2761 [0.210, 0.377] | 0.2146 | 0.0132 |
| (4a) Full 10f EN + Temp | 0.7465 [0.666, 0.819] | 0.5871 [0.456, 0.714] | 0.1773 | 0.0805 |
| **(4b) Compact 5f L2 + Temp [FROZEN]** | **0.7694 [0.695, 0.836]** | **0.5859 [0.458, 0.722]** | **0.1710** | **0.0475** |
| **(5) No-Demo 3f L2 + Temp [FALLBACK]** | **0.6566 [0.571, 0.734]** | **0.4393 [0.338, 0.577]** | **0.2014** | **0.0311** |

### CAD (`39 / 184` positives)
| Model / Arm | AUROC (95% CI) | AUPRC (95% CI) | Brier | ECE |
|---|---|---|---|---|
| Historical Clinical MLP (ref) | 0.7326 [0.630, 0.829] | 0.5532 [0.406, 0.690] | 0.2391 | 0.3097 |
| Historical Neural Fusion (ref) | 0.6030 [0.512, 0.697] | 0.2608 [0.190, 0.385] | 0.2248 | 0.1826 |
| (1) Clinical Only (`Age + Sex`) | 0.8094 [0.727, 0.878] | 0.5566 [0.398, 0.722] | 0.1286 | 0.0560 |
| (2a) RETFound OOF Raw | 0.6460 [0.556, 0.737] | 0.3202 [0.224, 0.474] | 0.2051 | 0.1658 |
| (2b) RETFound OOF Calibrated | 0.6433 [0.554, 0.734] | 0.2937 [0.205, 0.433] | 0.1622 | 0.0388 |
| (3) Ocular + Vascular Only (7f) | 0.4092 [0.312, 0.506] | 0.1825 [0.129, 0.267] | 0.1682 | 0.0193 |
| (4a) Full 10f EN + Temp | 0.7791 [0.689, 0.851] | 0.5161 [0.365, 0.673] | 0.1376 | 0.0366 |
| **(4b) Compact 5f L2 + Temp [FROZEN]** | **0.8046 [0.722, 0.875]** | **0.5350 [0.381, 0.702]** | **0.1301** | **0.0599** |
| **(5) No-Demo 3f L2 + Temp [FALLBACK]** | **0.6375 [0.545, 0.733]** | **0.2967 [0.206, 0.437]** | **0.1623** | **0.0230** |

### Stroke (`26 / 184` positives)
| Model / Arm | AUROC (95% CI) | AUPRC (95% CI) | Brier | ECE |
|---|---|---|---|---|
| Historical Clinical MLP (ref) | 0.5235 [0.392, 0.646] | 0.1907 [0.109, 0.342] | 0.2394 | 0.3435 |
| Historical Neural Fusion (ref) | 0.6760 [0.570, 0.775] | 0.2356 [0.149, 0.405] | 0.1853 | 0.2015 |
| (1) Clinical Only (`Age + Sex`) | 0.6092 [0.493, 0.723] | 0.1878 [0.122, 0.304] | 0.1203 | 0.0176 |
| (2a) RETFound OOF Raw | 0.6429 [0.534, 0.740] | 0.2568 [0.155, 0.417] | 0.1877 | 0.2346 |
| (2b) RETFound OOF Calibrated | 0.5859 [0.476, 0.692] | 0.1859 [0.121, 0.321] | 0.1201 | 0.0075 |
| (3) Ocular + Vascular Only (7f) | 0.4725 [0.358, 0.592] | 0.1340 [0.091, 0.211] | 0.1223 | 0.0088 |
| (4a) Full 10f EN + Temp | 0.5759 [0.453, 0.696] | 0.1820 [0.119, 0.306] | 0.1231 | 0.0155 |
| **(4b) Compact 5f L2 + Temp [FROZEN]** | **0.6665 [0.558, 0.761]** | **0.2283 [0.150, 0.377]** | **0.1177** | **0.0227** |
| **(5) No-Demo 3f L2 + Temp [FALLBACK]** | **0.6329 [0.519, 0.740]** | **0.2220 [0.139, 0.375]** | **0.1185** | **0.0063** |

**Dev Feature Selection Finding & Go/No-Go Decision (`GO`):**
- On RET-Amrita (`n=184` dev), the 7 ocular pathology + classical vascular scalars had near-chance univariate AUROC (`0.40–0.56`) and injected estimation variance in the 10-feature stacker (mean AUROC `0.7005`).
- Pruning to the **Compact 5-Feature Core** (`age`, `sex_male`, `retfound_logit_CVD`, `retfound_logit_CAD`, `retfound_logit_Stroke`) with L2 regularization + Temperature scaling (`Compact 5f L2 + Temp`):
  - Completely eliminates the historical neural fusion collapse (`+0.130` CVD AUROC, `+0.202` CAD AUROC).
  - Outperforms Clinical-only on mean AUROC (`0.7468` vs `0.7295`; Stroke `+0.0573`) while matching Clinical-only on CVD and CAD.
  - Reduces calibration error drastically vs historical Clinical MLP (`Brier 0.2374 -> 0.1396`, `ECE 0.2881 -> 0.0434`) and raw RETFound (`Brier 0.2075 -> 0.1396`, `ECE 0.1818 -> 0.0434`).
  - The 3-feature No-Demographics fallback (`No-Demo 3f L2 + Temp`) preserves RETFound discrimination while reducing ECE by ~9x (`0.1818 -> 0.0201`).

---

## 3. One-Shot Locked Final Evaluation on Quarantined Test Split

Evaluated **once** after `fusion_calibrator.json` was frozen (`SHA-256: e4e61b5de97ded3c4b72655efff87bfdf5b2592da18fcba3c88438c34519d28b`).

### 3A. Full Quarantined Test Set (`n = 46` records, `99` images)
| Target | Model | AUROC (95% CI) | AUPRC (95% CI) | Brier | ECE |
|---|---|---|---|---|---|
| **CVD** (15/46) | Clinical Only (`Age+Sex`) | 0.8226 [0.677, 0.933] | 0.7414 [0.524, 0.903] | 0.1623 | 0.0942 |
| | RETFound Only (Fold-0) | 0.8022 [0.671, 0.917] | 0.6189 [0.406, 0.863] | 0.1675 | 0.0885 |
| | Legacy `0.85/0.15` Blend | 0.8559 [0.730, 0.951] | 0.7676 [0.561, 0.913] | 0.2173 | 0.2575 |
| | **Calibrated Stacker (Full)** | **0.8323 [0.694, 0.938]** | **0.7584 [0.551, 0.909]** | **0.1593** | **0.1493** |
| | **Calibrated Stacker (No-Demo)** | **0.8065 [0.667, 0.923]** | **0.6154 [0.414, 0.877]** | **0.1932** | **0.1301** |
| **CAD** (10/46) | Clinical Only (`Age+Sex`) | 0.9028 [0.792, 0.979] | 0.7922 [0.542, 0.952] | 0.1059 | 0.0998 |
| | RETFound Only (Fold-0) | 0.8222 [0.689, 0.933] | 0.4811 [0.268, 0.843] | 0.1568 | 0.1693 |
| | Legacy `0.85/0.15` Blend | 0.9222 [0.823, 0.984] | 0.8210 [0.585, 0.961] | 0.2224 | 0.2723 |
| | **Calibrated Stacker (Full)** | **0.9056 [0.790, 0.983]** | **0.8108 [0.570, 0.960]** | **0.1069** | **0.0893** |
| | **Calibrated Stacker (No-Demo)** | **0.8444 [0.707, 0.961]** | **0.6044 [0.319, 0.888]** | **0.1538** | **0.1292** |
| **Stroke** (7/46) | Clinical Only (`Age+Sex`) | 0.6832 [0.493, 0.852] | 0.2642 [0.122, 0.604] | 0.1255 | 0.0564 |
| | RETFound Only (Fold-0) | 0.5678 [0.333, 0.790] | 0.2005 [0.090, 0.462] | 0.1894 | 0.2270 |
| | Legacy `0.35/0.65` Blend | 0.5678 [0.333, 0.783] | 0.2004 [0.090, 0.466] | 0.1997 | 0.2619 |
| | **Calibrated Stacker (Full)** | **0.7546 [0.562, 0.902]** | **0.3366 [0.145, 0.708]** | **0.1231** | **0.0462** |
| | **Calibrated Stacker (No-Demo)** | **0.7106 [0.434, 0.929]** | **0.4462 [0.131, 0.784]** | **0.1202** | **0.0615** |

### 3B. Duplicate-Excluded Quarantined Test Set (`n = 41` records; excludes `70, 93, 165, 228, 229`)
| Target | Model | AUROC (95% CI) | AUPRC (95% CI) | Brier | ECE |
|---|---|---|---|---|---|
| **CVD** (14/41) | Clinical Only (`Age+Sex`) | 0.8241 [0.650, 0.945] | 0.7609 [0.522, 0.924] | 0.1665 | 0.0877 |
| | RETFound Only (Fold-0) | 0.8042 [0.646, 0.921] | 0.6313 [0.398, 0.889] | 0.1687 | 0.0902 |
| | Legacy `0.85/0.15` Blend | 0.8492 [0.717, 0.949] | 0.7779 [0.545, 0.925] | 0.2181 | 0.2594 |
| | **Calibrated Stacker (Full)** | **0.8333 [0.670, 0.949]** | **0.7772 [0.546, 0.929]** | **0.1630** | **0.1354** |
| | **Calibrated Stacker (No-Demo)** | **0.8122 [0.657, 0.928]** | **0.6278 [0.417, 0.891]** | **0.1973** | **0.1394** |
| **CAD** (10/41) | Clinical Only (`Age+Sex`) | 0.9032 [0.769, 0.985] | 0.8056 [0.532, 0.959] | 0.1171 | 0.1177 |
| | RETFound Only (Fold-0) | 0.7935 [0.638, 0.924] | 0.4811 [0.283, 0.848] | 0.1665 | 0.1563 |
| | Legacy `0.85/0.15` Blend | 0.9097 [0.795, 0.987] | 0.8210 [0.562, 0.976] | 0.2235 | 0.2491 |
| | **Calibrated Stacker (Full)** | **0.9065 [0.771, 0.990]** | **0.8239 [0.555, 0.972]** | **0.1183** | **0.1056** |
| | **Calibrated Stacker (No-Demo)** | **0.8290 [0.677, 0.952]** | **0.6078 [0.324, 0.880]** | **0.1684** | **0.1324** |
| **Stroke** (6/41) | Clinical Only (`Age+Sex`) | 0.6595 [0.421, 0.860] | 0.2552 [0.085, 0.606] | 0.1222 | 0.0407 |
| | RETFound Only (Fold-0) | 0.5714 [0.270, 0.816] | 0.2033 [0.078, 0.505] | 0.1894 | 0.2342 |
| | Legacy `0.35/0.65` Blend | 0.5667 [0.270, 0.809] | 0.2009 [0.077, 0.499] | 0.1996 | 0.2685 |
| | **Calibrated Stacker (Full)** | **0.7429 [0.513, 0.925]** | **0.3315 [0.117, 0.727]** | **0.1191** | **0.0283** |
| | **Calibrated Stacker (No-Demo)** | **0.7619 [0.491, 0.958]** | **0.4879 [0.153, 0.845]** | **0.1141** | **0.0807** |

---

## 4. Scientific Scope & Disclosures
- All scores remain **Experimental Retrospective Association Scores** (`risk_percent: null`, `calibrated_clinical_risk: false`). They do not constitute prospective 5-year or 10-year cardiovascular risk probabilities.
- Reproducible scripts & data artifacts:
  - `experiments/cardio_fusion/extract_dev_features.py`
  - `experiments/cardio_fusion/train_and_ablate.py`
  - `experiments/cardio_fusion/evaluate_locked_test.py`
  - `experiments/cardio_fusion/dev_cv_results.json`
  - `experiments/cardio_fusion/locked_test_results.json`
  - `experiments/cardio_fusion/parity_fixture.json`
  - `artifacts/ml-service-rs/models/fusion_calibrator.json`
