# 04 — Medical Specialists Council Before/After Evaluation

**Components Modified:**
- [evidence-validator.ts](file:///Users/mohammedalshourati/Projects/CardioVisionAI-Lab/artifacts/api-server/src/services/evidence-validator.ts) (new fail-closed TypeScript validator mirroring `schemas.py`)
- [medical-council.ts](file:///Users/mohammedalshourati/Projects/CardioVisionAI-Lab/artifacts/api-server/src/services/medical-council.ts) (canonical evidence ingestion, per-stage validation, 1-shot retry + deterministic specialty fallback, Simulated AI role labeling)
- [medical-council-panel.tsx](file:///Users/mohammedalshourati/Projects/CardioVisionAI-Lab/artifacts/cardio-vision/src/components/cardio/medical-council-panel.tsx) & [results-panel.tsx](file:///Users/mohammedalshourati/Projects/CardioVisionAI-Lab/artifacts/cardio-vision/src/components/cardio/results-panel.tsx) (`key={result.report_id}`, state reset, `AbortController`, `report_id` binding)

---

## 1. Architectural Changes (DEF-006 & DEF-007 Resolution)

1. **Eliminated Hardcoded Obsolete Statements (`DEF-006`):**
   - Removed literal `(classical non-diagnostic image processing; AVR not assessed)` from `formatEvidenceSummary()` and `"with arteriolar-to-venular ratio not assessed"` from `DEFAULT_SYNTHESIS_ARRAYS`.
   - Every specialist prompt now receives the exact `CanonicalMedicalEvidence` summary including:
     - Measured Knudtson Zone B AVR (`value`, `CRAE`, `CRVE`, qualifying artery/vein counts, Zone B FOV %) OR exact abstention status & reason (`insufficient_zone_b_coverage` / `insufficient_vessels`).
     - Explicit SegFormer unit (`% of image pixels`, e.g., `0.03% of image pixels`) to prevent 100× decimal misreads.
     - Explicit composite YOLO detector semantics (`Exudates CottonWoolSpots RetinalScarring` flagged as unconfirmed multi-pathology candidate class, NOT confirmed `"retinal scarring"`).
2. **Mandatory Per-Stage Fail-Closed Verification (`DEF-007`):**
   - All 5 roles (`Retina Specialist`, `Cardiologist`, `Preventative Medicine`, `Clinical Pharmacotherapy`, `Chief Medical Officer`) and all 4 rounds (Round 1 independent reviews, Round 2 peer inquiries, Round 3 rebuttals, Round 4 CMO synthesis, plus interactive `Ask the Council`) pass through `validateGeneratedMedicalText()`.
   - When any specialist emits an uncorroborated written percentage (`"three percent"` / `"five percent"` for `0.03%` / `0.05%`), unsupported normal/abnormal range claim, fabricated AVR denial/measurement, unsupported diagnosis/prescription, or prospective 10-year risk estimate:
     1. The stage runs **1 corrective retry** citing the exact violation codes.
     2. If attempt 2 still violates any invariant, the stage is quarantined and replaced by an **explicitly labeled deterministic specialty fallback** grounded strictly in `canonical_evidence.v1`.
     3. No unvalidated text can propagate to Round 3 rebuttals, Round 4 CMO synthesis, or the UI.
3. **Explicit Simulated AI Disclosure:**
   - Every role title carries `(Simulated AI)` metadata, responses set `is_simulated_ai_council: true`, and the UI footer displays: *"The Multidisciplinary Clinical Case Review consists strictly of simulated AI specialist roles powered by on-device MedGemma 2 — NOT licensed physicians. All findings require independent in-person evaluation by a qualified clinician."*

---

## 2. Before vs. After Comparison

| Evaluation Dimension | Before Recovery (`6c04903`) | After Recovery (Live Installed App + Node Integration Suite) |
|---|---|---|
| **AVR Evidence Passed to 5 Specialists (`DEF-006`)** | Hardcoded `"AVR not assessed"` on 100% of cases | Exact `Knudtson Zone B AVR: 0.639 (CRAE 11.17 px, CRVE 17.49 px, 7 arteries / 9 veins)` on `C01`; exact abstention reason on abstained cases |
| **100× Written Percentage Hallucination (`DEF-007`)** | Reproduced live twice: `"approximately five percent"` (`C02`, `0.05%`) and `"three percent"` (`C01`, `0.03%`) promoted into CMO `consensus_agreements` | **Caught & quarantined live** on installed-app `C01` (`session_id: council_0b2fccf65345`): `r1_internist_attempt1` & `attempt2` flagged `["uncorroborated_written_percentage"]` → quarantined before Round 3/CMO |
| **Per-Stage Post-Generation Verification** | **0/7** passes validated (`mode="chat"` skipped verifier completely) | **8/8** passes validated (`validation_audit` logged per session) |
| **Unsupported `"within normal limits"` / `"no overt CVD"`** | Present across Retina, Cardiologist, Internist, and CMO | **0** unvalidated normality/exclusion claims in CMO verdict (`installed_app_c01_council_verdict.jpg`) |
| **Session Traceability (`DEF-010`)** | `report_id` omitted from `/deliberate`; no state reset on `result` change | Bound to `report_id` (`mxi3vpj2t4buut`) + `canonical_hash` (`b0c588f4...`); `key={result.report_id}` + `AbortController` |
| **Simulated AI vs. Physician Disclosure** | Ambiguous clinical board framing | Explicit `is_simulated_ai_council: true` + prominent UI disclaimer |

---

## 3. Live Installed-App Council Verification Evidence (`C01`, `mxi3vpj2t4buut`)

Executed end-to-end inside `/Applications/Cardio Vision AI.app` on `test_imgs/001.jpg` (Age 66, Male, measured AVR `0.639`):
- **Session ID:** `council_0b2fccf65345` · **Report ID:** `mxi3vpj2t4buut` · **Duration:** `59,474 ms` (single warm MLX worker, zero dual-model memory overlap)
- **Live `validation_audit` Telemetry** (from `raw_evidence/installed_app_runtime_log_excerpt.txt`):
  - `passes_validated: 8`
  - `ai_passes_accepted: 6`
  - `retries_triggered: 1`
  - `fallbacks_triggered: 1`
  - `violations_caught`: `[{"stage":"r1_internist_attempt1","violations":["uncorroborated_written_percentage"]},{"stage":"r1_internist_attempt2","violations":["uncorroborated_written_percentage"]}]`
- **Verified Live CMO Consensus on Screen** (`raw_evidence/installed_app_c01_council_verdict.jpg`):
  - *"Retinal vessel morphometry parameters, including Knudtson Zone B AVR of 0.639, are present but lack validated clinical reference ranges."*
  - *"The presence of specific research cohort signals regarding cardiovascular disease association does not equate to a confirmed clinical diagnosis for this individual."*
  - *"The absence of current clinical data prevents any definitive determination of the patient's actual cardiovascular status."*

Automated Node integration verification (`artifacts/api-server/tests/medical-integrity.test.mjs`) additionally confirms deterministic rejection of `"three percent"` written-out 100× errors, `"within normal limits"`, and `"AVR not assessed"` across all Council stages.
