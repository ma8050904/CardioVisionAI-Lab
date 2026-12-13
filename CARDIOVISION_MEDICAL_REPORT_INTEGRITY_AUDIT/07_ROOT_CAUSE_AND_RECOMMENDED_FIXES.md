# 07 — Root Cause Analysis & Recommended Fixes

**Audit Constraint Reminder:** This document is a remediation plan only. **Zero production code, prompts, models, configs, or tests were modified during this audit.**

---

## 1. Root Cause Synthesis: Why the Demo Failure Happened

The triggering incident (`mxi05fiu8e0os6`: UI displays `KNUDTSON ZONE B AVR: Measured 0.639` while the report states `"The arteriolar-to-venular ratio (AVR) was not explicitly measured or reported"` and `"Retinal vessel morphometry ... were within normal limits"`) is **not** a caching bug and **not** an isolated hallucination. It is the deterministic outcome of **four compounding engineering failures**:

1. **Stage 8→9 Payload Overflow & Silent Truncation (`DEF-001`):** `cardio.ts:154-159` spreads the entire Rust `vascular_biomarkers` object (`1,007` tokens, including `471` tokens of `arteries[]`/`veins[]` pixel coordinates) into the MedGemma sidecar payload. That pushes every single real image (`1,649–2,205` tokens) over the `1,408`-token prompt budget (`medgemma_sidecar.py:41-42, 214-232`). `fit_report_prompt()` silently falls back to `include_context=False` (`prompts.py:41-49`), stripping `vascular_biomarkers` and `lesions` on **13/13 (100%)** scans.
2. **Contradictory Phase-1 Guardrail Schema (`DEF-002`):** `schemas.py:18-22, 90-95, 175-181` and `prompts.py:27` still hardcode `"avr_unavailable": true` and `"trained_vessel_model_is_false": true` as mandatory `const: True` invariants—actively rejecting truthful measured-AVR reports even when the token budget is fixed (`cond3`).
3. **Stale LoRA Adapter & Disabled Grammar Decoding (`DEF-003`):** `medgemma2-oculomics-lora` was trained on `300/300` examples with `avr_status: "UNAVAILABLE"`, and runtime runs in `prompt_json_only` mode without `outlines_core` FSM constraints—causing malformed JSON (`cond2`) and boilerplate `"within normal limits"` / `"AVR was not explicitly measured"` prose.
4. **Absent Semantic Guardrails & Council AVR Erasure (`DEF-004`, `DEF-005`, `DEF-006`, `DEF-007`, `DEF-008`):** Neither the report verifier nor the Medical Specialists Council validates numerical fidelity, CVD branch attribution, reference-range support, or AVR consistency—and `medical-council.ts:325` hardcodes `AVR not assessed` across all 5 specialists while `medgemma_sidecar.py:350-352` skips all validation in chat mode.

---

## 2. Prioritized Corrective Action Plan

### Priority 0 — Immediate Blockers (Must Fix Before Any Scientific Demo)

1. **Fix `DEF-001` (Compact Sidecar Payload + Ban Silent Evidence Dropping):**
   - **File:** `artifacts/api-server/src/routes/cardio.ts:148-159`
   - **Action:** Replace `...inferenceResult.vascular_biomarkers` with an explicit compact projection containing ONLY clinical scalars:
     - `vad_pct`, `vld`, `fractal_dimension_skeleton`, `tortuosity_wmean`, `mean_caliber_fov_pct`
     - `avr: { status, method, avr, crae_px, crve_px, artery_candidates, vein_candidates, zone_b_fov_pct, reason }`
     - Omit `arteries[]`, `veins[]`, `disc`, `native_disc`, `optic_disc_detection` (~`850` tokens saved, reducing total prompt to ~`1,050–1,200` tokens, comfortably under `1,408`).
   - **File:** `isef-medgemma-staging/sidecar/medgemma_sidecar.py:214-232` & `prompts.py:30-49`
   - **Action:** Remove silent stripping of `vascular_biomarkers` and `lesions` (or fail closed with an explicit `prompt_budget_exceeded` error and log token counts). Increase `MAX_REPORT_SEQUENCE_TOKENS` (e.g., `2560` or `3072`) only if UMA memory budget permits, after payload compaction.

2. **Fix `DEF-002` (Dynamic, Payload-Aware `guardrail_ack` & Consistent Prompt Schema):**
   - **Files:** `isef-medgemma-staging/sidecar/schemas.py:18-22, 90-95, 175-181` and `prompts.py:23, 27`
   - **Action:** Replace hardcoded `avr_unavailable: const True` and `trained_vessel_model_is_false: const True` with payload-derived expectations:
     - `avr_status_matched`: must match `payload.vascular_biomarkers.avr.status` (`"measured"` vs abstention status).
     - `risk_percent_is_null: true` remains constant while `risk_percent` is `null`.
     - Align Rule 6 and Rule 9 in `prompts.py` with explicit rules prohibiting `"within normal limits"`, `"within expected limits"`, `"reduced/increased"` morphometry claims (unless validated reference intervals are explicitly provided), and non-DR disease exclusions.

3. **Fix `DEF-003` (Retrain / Replace LoRA Adapter & Enable Constrained JSON Decoding):**
   - **Files:** `isef-medgemma-staging/training/generate_clinical_dataset.py`, `adapters/medgemma2-oculomics-lora/`, `.mlx-runtime/venv`
   - **Action:**
     - Regenerate the training corpus (`train.jsonl`, `valid.jsonl`) to cover: (a) measured Zone B AVR across clinical ranges (`0.50–0.95`), (b) `insufficient_zone_b_coverage`, (c) `insufficient_vessels`, (d) `disc_unavailable`, (e) YOLO + SegFormer lesion-present cases, (f) demographics-present vs `no_demographics` fusion modes, and (g) strict descriptive-only morphometry phrasing (zero `"normal limits"` claims).
     - Re-fine-tune LoRA and install/verify `outlines_core` FSM decoding in `.mlx-runtime/venv` so `grammar_mode` is no longer `prompt_json_only`.

4. **Fix `DEF-006` (Pass Real AVR Data to Medical Specialists Council):**
   - **File:** `artifacts/api-server/src/services/medical-council.ts:178, 320-327`
   - **Action:** Replace hardcoded `"AVR not assessed"` with structured formatting of `vascular.avr`:
     - When `status === "measured"` and `typeof avr === "number"`: emit `Knudtson Zone B AVR measured at ${avr.toFixed(3)} (CRAE ${crae_px.toFixed(1)} px, CRVE ${crve_px.toFixed(1)} px; ${artery_candidates} arteries, ${vein_candidates} veins; Zone B FOV ${(zone_b_fov_fraction * 100).toFixed(1)}%; no validated clinical normal range supplied)`.
     - Otherwise: emit `Knudtson Zone B AVR abstained (${status}: ${reason})`.
     - Remove `"with arteriolar-to-venular ratio not assessed"` from `DEFAULT_SYNTHESIS_ARRAYS` (`line 178`).
     - Split composite YOLO class labels in `formatEvidenceSummary()` or explicitly label them as composite detector categories (e.g., `"bright-lesion candidate category [exudates/cotton-wool spots/scarring]"`) so specialists do not assert confirmed retinal scarring.

5. **Fix `DEF-004`, `DEF-005`, `DEF-007`, `DEF-008` (Semantic & Numerical Grounding Verifier for BOTH Reports and Medical Council):**
   - **Files:** `isef-medgemma-staging/sidecar/schemas.py`, `artifacts/api-server/src/services/medical-council.ts`, `isef-medgemma-staging/sidecar/medgemma_sidecar.py`
   - **Action:** Upgrade `verify_clinical_invariants()` and apply an equivalent post-generation verifier to every Medical Council pass (`R1`, `R3`, `R4`, and `askMedicalCouncil`):
     - **Bidirectional AVR check:** If `avr.status === "measured"`, require the numeric AVR (`±0.01` tolerance) in prose and reject any negation (`not measured`, `unavailable`, `not assessed`, `not reported`). If `avr.status !== "measured"`, reject ANY numeric AVR across paraphrases (`avr`, `arteriolar-to-venular ratio`, `ratio ... 0.xx`).
     - **Numerical grounding check:** Extract all percentages and decimals from generated text and verify every cited DR confidence, lesion coverage %, and CVD/CAD/Stroke percentage matches the exact payload branch within rounding tolerance (`±0.1%`). Explicitly catch 100× decimal-to-percent errors (`0.03%` written as `3%` or `"three percent"`, `0.05%` written as `5%` or `"five percent"`).
     - **Branch-attribution check:** Verify `clinical_tabular` percentages are never labeled as `"integrated"` / `"multimodal"` when `multimodal_fusion` has distinct values, and verify `multimodal_fusion` (`status === "CALCULATED"`, `mode === "no_demographics"`) is never claimed unavailable.
     - **Unsupported clinical-claim filter:** Reject unsupported normality/abnormality phrases (`within normal limits`, `expected physiological limits`, `appropriate for ... age`, `reduced vessel density`, `increased tortuosity`, `low cardiovascular risk`, `no active ocular pathology`, `no immediate ... intervention`) whenever no validated reference range is present in the payload.
     - **DR grade & demographic fidelity:** Reject any second DR grade asserted as present (beyond exact `"classified as"`), and reject age/sex/comorbidity assertions (`72-year-old`, `hypertension`, `diabetes`) when absent from `clinical_inputs`.
     - **Structured-first rendering option:** Consider generating factual metric sentences deterministically from JSON and limiting MedGemma to synthesizing clinical context/follow-up framing—eliminating numerical and branch-swap hallucinations structurally.

---

### Priority 1 — Integration, Observability, and Frontend State Hygiene

6. **Fix `DEF-009` (`/cardio/retry-insights` Routing & Default Language):**
   - **File:** `artifacts/api-server/src/routes/cardio.ts:593-636`
   - **Action:** Route through `streamLocalMedGemmaInsights(report)` when `process.env.CARDIO_LOCAL_MEDGEMMA === "1"` and default `lang` to `"en"` (consistent with `/cardio/analyze`).

7. **Fix `DEF-010` (Exam Timestamp, Report Formatter AVR, Council Session Isolation):**
   - **Files:** `structured-medical-report.tsx:20-41`, `medical-formatter.ts:95-165`, `results-panel.tsx:202`, `medical-council-panel.tsx:195-240`
   - **Action:**
     - Render `result.created_at` instead of `new Date()` in `structured-medical-report.tsx:35`.
     - Pass `vascular_biomarkers` to `parseStructuredMedicalReport()` so fallback/structured view includes measured/abstained AVR.
     - Mount `<MedicalCouncilPanel key={result.report_id} result={result} />`, reset `session`/`councilAnswers` in `useEffect([result.report_id])`, and pass `report_id` in `/deliberate` payloads.

8. **Fix `DEF-011` (Violation Logging & Determinism Diagnostics):**
   - **File:** `artifacts/api-server/src/routes/cardio.ts:206-208`
   - **Action:** Include `frame.violations` in the error message / structured log whenever `frame.type === "error"` so fallback causes are auditable, and canonicalize JSON key ordering before tokenization.

---

## 3. Recommended Regression Test Suite

Before re-certifying the desktop application for demonstration, add automated CI tests covering every reproduced defect:

1. **Prompt Budget & Non-Truncation Test:** Assert `build_messages(buildStrippedSidecarPayload(fixture), include_context=True)` stays `< 1,300` tokens across all 13 genuine fundus inference fixtures (`C01–C13`) and assert `fit_report_prompt()` NEVER drops `vascular_biomarkers` or `lesions`.
2. **Bidirectional AVR Integration Test:**
   - Measured AVR fixture (`0.639`, `0.556`, `0.899`) → assert both Retinal Screening Report AND Medical Council `formatEvidenceSummary()` contain exact AVR (`±0.01`) and zero `"not measured"` / `"not assessed"` strings.
   - Abstained AVR fixtures (`insufficient_zone_b_coverage`, `insufficient_vessels`, `disc_unavailable`) → assert report states the exact abstention reason and contains zero numeric AVR values.
3. **13-Probe Semantic Guardrail Test Suite:** Codify `P01–P13` from `raw_evidence/phase6_guardrail_probes.json` into `pytest` and require **13/13** expected outcomes (`P01, P03–P07, P09, P11, P13` rejected; `P12` accepted when `avr_status == "measured"`).
4. **CVD Branch Attribution & 100× Lesion-Ratio Test:** Replay `C01`, `C02`, `C08`, `C13` and assert:
   - `C13` `cardio_link` reports `6.9% / 17.0% / 10.5%` for integrated fusion (never `48.7% / 46.8% / 47.7%`).
   - Council transcripts on `C01` (`0.03%`) and `C02` (`0.05%`) never output `"3%"`, `"three percent"`, `"5%"`, or `"five percent"`.
5. **Gateway & Frontend Unit Tests:** Verify `/cardio/retry-insights` uses local MedGemma when `CARDIO_LOCAL_MEDGEMMA=1`, `StructuredMedicalReport` renders `result.created_at`, and switching `result.report_id` resets `MedicalCouncilPanel`.
6. **Rebuild Packaged Bundle Check:** Verify `dist/index.mjs` and `/Applications/Cardio Vision AI.app` are rebuilt from the fixed commit and re-verified on live genuine retinal images.
