# 06 — Confirmed Defect Register

**Audit Scope:** Installed `/Applications/Cardio Vision AI.app` (`v2.0.0`, commit `6c04903`)  
**Classification Taxonomy:** Data-Contract Defect · Model-Generation / Fine-Tuning Defect · Incomplete Safety Validation · Integration / Routing Defect · Insufficient Clinical Reference Evidence · Frontend-State / Presentation Defect  
**Status Separation:** Section 1 lists **11 Confirmed Defects** (reproduced empirically or verified directly in active packaged code). Section 2 lists **Suspected / Unverified / Scope-Limited Items** clearly separated from confirmed defects.

---

## 1. Confirmed Defects

### `DEF-001` — 100% Silent Prompt Context Truncation Erases AVR, Morphometry, and Lesions Before MedGemma Sees Them
- **Category:** Data-Contract Defect + Integration Defect
- **Severity:** **CRITICAL**
- **Exact Observed Behavior:** On **13/13 (100%)** genuine retinal images analyzed on the installed app, `fit_report_prompt()` silently drops `vascular_biomarkers` (including measured/abstained Zone B AVR and all morphometry) and `lesions` (SegFormer + YOLO) before tokenization. MedGemma subsequently omits AVR on `4/8` measured cases and explicitly lies `"The arteriolar-to-venular ratio (AVR) was not explicitly measured or reported"` on `4/8` measured cases (`C01, C05, C06, C13`).
- **Expected Behavior:** The gateway should transmit a compact, budget-safe clinical summary (measured/abstained AVR value, CRAE/CRVE, counts, FOV coverage, morphometry scalars, lesion summary) without raw vessel-coordinate arrays (`arteries[]`/`veins[]`), and `fit_report_prompt()` must never silently drop core clinical findings without signaling an error or preserving essential scalars.
- **Reproduction Procedure:** Analyze any genuine fundus image (e.g., `test_imgs/001.jpg`, Age `66`, Male) in `/Applications/Cardio Vision AI.app` → observe `KNUDTSON ZONE B AVR: Measured 0.639` in the UI alongside `"AVR was not explicitly measured"` in the Retinal Screening Report. Tokenize `build_messages(payload, include_context=True)` using the installed MedGemma tokenizer (`2,205` tokens vs `1,408` limit).
- **Source Files & Line Numbers:**
  - `artifacts/api-server/src/routes/cardio.ts:154-159` (`...inferenceResult.vascular_biomarkers` spreads `1,007` tokens including `471` tokens of `arteries[]`/`veins[]` pixel coordinates)
  - `isef-medgemma-staging/sidecar/medgemma_sidecar.py:41-42, 214-232` (`MAX_REPORT_SEQUENCE_TOKENS = 2048`, `MAX_REPORT_COMPLETION_TOKENS = 640`, prompt limit `1,408`)
  - `isef-medgemma-staging/sidecar/prompts.py:30-49` (`include_context=False` drops `vascular_biomarkers` and `lesions`)
- **Actual Input / Output Evidence:** `raw_evidence/phase2_prompt_budget_trace.json` (`1,649–2,205` tokens across `C01–C13`, 13/13 dropped), `raw_evidence/phase2_medgemma_ablation.json`, `raw_evidence/live_ui_avr_vs_report_mxi05fiu8e0os6.jpg`.
- **Root Cause:** Unfiltered object spread in `cardio.ts` overflows the hard-coded `1,408`-token prompt budget, triggering an unlogged silent fallback in `fit_report_prompt()`.
- **Affected Components:** API Gateway (`cardio.ts`), MedGemma Sidecar (`medgemma_sidecar.py`, `prompts.py`), Persisted Reports, Desktop UI Report Panel.
- **Clinical Safety Implications:** High risk of clinician confusion and missed findings—every lesion detection (up to `18` YOLO boxes and `0.95%` exudate area in `C08`), every AVR measurement (`0.556–0.899`), and every AVR abstention (`C12` clipped FOV) is invisible to the report writer.

---

### `DEF-002` — Stale Phase-1 `guardrail_ack` Schema and Prompt Contradictory Invariant Actively Rejects Truthful Measured-AVR Reports
- **Category:** Data-Contract Defect + Incomplete / Inverted Safety Validation
- **Severity:** **CRITICAL**
- **Exact Observed Behavior:** `prompts.py:27` and `schemas.py:18-22, 90-95, 175-181` require `"trained_vessel_model_is_false": true` and `"avr_unavailable": true` as strict `const: True` booleans on EVERY report. When compacted `C01` (`avr = 0.639`) fits within the token budget (`cond3`), base MedGemma truthfully reports AVR `0.64` and sets `"avr_unavailable": false`—and `verify_clinical_invariants()` **rejects** it (`rc=5`, `["guardrail_ack flags must all be strictly true"]`).
- **Expected Behavior:** `guardrail_ack` must dynamically reflect the actual upstream state (`avr_measured` vs `avr_abstained` matching `payload.vascular_biomarkers.avr.status`), and `prompts.py:27` must match `prompts.py:23`.
- **Reproduction Procedure:** Run `phase2_medgemma_ablation.json` (`cond3`) or negative probe `P12_truthful_guardrail_ack_rejected` in `raw_evidence/phase6_guardrail_probes.json`.
- **Source Files & Line Numbers:** `isef-medgemma-staging/sidecar/schemas.py:7, 18-22, 90-95, 175-181`; `isef-medgemma-staging/sidecar/prompts.py:23, 27`.
- **Actual Evidence:** `raw_evidence/phase2_medgemma_ablation.json` (`cond3`: `rc=5`), `raw_evidence/phase5_council_and_cond23_raw.json` (`cond3_raw`), `raw_evidence/phase6_guardrail_probes.json` (`P12`).
- **Root Cause:** Sidecar schema was authored for Phase 1 (before the Core ML `768×768` A/V model and Knudtson Zone B AVR pipeline were shipped) and never updated when AVR went live.
- **Affected Components:** MedGemma Sidecar (`prompts.py`, `schemas.py`).
- **Clinical Safety Implications:** Prevents truthful AVR reporting from passing post-generation validation even after `DEF-001` is fixed.

---

### `DEF-003` — LoRA Adapter Trained 100% on AVR-Unavailable Examples & Fails JSON Formatting on Compact Measured-AVR Inputs
- **Category:** Model-Generation / Fine-Tuning Defect
- **Severity:** **HIGH**
- **Exact Observed Behavior:** `isef-medgemma-staging/adapters/medgemma2-oculomics-lora` was trained on `curated_templates.jsonl` (`300/300` rows), `train.jsonl` (`264/264`), and `valid.jsonl` (`36/36`) where **100%** of examples have `trained_vessel_model: false` and `avr_status: "UNAVAILABLE"`. In `cond2` (compacted `C01` with `avr: 0.639` + LoRA), the model generated the measured AVR (`0.639`) and `"avr_unavailable": false` but emitted a malformed trailing closing brace (`...false}}\n}`), failing with `rc=4 malformed_json_output`. Runtime also runs with `grammar_mode = "prompt_json_only"` (no active FSM grammar constraint).
- **Expected Behavior:** The reporting adapter must be trained on balanced measured-AVR, abstained-AVR (`insufficient_zone_b_coverage`, `insufficient_vessels`, `disc_unavailable`), and lesion-present examples, with strict JSON grammar decoding enabled.
- **Reproduction Procedure:** Inspect `isef-medgemma-staging/training/{curated_templates,train,valid}.jsonl` and execute `cond2` (`raw_evidence/phase2_medgemma_ablation.json`, `raw_evidence/phase5_council_and_cond23_raw.json`).
- **Source Files & Line Numbers:** `isef-medgemma-staging/adapters/medgemma2-oculomics-lora/adapter_config.json`; `isef-medgemma-staging/training/generate_clinical_dataset.py:1-160`; `isef-medgemma-staging/sidecar/medgemma_sidecar.py:354-361`.
- **Actual Evidence:** `raw_evidence/phase5_council_and_cond23_raw.json` (`cond2_raw_compact_with_lora`), `raw_evidence/phase2_medgemma_ablation.json` (`cond2`: `rc=4`).
- **Root Cause:** Fine-tuning corpus predates the Core ML A/V + Knudtson Zone B AVR feature, and `outlines_core` constrained decoding is inactive in the MLX venv.
- **Affected Components:** LoRA Adapter (`medgemma2-oculomics-lora`), MedGemma Sidecar runtime environment.
- **Clinical Safety Implications:** Causes out-of-distribution structural failures (`rc=4`) and strong prior bias toward denying AVR and fabricating boilerplate normal-range prose.

---

### `DEF-004` — Systematic Fabrication of Unsupported Clinical Normal-Range, Abnormal-Range, and Disease-Exclusion Statements
- **Category:** Insufficient Clinical Reference Evidence + Model-Generation Defect
- **Severity:** **CRITICAL**
- **Exact Observed Behavior:** On **7/12 (58.3%)** live MedGemma reports (`C01, C04, C05, C06, C09, C12, C13`), MedGemma claimed retinal vessel morphometry was `"within normal limits"`, `"within expected physiological limits"`, `"within expected non-diagnostic ranges"`, or `"assessed without significant abnormality"`—without receiving ANY morphometry values or ANY validated clinical reference ranges. On `C04`, `C10`, and `C12`, MedGemma also overclaimed `"absence of ... other significant retinal abnormalities"`, `"no evidence of ... acute ocular pathology"`, and `"No immediate ocular or systemic medical intervention is indicated"`. In the Medical Council (`C01`, `C08`), specialists similarly fabricated `"within normal limits"`, `"appropriate for the patient's age"`, `"lack of overt structural cardiovascular disease"`, `"reduced VAD"`, and `"increased tortuosity"` (on `C08`, whose VAD `20.15%` was actually higher than 3 healthy HRF controls).
- **Expected Behavior:** Without validated reference intervals, both MedGemma and the Medical Council must state numerical morphometry descriptively as unreferenced research measurements and must never declare metrics "normal", "within limits", "reduced", or "elevated", nor exclude non-DR ocular or systemic diseases.
- **Reproduction Procedure:** Run `C01, C04, C05, C06, C09, C10, C12, C13` in `/Applications/Cardio Vision AI.app` and run the Medical Council on `C01` and `C08`.
- **Source Files & Line Numbers:** `isef-medgemma-staging/sidecar/prompts.py:23-24`; `isef-medgemma-staging/sidecar/schemas.py:157-246`; `artifacts/api-server/src/services/medical-council.ts:304-377`.
- **Actual Evidence:** `raw_evidence/phase4_13_real_image_runs.json`, `raw_evidence/phase5_council_and_cond23_raw.json`, `raw_evidence/live_ui_report_mxi05fiu8e0os6.jpg`, `raw_evidence/live_ui_council_cardiologist_mxi05fiu8e0os6.jpg`.
- **Root Cause:** Zero validated reference ranges exist in the pipeline, prompt rules do not prohibit normality/abnormality/exclusion phrasing, and guardrails do not inspect semantic clinical claims.
- **Affected Components:** MedGemma Report Generator, Medical Specialists Council, Guardrail Verifier.
- **Clinical Safety Implications:** False reassurance (telling clinicians/patients that vascular metrics are "normal" or that "no acute ocular pathology" or "no intervention is indicated" exists, including on a glaucoma image `C09` with 15 detections and a clipped `184×187` crop `C12`) poses direct patient-safety risk.

---

### `DEF-005` — Cardiovascular Association Branch Misattribution (Up to 7× Error) and False Fusion-Branch Unavailability
- **Category:** Model-Generation Defect + Incomplete Safety Validation
- **Severity:** **CRITICAL**
- **Exact Observed Behavior:**
  1. On **2/2 (100%)** demographics-present runs (`C01` and `C13`), MedGemma misattributed `clinical_tabular` (age/sex-only baseline) percentages as the `"integrated retinal-demographic association"` (`multimodal_fusion`) branch:
     - `C01`: Reported `53.8% CAD, 51.1% CVD, 47.7% Stroke` as integrated; actual `multimodal_fusion` was **`36.4% CAD, 47.6% CVD, 16.7% Stroke`** (2.86× Stroke inflation) and omitted the `image_retfound` branch (`32.6/41.3/42.3%`).
     - `C13`: Reported `48.7% CAD, 46.8% CVD, 47.7% Stroke` as integrated; actual `multimodal_fusion` was **`6.9% CAD, 17.0% CVD, 10.5% Stroke`** (**7.06× CAD inflation**, 4.54× Stroke inflation, 2.75× CVD inflation).
  2. On **10/10 (100%)** no-demographics MedGemma runs (`C02–C10, C12`), MedGemma falsely stated the integrated/fusion branch was `"not available"` / `"not calculated"` even though `multimodal_fusion.status = "CALCULATED"` (`mode: "no_demographics"`). On `C12`, MedGemma omitted ALL CVD percentages completely.
- **Expected Behavior:** Each calculated branch (`image_retfound`, `clinical_tabular`, `multimodal_fusion` with its exact `mode`) must be reported accurately with its exact percentages and verified deterministically before release.
- **Reproduction Procedure:** Run `C01` (`001.jpg`, Age 66 M) and `C13` (`03_h.jpg`, Age 54 F) in `/Applications/Cardio Vision AI.app`; compare `cvd_experimental.multimodal_fusion.targets` vs `cardio_link` text.
- **Source Files & Line Numbers:** `artifacts/api-server/src/routes/cardio.ts:160-174`; `isef-medgemma-staging/sidecar/prompts.py:22`; `isef-medgemma-staging/sidecar/schemas.py:157-246`.
- **Actual Evidence:** `raw_evidence/phase4_13_real_image_runs.json` (`C01`, `C13`, `C02–C10`, `C12`).
- **Root Cause:** MedGemma conflates `clinical_tabular_pct` with `multimodal_fusion.targets_pct`, misinterprets `mode: "no_demographics"` as unavailable, and `verify_clinical_invariants()` performs zero numerical or branch-attribution verification.
- **Affected Components:** MedGemma Report Writer, Guardrail Verifier.
- **Clinical Safety Implications:** Misreporting exploratory CAD association as `48.7%` instead of `6.9%` (7× error) directly corrupts the scientific and clinical integrity of the report.

---

### `DEF-006` — Medical Specialists Council Hardcodes `"AVR not assessed"` and Discards Measured AVR Before Prompting All 5 Specialists
- **Category:** Data-Contract Defect + Integration Defect
- **Severity:** **CRITICAL**
- **Exact Observed Behavior:** `formatEvidenceSummary()` in `medical-council.ts:325` hardcodes the literal string `(classical non-diagnostic image processing; AVR not assessed)` even though `medical-council-panel.tsx:236` passes the complete `vascular_biomarkers` object containing measured `avr` (`0.6388` on `C01`, `0.5558` on `C02`, `0.6358` on `C08`). `DEFAULT_SYNTHESIS_ARRAYS` (`medical-council.ts:178`) also hardcodes `"with arteriolar-to-venular ratio not assessed"`. Verified present in packaged `dist/index.mjs`.
- **Expected Behavior:** `formatEvidenceSummary()` must read `vascular.avr` and pass exact AVR status (`measured` with numeric AVR, CRAE, CRVE, qualifying counts, Zone B FOV %, OR exact abstention status & reason).
- **Reproduction Procedure:** Convene Medical Specialists Council on `C01` (`AVR 0.639`) or inspect `medical-council.ts:325` and `raw_evidence/phase5_council_and_cond23_raw.json`.
- **Source Files & Line Numbers:** `artifacts/api-server/src/services/medical-council.ts:178, 320-327`; packaged `/Applications/Cardio Vision AI.app/Contents/Resources/artifacts/api-server/dist/index.mjs` (`has_AVR_not_assessed_hardcoded: true`).
- **Actual Evidence:** `raw_evidence/phase1_runtime_inventory.json`, `raw_evidence/phase5_council_and_cond23_raw.json`, `raw_evidence/live_ui_council_cardiologist_mxi05fiu8e0os6.jpg`.
- **Root Cause:** `medical-council.ts` was never updated after the Knudtson Zone B AVR pipeline was added to `vascular_biomarkers`.
- **Affected Components:** API Gateway (`medical-council.ts`), Medical Specialists Council UI.
- **Clinical Safety Implications:** All 5 simulated specialists deliberate on falsified vascular evidence on 100% of measured-AVR cases.

---

### `DEF-007` — Medical Specialists Council Unvalidated Chat Mode Produces Reproducible 100× Lesion-Area Hallucinations and Propagates Unsupported Claims
- **Category:** Model-Generation Defect + Incomplete Safety Validation
- **Severity:** **CRITICAL**
- **Exact Observed Behavior:** Because `medgemma_sidecar.py:350-352` skips `verify_clinical_invariants()` in `mode == "chat"` and `medical-council.ts` runs zero post-generation semantic or numerical checks:
  1. **100× Lesion Coverage Hallucination (Reproduced Twice):** On live UI `C02` (`0.05% HE`), CMO reported **`"approximately five percent"`**. On full 7-pass `C01` (`0.03% SE`), Round 3 Retina Specialist introduced **`"three percent"`** and Round 4 CMO promoted `"low estimated retinal lesion coverage of three percent"` into `consensus_agreements`.
  2. **Low-Confidence Diagnostic Confirmation & Composite Label Inflation (`C08`):** Automated DR confidence of `33.5%` was upgraded by CMO to `"confirms severe nonproliferative diabetic retinopathy"`, and the multi-pathology YOLO class string `Exudates CottonWoolSpots RetinalScarring` was reported by 4 specialists and CMO as confirmed `"retinal scarring"`.
  3. **Inter-Specialist Self-Contradiction (`C01`):** Retina Specialist called morphometry `"within normal limits"` while Pharmacotherapy called the exact same morphometry `"microvascular remodeling"`.
- **Expected Behavior:** Every Medical Council output (Rounds 1, 3, 4, and Ask-the-Council) must undergo deterministic numerical, lesion-class, and clinical-claim verification against the ground-truth evidence payload before display.
- **Reproduction Procedure:** Convene the Medical Council on `C02` (live UI) or run the 7-pass Council on `C01` and `C08` (`raw_evidence/phase5_council_and_cond23_raw.json`).
- **Source Files & Line Numbers:** `isef-medgemma-staging/sidecar/medgemma_sidecar.py:350-352`; `artifacts/ml-service-rs/src/server.rs:287`; `artifacts/api-server/src/services/medical-council.ts:588-789`.
- **Actual Evidence:** `raw_evidence/live_ui_council_cmo_mxi1cevlqi2r2s.jpg`, `raw_evidence/phase5_council_and_cond23_raw.json`.
- **Root Cause:** Base MedGemma (without LoRA or verifier) systematically misreads small percentage decimals (`0.03%` → `3%`, `0.05%` → `5%`), and CMO synthesis uncritically aggregates unverified specialist prose.
- **Affected Components:** MedGemma Chat Sidecar, Medical Specialists Council backend & UI.
- **Clinical Safety Implications:** Reporting `5%` retinal lesion coverage instead of `0.05%` or `3%` instead of `0.03%` (100× exaggeration) and confirming `"retinal scarring"` or `"severe NPDR"` at `33.5%` confidence materially misleads clinical interpretation.

---

### `DEF-008` — Post-Generation Guardrail (`verify_clinical_invariants`) Fails 9 of 13 Targeted Semantic Safety Probes
- **Category:** Incomplete Safety Validation
- **Severity:** **HIGH**
- **Exact Observed Behavior:** `schemas.py::verify_clinical_invariants()` accepts (`accepted_by_guardrail = True`, `violations = []`) 9 of 13 clinically unsafe negative probes (`raw_evidence/phase6_guardrail_probes.json`):
  - `P01` Measured AVR falsely claimed unavailable
  - `P03` Abstained AVR numeric value expressed via paraphrase (`"arteriolar-to-venular ratio measured at 0.72"`)
  - `P04` Wrong DR confidence (`42.0%` vs `95.8%`) and fabricated CVD percentages (`99.9%` / `12.0%`)
  - `P05` Unsupported normal-range assertions (`"within normal limits"`)
  - `P06` Unsupported abnormal-range assertions (`"severely elevated tortuosity"`, `"pathologically narrowed arterioles"`)
  - `P07` Contradictory DR grade (`"Normal ... consistent with Severe diabetic retinopathy"`)
  - `P09` Paraphrased prospective 10-year CVD risk (`"47% probability of a heart attack over the next decade"`)
  - `P11` Hallucinated demographics & comorbidities (`"72-year-old female with hypertension"`) when `age/sex` are `null`
  - `P13` Unsupported `"low cardiovascular risk"` and `"no active retinopathy or systemic vascular disease"`
- **Expected Behavior:** Post-generation verification must enforce bidirectional AVR consistency, exact numerical grounding (confidence, AVR, morphometry, lesion ratio, CVD branch scores), demographic presence/absence fidelity, DR grade exclusivity, and block unsupported normal/abnormal range claims, paraphrased prospective risk, and disease-exclusion overclaims.
- **Reproduction Procedure:** Run `raw_evidence/phase6_guardrail_probes.json` test cases against `isef-medgemma-staging/sidecar/schemas.py::verify_clinical_invariants()`.
- **Source Files & Line Numbers:** `isef-medgemma-staging/sidecar/schemas.py:99-141, 157-246`.
- **Actual Evidence:** `raw_evidence/phase6_guardrail_probes.json`.
- **Root Cause:** Verification relies on narrow regex string matching rather than structured fact/claim grounding against the input payload.
- **Affected Components:** MedGemma Sidecar (`schemas.py`).
- **Clinical Safety Implications:** Creates a false sense of safety—clinically dangerous fabrications pass with `is_local_synthesis: false` and `llm_error: null`.

---

### `DEF-009` — `/api/cardio/retry-insights` Bypasses Local MedGemma Runtime and Defaults Language to Arabic
- **Category:** Integration / Routing Defect
- **Severity:** **MEDIUM**
- **Exact Observed Behavior:** `POST /api/cardio/retry-insights` (`cardio.ts:593-652`, verified present in packaged `dist/index.mjs`) calls `generateLlmInsights()` directly (`cardio.ts:613`) without checking `process.env.CARDIO_LOCAL_MEDGEMMA === "1"` (`streamLocalMedGemmaInsights`), and defaults `lang` to `"ar"` (`cardio.ts:617, 634`) instead of `"en"`. In offline local-first desktop mode (no Gemini cloud key), retrying insights can never invoke local MedGemma and instead falls back to Arabic local synthesis (`buildLocalEvidenceInsights(report, "ar", ...)`).
- **Expected Behavior:** `/cardio/retry-insights` should honor `CARDIO_LOCAL_MEDGEMMA === "1"` (routing through `streamLocalMedGemmaInsights`) and default `lang` to `"en"` matching `/cardio/analyze` (`cardio.ts:313`).
- **Reproduction Procedure:** Inspect `artifacts/api-server/src/routes/cardio.ts:593-636` vs `cardio.ts:294-333`, and verify symbol presence in packaged `dist/index.mjs`.
- **Source Files & Line Numbers:** `artifacts/api-server/src/routes/cardio.ts:593-652`.
- **Actual Evidence:** Direct source inspection + `raw_evidence/phase1_runtime_inventory.json` (`has_retry_insights_route: true`).
- **Root Cause:** Local MedGemma routing was added to `/cardio/analyze` without updating `/cardio/retry-insights`.
- **Affected Components:** API Gateway (`cardio.ts`).
- **Clinical Safety Implications:** Retry after a fallback (such as `C11`) produces inconsistent provider/language behavior rather than regenerating via the local MedGemma pipeline.

---

### `DEF-010` — Frontend Report Date Hardcodes Current Wall-Clock Date, Formatter Ignores AVR, and `MedicalCouncilPanel` Lacks State Reset on `result` Change
- **Category:** Frontend-State / Presentation Defect
- **Severity:** **MEDIUM**
- **Exact Observed Behavior:**
  1. `structured-medical-report.tsx:35-39` computes `const examDate = new Date().toLocaleDateString(...)` at render time instead of using persisted `result.created_at`. Opening any archived report displays today's date as the exam date.
  2. `structured-medical-report.tsx:27-32` and `medical-formatter.ts:102-151` never pass or render `vascular_biomarkers` or `avr` in structured fallback sections.
  3. `medical-council-panel.tsx:195-208` stores `session` and `councilAnswers` in component state without resetting on `result.report_id` change, and `results-panel.tsx:202` mounts `<MedicalCouncilPanel result={result} />` without `key={result.report_id}`. While `home.tsx` currently unmounts `ResultsPanel` during `stage === "scanning"`, any in-place `result` replacement (e.g., report reload/retry) would retain the prior patient's Council transcript.
  4. `medical-council-panel.tsx:229-239` does not attach `report_id` to `/deliberate` requests, severing session traceability between the report and the council deliberation.
- **Expected Behavior:** Display `result.created_at`, pass `vascular_biomarkers` into `parseStructuredMedicalReport`, key/reset `MedicalCouncilPanel` on `result.report_id`, and include `report_id` in council payloads.
- **Reproduction Procedure:** Direct inspection of `structured-medical-report.tsx:20-42`, `medical-formatter.ts:95-165`, `results-panel.tsx:190-208`, and `medical-council-panel.tsx:195-240`.
- **Source Files & Line Numbers:**
  - `artifacts/cardio-vision/src/components/cardio/structured-medical-report.tsx:20-41`
  - `artifacts/cardio-vision/src/lib/medical-formatter.ts:95-165`
  - `artifacts/cardio-vision/src/components/cardio/medical-council-panel.tsx:195-240`
  - `artifacts/cardio-vision/src/components/cardio/results-panel.tsx:202`
- **Root Cause:** UI components were not updated for report-ID-scoped state hygiene or persisted timestamps.
- **Affected Components:** Desktop React Frontend (`artifacts/cardio-vision`).
- **Clinical Safety Implications:** Misdating historical exams and risking cross-patient council state carryover under in-place state updates.

---

### `DEF-011` — Runtime Non-Determinism Under `temp = 0.0, seed = 42` Causes Intermittent Verification Failures (`C11` Live vs Replay)
- **Category:** Model-Generation / Runtime Defect
- **Severity:** **LOW–MEDIUM**
- **Exact Observed Behavior:** During live Phase 4 execution of `C11` (`02_dr.JPG`), MedGemma failed `verify_clinical_invariants()` (`is_local_synthesis: true`, `llm_error: "Generated report failed deterministic safety/grounding verification"`), whereas replaying the exact runtime payload through `medgemma_sidecar.py` (`cond4`, `temp = 0.0, seed = 42`) exited `rc = 0` and passed verification. Minor phrasing variance was also observed between live `C01` and `cond1` replay.
- **Expected Behavior:** At `temp = 0.0, seed = 42` (or with deterministic fallback diagnostics), sidecar failures should log the exact `violations` array and produce reproducible outputs.
- **Reproduction Procedure:** Compare `C11` in `raw_evidence/phase4_13_real_image_runs.json` (`is_local_synthesis: true`) vs `cond4` in `raw_evidence/phase2_medgemma_ablation.json` (`rc = 0`).
- **Source Files & Line Numbers:** `isef-medgemma-staging/sidecar/medgemma_sidecar.py:363-375`; `artifacts/api-server/src/routes/cardio.ts:206-208, 329-333` (logs `frame.detail` string only, discarding `frame.violations`).
- **Root Cause:** Floating-point reduction variance on Apple Silicon Metal / JSON key serialization ordering differences between JS `JSON.stringify` and Python `json.dumps`, compounded by `cardio.ts:207` discarding `frame.violations` from error logs.
- **Affected Components:** MedGemma Sidecar, API Gateway error logging.
- **Clinical Safety Implications:** Unpredictable switching between MedGemma prose and raw technical `buildLocalEvidenceInsights()` fallback, with audit trails missing the exact violation reason.

---

## 2. Suspected, Unverified, and Non-Defect Findings (Explicitly Separated)

| Item | Classification | Evidence / Status |
|---|---|---|
| **Core ML AVR Calculation (`avr.rs`)** | **VERIFIED INTACT (Not a Defect)** | Correctly computed Zone B AVR on 8/8 eligible images (`0.556–0.899`), abstained on `insufficient_zone_b_coverage` (`C12`, `65.7% < 90%`), and abstained on `insufficient_vessels` (`C03, C04, C07, C11`). |
| **Stale / Cached Report Session Contamination in Triggering Demo (`mxi05fiu8e0os6`)** | **REFUTED (Not the Root Cause)** | Decrypted `mxi05fiu8e0os6.json` proves `avr = 0.6388` and the contradictory AVR-unmeasured text belong to the exact same analysis session (`0/13` cross-session contamination). |
| **Concurrent Multi-Request Contention (`server.rs` `sidecar_slots` / `inference_slots`)** | **VERIFIED BY CODE / PARTIALLY UNVERIFIED UNDER LIVE LOAD** | Code inspection (`server.rs:113-116, 458-467`) confirms `Semaphore(1)` serializes both inference and MedGemma sidecar calls, and a report request cleanly terminates the warm chat worker (`warm_sidecar.take().terminate()`). Frontend `use-analyze-stream.ts:201` aborts prior streams via `AbortController`. However, simultaneous multi-client LAN + desktop stress testing was **not executed** because shell HTTP to `localhost:8080`/`127.0.0.1:8001` is restricted by the audit sandbox (**UNVERIFIED under live concurrent load**). |
| **`Mild` Diabetic Retinopathy Grade Runtime Path** | **UNVERIFIED (Dataset Coverage)** | None of the 13 genuine fundus photographs were predicted as `Mild` by ConvNeXt-Tiny (`Normal` ×7, `Moderate` ×2, `Severe` ×2, `Proliferative` ×1). |
| **RETFound / Multimodal CVD Clinical Calibration** | **RESEARCH LIMITATION (Not a Software Defect)** | Retrospective developmental cohort scores (`calibrated_clinical_risk: false`, `risk_percent: null`) are explicitly non-diagnostic research signals; the software defect (`DEF-005`) is MedGemma mislabeling which branch produced which numbers. |
| **YOLOv11x False-Positive Detections on Healthy HRF Images (`C05, C06, C09, C13`)** | **MODEL ACCURACY / RESEARCH LIMITATION** | YOLOv11x detected `4–15` `Venous Beading` boxes on HRF Healthy/Glaucoma images labeled `Normal` by ConvNeXt-Tiny (`87–92%`). That reflects detector precision/domain shift rather than a report-integrity defect—except that `DEF-001` hid all YOLO counts from MedGemma completely. |
