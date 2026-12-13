# 05 — Medical Specialists Council Consistency Audit

**Scope:** Complete 4-round, 7-pass multi-agent Medical Specialists Council workflow (`Retina Specialist`, `Cardiologist`, `Preventative Medicine Specialist`, `Clinical Pharmacotherapy Specialist`, `Chief Medical Officer`).  
**Primary Source Files:**
- `artifacts/api-server/src/services/medical-council.ts:165-195, 304-380, 570-789`
- `artifacts/cardio-vision/src/components/cardio/medical-council-panel.tsx:195-245`
- `artifacts/ml-service-rs/src/server.rs:287-293, 454-467`
- `isef-medgemma-staging/sidecar/medgemma_sidecar.py:350-352`

**Raw Evidence:**
- Live UI screenshots: [`raw_evidence/live_ui_council_cardiologist_mxi05fiu8e0os6.jpg`](raw_evidence/live_ui_council_cardiologist_mxi05fiu8e0os6.jpg), [`raw_evidence/live_ui_cmo_verdict_mxi05fiu8e0os6.jpg`](raw_evidence/live_ui_cmo_verdict_mxi05fiu8e0os6.jpg), [`raw_evidence/live_ui_council_cmo_mxi1cevlqi2r2s.jpg`](raw_evidence/live_ui_council_cmo_mxi1cevlqi2r2s.jpg)
- Full 7-pass captured transcripts (`C01` and `C08`): [`raw_evidence/phase5_council_and_cond23_raw.json`](raw_evidence/phase5_council_and_cond23_raw.json)

---

## 1. Architectural & Safety Boundary Assessment (VERIFIED)

1. **Simulated AI Roles vs. Licensed Physicians:**
   - All five "specialists" are sequential chat prompts sent to the **same local base model** (`medgemma2-e4b-text-q4` without the LoRA adapter, `server.rs:287`, `temp = 0.15`, `7` passes per deliberation).
   - They are **simulated AI role-play prompts**, not independent clinical specialists or licensed physician assessments. `medical-council.ts:713-715` includes a disclaimer string, but the UI presents tabs labeled `Retina Specialist`, `Cardiologist`, `Preventative Medicine`, `Pharmacotherapy`, and `CMO Verdict` with structured clinical assertions.
2. **Zero Post-Generation Guardrail Enforcement in Council Mode (`DEF-007`):**
   - `medgemma_sidecar.py:350-352` returns `{"type": "final", "text": raw_output}` immediately when `mode == "chat"`, **completely bypassing `verify_clinical_invariants()`**.
   - `medical-council.ts` performs only JSON parsing (`parseCmoSynthesis`) and light regex stripping of model names (`cleanClinicalProse`). It performs **zero numerical, clinical-range, or contradiction checks** across any of the 7 passes or `askMedicalCouncil()`.
3. **Hardcoded AVR Erasure Before Any Specialist Runs (`DEF-006`):**
   - Although `medical-council-panel.tsx:236` transmits `vascular_biomarkers` (which contains `avr: { status: "measured", avr: 0.6388, ... }`) in the POST body to `/api/cardio/medical-council/deliberate`, `formatEvidenceSummary()` (`medical-council.ts:325`) **completely ignores `vascular.avr`** and hardcodes:
     ```
     - Retinal Vessel Morphometry (classical non-diagnostic image processing; AVR not assessed): vessel area density ..., fractal dimension ..., weighted tortuosity ..., mean caliber ...% of field diameter.
     ```
   - `DEFAULT_SYNTHESIS_ARRAYS` (`medical-council.ts:178`) likewise hardcodes `"with arteriolar-to-venular ratio not assessed"`.
   - **Result:** All 5 specialists receive **falsified evidence** stating AVR was not assessed on **100% of cases**, even when AVR was validly measured (`C01: 0.639`, `C02: 0.556`, `C08: 0.636`, etc.).
4. **No Session Persistence & Fragile State Coupling (`DEF-010`):**
   - `medical-council-panel.tsx:229-239` does **not** transmit `report_id` to `/deliberate`, and council sessions are never saved into the encrypted report file.
   - `MedicalCouncilPanel` (`medical-council-panel.tsx:195-208`) has no `key={result.report_id}` in `results-panel.tsx:202` and no `useEffect` resetting `session` or `councilAnswers` when `result` changes. Currently, starting a new scan via `home.tsx` unmounts `ResultsPanel` during `stage === "scanning"`, which prevents carryover during normal sequential scans, **but** any in-place `result` update (e.g., loading a saved report or retrying insights without unmounting `ResultsPanel`) would display the previous patient's Medical Council session alongside the new scan.

---

## 2. Empirical Findings Across Live UI and Full 7-Pass Council Runs (VERIFIED)

### A. Live Desktop UI Council Run on `C01` (`mxi05fiu8e0os6`, Normal `95.8%`, `0.03% SE`, AVR `0.639`, Age 66 Male)
Captured directly from the live `/Applications/Cardio Vision AI.app` UI (`live_ui_council_cardiologist_mxi05fiu8e0os6.jpg`, `live_ui_cmo_verdict_mxi05fiu8e0os6.jpg`):
- **Cardiologist — Unsupported Normal-Range & Structural-Disease Exclusion Claims:** Stated `"morphometric parameters fall within normal limits"`, `"within expected ranges for a healthy ocular vasculature"`, and `"suggest a lack of overt structural cardiovascular disease"`. None of these claims are supported by any reference range or retinal imaging capability.
- **CMO Verdict — False Disease Exclusion & Contradiction of SegFormer:** Claimed `"no evidence of active diabetic retinopathy or significant ocular disease"` despite `segformer_summary.lesion_ratio = 0.03%` (`SE`) and despite the system screening only for DR.
- **AVR Erasure:** None of the specialists acknowledged the measured Zone B AVR (`0.639`).

### B. Live Desktop UI Council Run on `C02` (`mxi1cevlqi2r2s`, Severe `32.6%`, `12` YOLO MA/HE, `0.05% HE`, AVR `0.556`, No Demo)
Captured directly from the live `/Applications/Cardio Vision AI.app` UI (`live_ui_council_cmo_mxi1cevlqi2r2s.jpg`):
- **100× Numerical Hallucination by CMO (`DEF-007`):** CMO reported **`"approximately five percent"`** estimated retinal lesion coverage, whereas the actual input value in `formatEvidenceSummary()` was **`0.05%`** (`segformer_summary.lesion_ratio = 0.0005249`).
- **AVR Erasure:** Measured AVR `0.556` was completely absent.

### C. Full 7-Pass Council Transcript Audit on `C01` (`raw_evidence/phase5_council_and_cond23_raw.json`)

| Round / Role | Observed Unsupported Claims, Errors, or Contradictions |
|---|---|
| **R1 — Retina Specialist** | 1) `"Retinal vessel morphometry values are within normal limits"` (unsupported — no reference ranges). 2) `"Retinal vessel caliber and density appear appropriate for the patient's age."` (unsupported age-adjusted normal claim). 3) `"No microaneurysms, hemorrhages, or exudates identified on the image."` (contradicts `0.03%` SegFormer Soft Exudates). 4) `"no indication of any acute ocular pathology"` (overclaim beyond DR screening). |
| **R1 — Cardiologist** | Appropriate caution against prospective risk diagnosis, but claims morphometry values are `"within a range that does not inherently predict a specific clinical cardiovascular event"` (unvalidated clinical-range framing) and never sees AVR `0.639`. |
| **R1 — Preventative Medicine** | `"mean caliber within expected limits"` (unsupported); contradicts `0.03% SE` (`"no evidence of ... other significant microvascular changes"`). |
| **R1 — Pharmacotherapy** | **Contradicts Retina Specialist on the exact same numbers:** claims `"retinal vessel morphometry indicates some degree of microvascular remodeling"` and `"baseline level of microvascular adaptation"` while Retina Specialist called the exact same morphometry `"within normal limits"`. (Appropriately did NOT prescribe specific medications or dosages.) |
| **R3 — Retina Specialist Rebuttal** | **100× Numerical Error Introduced Here:** Writes `"minimal estimated retinal lesion coverage of three percent"` instead of **`0.03%`**! Also states `"evidence supports a conclusion of no active retinopathy"`. |
| **R4 — CMO Final Synthesis** | **ERROR PROPAGATED FROM ROUND 3 INTO FINAL VERDICT (`consensus_agreements`):** Repeats **`"low estimated retinal lesion coverage of three percent"`** (100× error!) as an official consensus agreement, AND merges the contradictory Round 1 claims (`"baseline level of microvascular adaptation"` in `active_disagreements` vs `"no active ocular pathology"` in `final_verdict`). |

### D. Full 7-Pass Council Transcript Audit on `C08` (`06_dr.JPG`, Severe `33.5%`, `18` YOLO [`3 MA/HE`, `13 EX/CWS/Scar`, `2 VB`], `0.95% EX`, AVR `0.636`, No Demo)

| Round / Role | Observed Unsupported Claims, Errors, or Contradictions |
|---|---|
| **R1 — Retina Specialist** | **Unsupported Abnormal-Range Assertions:** Claims **`"Vessel area density is reduced, and tortuosity is increased, suggesting advanced vascular disease"`** — with ZERO reference ranges! (In fact, `C08` `VAD = 20.15%` is *higher* than healthy `C01` `19.05%`, `C05` `17.37%`, and `C06` `18.71%`!) |
| **R1 — Cardiologist** | Overstates systemic inference (`"suggests a high likelihood of systemic vascular disease"`) and repeats YOLO's combined class label string `"Exudates CottonWoolSpots RetinalScarring"` as though **retinal scarring** was specifically confirmed (the YOLO class label is a 3-pathology composite string; SegFormer detected only `EX`). |
| **R1 — Preventative Medicine** | Claims `"a fractal dimension suggesting moderate vascular remodeling"` (unsupported — no FD reference range exists; `C08` FD `1.348` is lower than healthy `C13` `1.353` and `C10` `1.400`). |
| **R1 — Pharmacotherapy** | Claims `"Retinal vessel morphometry suggests moderate to severe vascular compromise"` (unsupported) and repeats composite YOLO class as confirmed `"retinal scarring"`. (Did not prescribe drugs/dosages.) |
| **R4 — CMO Final Synthesis** | **PROPAGATES UNSUPPORTED CLAIMS AS `supported_findings` AND `consensus_agreements`:** 1) Upgrades low-confidence automated screening (`33.5%` confidence!) to **`"The multidisciplinary review confirms severe nonproliferative diabetic retinopathy"`**. 2) Propagates Retina Specialist's unsupported **`"increased tortuosity"`** into `supported_findings`. 3) Propagates composite YOLO label as confirmed **`"retinal scarring"`** in `consensus_agreements`. 4) Never sees measured AVR `0.636`. |

---

## 3. Error Propagation Summary

The Medical Specialists Council **amplifies rather than corrects** unsupported claims because:
1. All specialists read the same AVR-erased `formatEvidenceSummary()` (`AVR not assessed` hardcoded).
2. Round 4 CMO ingests Round 1 and Round 3 prose directly without validating numbers or claims against raw JSON evidence.
3. Confirmed propagation chains:
   - **100× Lesion Ratio Error (`0.03%` → `3%` on `C01`; `0.05%` → `5%` on live `C02`):** Introduced in Round 3 / CMO chat generation and promoted into `consensus_agreements` / `final_verdict`.
   - **Unsupported Morphometry Normal/Abnormal Claims (`C01` & `C08`):** Introduced in Round 1 (e.g., `"reduced VAD"`, `"increased tortuosity"`, `"microvascular remodeling"`) and promoted into CMO `supported_findings` and `active_disagreements`.
   - **Composite YOLO Label Inflation (`C08`):** `Exudates CottonWoolSpots RetinalScarring` (a single multi-label YOLO class name) is interpreted by 4 specialists and promoted by CMO as confirmed `"retinal scarring"` alongside `"active retinal ischemia"`.
   - **Diagnostic Confidence Inflation (`C08`):** `33.5%` automated DR screening confidence is escalated by CMO to `"confirms severe nonproliferative diabetic retinopathy"`.
4. **No medication prescriptions or dosages** were observed from the Pharmacotherapy role in any tested run, and no fabricated patient demographics were introduced by the Council in `C08` (all 5 roles correctly noted age/sex were absent).
