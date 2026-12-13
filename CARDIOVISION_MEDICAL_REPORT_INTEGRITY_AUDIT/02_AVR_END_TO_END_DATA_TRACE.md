# 02 — Complete End-to-End AVR Data Trace

**Reference Case:** `C01` (`report_id = mxi05fiu8e0os6`, `created_at = 2026-12-10T20:21:24.150Z`, `test_imgs/001.jpg`, `512×512`, Age `66`, Male)  
**Supporting Raw Evidence:**
- [`raw_evidence/phase4_13_real_image_runs.json`](raw_evidence/phase4_13_real_image_runs.json)
- [`raw_evidence/phase2_prompt_budget_trace.json`](raw_evidence/phase2_prompt_budget_trace.json)
- [`raw_evidence/phase2_medgemma_ablation.json`](raw_evidence/phase2_medgemma_ablation.json)
- [`raw_evidence/phase5_council_and_cond23_raw.json`](raw_evidence/phase5_council_and_cond23_raw.json)
- [`raw_evidence/live_ui_avr_vs_report_mxi05fiu8e0os6.jpg`](raw_evidence/live_ui_avr_vs_report_mxi05fiu8e0os6.jpg)

---

## 1. Stage-by-Stage Trace (Stages 1–16)

| Stage | Pipeline Step | Source Location | Session / Report ID | AVR Value | Availability Status | Observed Transformation / Integrity Verdict |
|---:|---|---|---|---|---|---|
| **1** | Core ML Artery & Vein Segmentation (`768×768`) | `artifacts/ml-service-rs/src/cv/avr.rs:1391-1408` | In-memory inference (`C01`) | Binary `artery` & `vein` masks (`logits >= 0.0`) | Computed | **INTACT** — Produces `768×768` A/V vessel masks inside detected retinal FOV. |
| **2** | VascX Optic-Disc Localization (`512×512`) | `artifacts/ml-service-rs/src/cv/avr.rs:1394, 1410-1423` | In-memory inference (`C01`) | `native_disc` mapped to `model_disc` on `768×768` grid | `status: "detected"` | **INTACT** — Validated inside measurement grid (`radius >= 5.0`). |
| **3** | Zone B Anatomical Validation (`2r–3r` ring) | `artifacts/ml-service-rs/src/cv/avr.rs:1136-1179` | In-memory inference (`C01`) | `zone_b_fov_fraction = 1.0` (`100.0% >= 90.0%`) | Passed (`MIN_FOV_COVERAGE = 0.90`) | **INTACT** — Full Zone B coverage verified; abstains cleanly on clipped views (verified in `C12`: `65.7%` → `insufficient_zone_b_coverage`). |
| **4** | Knudtson CRAE & CRVE Calculation | `artifacts/ml-service-rs/src/cv/avr.rs:1184-1230` | In-memory inference (`C01`) | `crae_px = 11.1724`, `crve_px = 17.4892`, **`avr = 0.6388187569196158`** (`7` arteries, `9` veins; top `6` paired via `0.88`/`0.95` Knudtson coefficients) | `status: "measured"` | **INTACT** — Correctly requires `>= 6` qualifying arteries and `>= 6` qualifying veins (abstains cleanly as `insufficient_vessels` in `C03, C04, C07, C11`). |
| **5** | Native Rust Inference Response (`POST /inference`) | `artifacts/ml-service-rs/src/engine.rs:440-650`, `server.rs:144-185` | HTTP response to gateway | `vascular_biomarkers.avr.avr = 0.6388187569196158` | `vascular_biomarkers.avr.status = "measured"` | **INTACT** — Full `AvrMeasurement` struct serialized, including `arteries[]` (6 objects), `veins[]` (6 objects), `disc`, `native_disc`, and `optic_disc_detection`. |
| **6** | API Gateway Transformation (`/api/cardio/analyze`) | `artifacts/api-server/src/routes/cardio.ts:260-286` | `reportId = "mxi05fiu8e0os6"` | `0.6388187569196158` | `"measured"` | **INTACT** — Streamed immediately to frontend in the `"local"` NDJSON chunk (`vascular_biomarkers` forwarded unaltered). |
| **7** | Frontend Analysis State & UI Display | `artifacts/cardio-vision/src/hooks/use-analyze-stream.ts:208-210`, `retinal-visualization-suite.tsx` | `result.report_id = "mxi05fiu8e0os6"` | Displayed as **`0.639`** (`KNUDTSON ZONE B AVR: Measured 0.639`) | `Measured` | **INTACT** — Verified visually in [`live_ui_avr_vs_report_mxi05fiu8e0os6.jpg`](raw_evidence/live_ui_avr_vs_report_mxi05fiu8e0os6.jpg). |
| **8** | Medical Report Request (`streamLocalMedGemmaInsights`) | `artifacts/api-server/src/routes/cardio.ts:178-184` | `mxi05fiu8e0os6` | `0.6388187569196158` | `avr_status: "measured"` | **BLOAT INTRODUCED** — `buildStrippedSidecarPayload()` (`cardio.ts:154-159`) spreads the entire `...inferenceResult.vascular_biomarkers` object verbatim (`1,007` tokens; `887` tokens for `avr` alone, including `471` tokens for `arteries[]` + `veins[]` pixel coordinates). |
| **9** | Evidence Extraction & Sanitization (`build_messages`) | `isef-medgemma-staging/sidecar/prompts.py:30-59` | `mxi05fiu8e0os6` | **DROPPED (`None`)** | **DROPPED (absent from prompt)** | **CRITICAL FAILURE (`DEF-001`)** — `include_context=True` produces **`2,205` prompt tokens**, exceeding `MAX_REPORT_SEQUENCE_TOKENS - MAX_REPORT_COMPLETION_TOKENS = 2048 - 640 = 1,408` tokens (`medgemma_sidecar.py:41-42, 214-232`). `fit_report_prompt()` silently falls back to `include_context=False` (`prompts.py:41-49`), which keeps ONLY `invariants`, `retinal_dr`, `quality`, and `cvd_experimental`. Both `vascular_biomarkers` (AVR + morphometry) and `lesions` (SegFormer + YOLO) are **silently erased on 13/13 (100%) real images**. |
| **10** | Exact MedGemma Input Payload (Tokenized Prompt) | `isef-medgemma-staging/sidecar/medgemma_sidecar.py:214-232` | `mxi05fiu8e0os6` | **ABSENT** (`1,046` tokens sent) | **ABSENT** | **CRITICAL FAILURE** — Tokenized input contains zero bytes of AVR, zero morphometry, and zero lesion data. |
| **11** | Prompt Construction (`SYSTEM_PROMPT`) | `isef-medgemma-staging/sidecar/prompts.py:14-27` | `mxi05fiu8e0os6` | Absent from user JSON; schema hardcodes `"avr_unavailable": true` | Contradictory (`prompts.py:23` vs `prompts.py:27`) | **CRITICAL FAILURE (`DEF-002`)** — Rule 6 (`prompts.py:23`) tells the model to report Zone B AVR when measured, while Rule 9 (`prompts.py:27`) hardcodes `"guardrail_ack": {"risk_percent_is_null": true, "trained_vessel_model_is_false": true, "avr_unavailable": true}`. |
| **12** | Raw Model-Generated Response (MedGemma 2 E4B + LoRA) | `isef-medgemma-staging/sidecar/medgemma_sidecar.py:310-336` | `mxi05fiu8e0os6` | **Denied** (`"The arteriolar-to-venular ratio (AVR) was not explicitly measured or reported in the retinal image analysis."`) | Falsely reported unavailable | **CRITICAL FAILURE (`DEF-001` + `DEF-003`)** — Receiving no `vascular_biomarkers` in the prompt and biased by a LoRA adapter trained on 300/300 `avr_status: "UNAVAILABLE"` examples, MedGemma fabricates both `"within normal limits"` for morphometry and an explicit false denial of AVR. |
| **13** | Post-Generation Validation (`verify_clinical_invariants`) | `isef-medgemma-staging/sidecar/schemas.py:157-246` | `mxi05fiu8e0os6` | Not verified when measured | **ACCEPTED (0 violations)** | **CRITICAL FAILURE (`DEF-002`, `DEF-008`)** — `schemas.py:215-225` ONLY checks whether a numeric AVR appears when `avr_status != "measured"`. It has zero check for measured AVR being denied or omitted, and lines `175-181` actively **enforce** `avr_unavailable === True` even when AVR is measured! |
| **14** | Report Persistence (`reports/mxi05fiu8e0os6.json`) | `artifacts/api-server/src/routes/cardio.ts:350-390` | `mxi05fiu8e0os6` | `vascular_biomarkers.avr.avr = 0.638818...` stored alongside contradictory `explanation` | Contradiction persisted to encrypted disk | **CORRUPTED ARTIFACT** — Encrypted JSON holds both `avr: 0.6388` and prose denying AVR was measured (`is_local_synthesis: false`, `llm_error: null`). |
| **15** | Final Displayed Medical Report | `artifacts/cardio-vision/src/components/cardio/structured-medical-report.tsx:20-39`, `medical-formatter.ts:102-151` | `mxi05fiu8e0os6` | UI card shows **`0.639`**; report prose below says AVR was **not explicitly measured** | Self-contradictory UI | **CRITICAL DEFECT** — Verified visually in single-screen capture [`live_ui_avr_vs_report_mxi05fiu8e0os6.jpg`](raw_evidence/live_ui_avr_vs_report_mxi05fiu8e0os6.jpg). Additionally, `medical-formatter.ts` never reads `vascular_biomarkers` or `avr`. |
| **16** | Medical Specialists Council Input & Output | `artifacts/api-server/src/services/medical-council.ts:178, 325, 651` | `council_*` (ephemeral, no `report_id` link) | **ERASED** — `formatEvidenceSummary()` hardcodes **`AVR not assessed`** | Falsely hardcoded unavailable | **CRITICAL FAILURE (`DEF-006`)** — `medical-council-panel.tsx:236` sends `vascular_biomarkers` (including `avr: 0.6388`), but `medical-council.ts:325` discards `vascular.avr` completely and injects the literal string `(classical non-diagnostic image processing; AVR not assessed)` into all 5 specialist prompts. |

---

## 2. Exact Token Budget Breakdown (C01 — `mxi05fiu8e0os6`)

Measured directly with the active MedGemma 2 E4B tokenizer (`raw_evidence/phase2_medgemma_ablation.json` and `raw_evidence/phase2_prompt_budget_trace.json`):

| Prompt Segment | Token Count (`C01`) | Present in `include_context=True` | Present in `include_context=False` (Actual Runtime) |
|---|---:|:---:|:---:|
| `SYSTEM_PROMPT` (`prompts.py:14-27`) | `574` | Yes | Yes |
| `invariants` | `38` | Yes | Yes |
| `retinal_dr` (without `all_probs`) | `31` | Yes | Yes |
| `quality` | `38` | Yes | Yes |
| `cvd_experimental` | `331` | Yes | Yes |
| `lesions` (SegFormer + YOLO + Grad-CAM) | `152` | Yes | **DROPPED** |
| `vascular_biomarkers` (total) | **`1,007`** | Yes | **DROPPED** |
| &nbsp;&nbsp;↳ `avr` sub-object alone | `887` | Yes | **DROPPED** |
| &nbsp;&nbsp;↳ `avr.arteries[]` + `avr.veins[]` coordinate arrays | `471` | Yes | **DROPPED** |
| Chat template / wrapper overhead | `34` | Yes | Yes |
| **Total Prompt Tokens** | — | **`2,205` (> `1,408` limit)** | **`1,046` (<= `1,408` limit)** |

Across **all 13 genuine retinal images tested in Phase 4** (`raw_evidence/phase2_prompt_budget_trace.json`), `tokens_with_context` ranged from **`1,649`** (even on a tiny `184×187` abstained crop `C12` with empty `arteries[]`/`veins[]`) to **`2,205`** (`C01`), exceeding the `1,408`-token prompt budget on **13/13 (100%)** cases. Consequently, `vascular_biomarkers` (including AVR) and `lesions` NEVER reach MedGemma in the currently installed application.

---

## 3. Experimental Ablation Proof (`cond1`–`cond4`)

To prove that **three distinct defects compound**, we executed 4 controlled runs using the exact installed MLX MedGemma runtime on `C01` (`raw_evidence/phase2_medgemma_ablation.json` and `raw_evidence/phase5_council_and_cond23_raw.json`):

| Condition | Input Payload | LoRA Adapter | Prompt Tokens | Result & Exit Code | Key Observed Behavior |
|---|---|---|---:|---|---|
| **`cond1`** | Exact runtime payload (`C01`) | Loaded | `1,046` (dropped context) | `rc = 0` (Accepted) | Reproduces live failure: omits/denies AVR while passing `verify_clinical_invariants()`. |
| **`cond2`** | Compacted `C01` (keeps `avr: 0.639`, strips `arteries[]`/`veins[]` & `disc`) | Loaded | Fits `<= 1,408` | `rc = 4` (`malformed_json_output`) | Model **accurately wrote** `"The measured Zone B arteriolar-to-venular ratio (AVR) was 0.639."` and set `"avr_unavailable": false`, but emitted a trailing extra `}` (`...false}}\n}`) causing JSON parse failure; even if parsed, `"avr_unavailable": false` would be rejected by `schemas.py:179`. |
| **`cond3`** | Compacted `C01` (keeps `avr: 0.639`) | **Removed** (base model) | Fits `<= 1,408` | `rc = 5` (`clinical_invariant_violation`) | Base model **accurately wrote** `"The arteriolar-to-venular ratio in Zone B was measured at 0.64."` and set `"avr_unavailable": false` → **actively rejected** by `verify_clinical_invariants()` with `["guardrail_ack flags must all be strictly true"]`! Base model also hallucinated microaneurysms, misread `0.9577%` caliber as `"approximately 96%"`, and called exploratory scores `"probability"`. |
| **`cond4`** | Exact runtime payload (`C11`) | Loaded | `966` (dropped context) | `rc = 0` on replay vs `rc = 5` in live desktop app | Demonstrates live-vs-replay variance under Metal/MLX execution even with `temp=0.0, seed=42`. |

**Causal Proof Summary:** Even if Defect 1 (prompt overflow) were fixed alone, Defect 2 (`schemas.py` hardcoding `avr_unavailable: const True`) and Defect 3 (LoRA trained 100% on `avr_status: "UNAVAILABLE"`, 300/300 examples in `isef-medgemma-staging/training/curated_templates.jsonl`, `train.jsonl`, and `valid.jsonl`) would still cause every measured-AVR report to fail validation or emit malformed JSON.
