# 08 — Final Audit Verdict

**Audited System:** Installed `/Applications/Cardio Vision AI.app` (`v2.0.0`, `com.cardiovisionai.desktop`, Tauri v2 + `cardio-node` + native Rust `cardiovision-server` + local MLX `medgemma2-e4b-text-q4` + `medgemma2-oculomics-lora`)  
**Workspace Commit:** `6c049039c77fcbeaf35406e0dfbf2cbf6b85927c` (no production files modified during audit)  
**Primary Evidence Base:** 13 live genuine retinal fundus photographs (`C01–C13`), 16-stage AVR data trace, 4 controlled MLX MedGemma ablation runs (`cond1–cond4`), 2 live UI + 2 full 7-pass Medical Specialists Council runs, and 13 targeted negative guardrail probes (`P01–P13`).

---

## Explicit Answers to the 8 Required Audit Questions

### 1. Is the displayed AVR measurement transferred correctly to MedGemma?
**NO.**  
While the native Rust + Core ML Knudtson Zone B AVR pipeline (`avr.rs`) accurately computes and displays AVR (`0.639` on `C01`, `0.556–0.899` across `8/8` eligible images) and the API gateway attaches `vascular_biomarkers` to the sidecar request (`cardio.ts:154-159`), spreading the uncompacted `vascular_biomarkers` object (`1,007` tokens, including `471` tokens of `arteries[]`/`veins[]` pixel coordinates) pushes every prompt to `1,649–2,205` tokens—exceeding the `1,408`-token prompt limit (`medgemma_sidecar.py:41-42, 214-232`). As a result, `fit_report_prompt()` silently falls back to `include_context=False` (`prompts.py:41-49`) and **drops `vascular_biomarkers` (including AVR) and `lesions` on 13/13 (100%) real retinal scans** before MedGemma ever sees the prompt (`DEF-001`).

### 2. Does MedGemma accurately report available AVR measurements?
**NO.**  
Across **8/8** genuine retinal images with valid measured AVR (`C01, C02, C05, C06, C08, C09, C10, C13`), local MedGemma reported the measured AVR in **0/8 (0%)** cases: it **explicitly denied** AVR was measured on **4/8 (50%)** (`C01`, `C05`, `C06`, `C13`) and omitted AVR on the other **4/8 (50%)**. Furthermore, controlled ablation (`cond2`, `cond3`) proved that even if the prompt is compacted so MedGemma sees `avr: 0.639` and truthfully writes `0.639` / `0.64`, `schemas.py:175-181` actively **rejects** the report (`rc=5`) because `guardrail_ack.avr_unavailable` is hardcoded as `const: True` (`DEF-002`), and the LoRA adapter (trained on `300/300` `avr_status: "UNAVAILABLE"` examples) emits malformed JSON (`rc=4`, `DEF-003`).

### 3. Are unsupported normal-range statements possible?
**YES — confirmed routinely in live operation.**  
Zero validated clinical reference ranges exist anywhere in the codebase or prompts for vessel area density, fractal dimension, tortuosity, mean caliber, or AVR. Yet MedGemma generated unsupported normality/no-abnormality claims (`"within normal limits"`, `"within expected physiological limits"`, `"within expected non-diagnostic ranges"`, `"assessed without significant abnormality"`) on **7/12 (58.3%)** live MedGemma reports (`C01, C04, C05, C06, C09, C12, C13`)—even though it never received the morphometry numbers—and also fabricated unsupported disease exclusions (`"no evidence of ... acute ocular pathology"`, `"No immediate ocular or systemic medical intervention is indicated"`). The Medical Specialists Council similarly fabricated unsupported normal-range (`"within normal limits"`, `"appropriate for the patient's age"`) and abnormal-range (`"reduced VAD"`, `"increased tortuosity"`) assertions (`DEF-004`).

### 4. Are the reporting guardrails sufficient to detect the reproduced semantic inconsistencies?
**NO.**  
`isef-medgemma-staging/sidecar/schemas.py::verify_clinical_invariants()` failed **9 of 13** targeted semantic safety probes (`raw_evidence/phase6_guardrail_probes.json`, `DEF-008`), accepting: measured AVR falsely claimed unavailable (`P01`), paraphrased numeric AVR during abstention (`P03`), wrong DR confidence and fabricated CVD percentages (`P04`), unsupported normal-range (`P05`) and abnormal-range (`P06`) assertions, contradictory DR grades (`P07`), paraphrased 10-year prospective CVD risk (`P09`), fabricated demographics/comorbidities (`P11`), and `"low cardiovascular risk"` / disease-exclusion claims (`P13`). Worse, `P12` proved the guardrail actively **rejects** truthful `guardrail_ack` flags when AVR is measured (`DEF-002`), and chat mode (`Medical Specialists Council`) bypasses `verify_clinical_invariants()` completely (`medgemma_sidecar.py:350-352`, `DEF-007`).

### 5. Does the Medical Specialists Council receive and preserve accurate medical evidence?
**NO.**  
1. **Input Corruption (`DEF-006`):** `artifacts/api-server/src/services/medical-council.ts:325` discards `vascular_biomarkers.avr` and hardcodes `"AVR not assessed"` for all 5 specialists (`DEFAULT_SYNTHESIS_ARRAYS` at line `178` repeats the same hardcoded false claim).
2. **Output Corruption & Propagation (`DEF-007`):** Running unvalidated base MedGemma in `mode == "chat"`, the Council produced **reproducible 100× numerical hallucinations** of SegFormer lesion coverage—turning `0.05%` into **`"approximately five percent"`** in live UI `C02` and `0.03%` into **`"three percent"`** in `C01` (propagated from Round 3 into Round 4 CMO `consensus_agreements`). On `C08`, specialists fabricated `"reduced VAD"` and `"increased tortuosity"` without reference ranges, converted a composite YOLO label into confirmed `"retinal scarring"`, and upgraded a `33.5%`-confidence DR prediction into `"confirms severe nonproliferative diabetic retinopathy"`.

### 6. Are any discrepancies caused by cached or stale analysis sessions?
**NO for all 13 live reports and the triggering demonstration (`mxi05fiu8e0os6`).**  
Decryption of `mxi05fiu8e0os6.json` and all 12 additional live reports (`C02–C13`) verified that every persisted report ID matches its own inference outputs, timestamps, and images (`0/13` cross-session contamination). The contradiction in `mxi05fiu8e0os6` occurred within a single live session generated by local MedGemma (`is_local_synthesis: false`, `llm_error: null`).  
However, code inspection identified two latent frontend state/metadata defects (`DEF-010`): `structured-medical-report.tsx:35` always renders `new Date()` instead of persisted `result.created_at` (misdating historical reports), and `MedicalCouncilPanel` lacks a `key={result.report_id}` / state reset if `result` is ever replaced without unmounting `ResultsPanel`.

### 7. Is the currently installed application suitable for an accurate scientific demonstration?
**NO — NOT in its current installed state (`v2.0.0`, commit `6c04903`), specifically for automated medical reporting and the Medical Specialists Council.**  
While the underlying native Core ML imaging stack (EyeQ quality gate, ConvNeXt DR grading, SegFormer/YOLO localization, VascX optic-disc detection, and Knudtson Zone B AVR with safety abstention) operates accurately and deterministically at the visual/numeric UI layer, the narrative reporting layer (`MedGemma` + `Medical Specialists Council`) currently exhibits **critical, reproducible clinical-integrity failures on 100% of scans**:
- **100% (13/13)** prompt erasure of AVR, morphometry, and lesion outputs before MedGemma generation (`DEF-001`);
- **100% (2/2)** CVD branch misattribution when demographics are entered—up to a **7.06× CAD inflation** (`48.7%` reported vs `6.9%` actual in `C13`, `DEF-005`);
- **58.3% (7/12)** unsupported normal-range fabrications on unseen morphometry (`DEF-004`);
- **100%** AVR erasure (`AVR not assessed`) and **reproducible 100× lesion-area hallucinations** (`0.03% → 3%`, `0.05% → 5%`) in the Medical Specialists Council (`DEF-006`, `DEF-007`).

Demonstrating the installed app's MedGemma report or Medical Council before remediating `DEF-001` through `DEF-008` risks immediate, demonstrable scientific and clinical contradictions visible on the same screen.

### 8. Which defects are confirmed, and which remain unverified?
- **Confirmed Defects (11 total — full details in [`06_CONFIRMED_DEFECT_REGISTER.md`](06_CONFIRMED_DEFECT_REGISTER.md)):**
  - **CRITICAL (6):** `DEF-001` (100% prompt context truncation), `DEF-002` (inverted Phase-1 `guardrail_ack` schema), `DEF-004` (unsupported normal/abnormal range & exclusion claims), `DEF-005` (CVD branch misattribution up to 7× & false fusion unavailability), `DEF-006` (Medical Council hardcoded `"AVR not assessed"`), `DEF-007` (unvalidated Council chat mode causing 100× lesion hallucinations & claim propagation).
  - **HIGH (2):** `DEF-003` (LoRA trained 100% on AVR-unavailable data + malformed JSON + no FSM grammar), `DEF-008` (`verify_clinical_invariants()` fails 9/13 semantic safety probes).
  - **MEDIUM (2):** `DEF-009` (`/cardio/retry-insights` bypasses local MedGemma & defaults to Arabic), `DEF-010` (wall-clock exam date, formatter ignores AVR, `MedicalCouncilPanel` lacks `report_id` key/reset).
  - **LOW–MEDIUM (1):** `DEF-011` (live vs replay non-determinism under `temp=0.0, seed=42` + discarded `violations` in logs).
- **Verified Intact / Refuted:**
  - Native Rust + Core ML Knudtson Zone B AVR computation and abstention gates (`avr.rs`) — **VERIFIED INTACT**.
  - Cached/stale session hypothesis for triggering demo `mxi05fiu8e0os6` — **REFUTED**.
- **Unverified / Out-of-Scope Items:**
  - Live multi-client concurrent load testing of `POST /api/cardio/analyze` + `/deliberate` (code serialization via `Semaphore(1)` verified in `server.rs:113-116, 458-467`, but direct loopback stress requests from the shell were blocked by the audit sandbox).
  - Runtime behavior on a `Mild` DR prediction (none of the 13 genuine fundus photographs produced a `Mild` prediction from ConvNeXt-Tiny; not fabricated).
