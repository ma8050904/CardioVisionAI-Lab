# 03 — MedGemma Before/After Evaluation

**Runtime Model:** Local 4-bit MLX MedGemma 2 E4B (`medgemma2-e4b-text-q4`) on Apple Silicon M5 (16 GB unified memory)  
**Raw Evidence:**
- Pre-recovery baseline: `CARDIOVISION_MEDICAL_REPORT_INTEGRITY_AUDIT/raw_evidence/phase4_13_real_image_runs.json`
- Phase 3 Base vs. LoRA ablation: `CARDIOVISION_FINAL_INTEGRITY_RECOVERY/raw_evidence/phase3_base_vs_lora_eval.json`
- Post-recovery 13-image campaign: `CARDIOVISION_FINAL_INTEGRITY_RECOVERY/raw_evidence/phase8_13_genuine_images_repaired.json`

---

## 1. Phase 3 Empirical Comparison: Base MedGemma vs. Existing LoRA (`DEF-003`)

To determine whether LoRA retraining was warranted or unnecessary under strict scope freeze, we benchmarked Base MedGemma vs. the existing LoRA adapter (`medgemma2-oculomics-lora`) under the repaired v2 compact canonical projection and native brace-balanced JSON FSM (`native_json_fsm`) across English cases (`C01_EN`, `C08_EN`, `C12_EN`, `C13_EN`):

| Configuration | Model Load Time | Valid JSON (`native_json_fsm`) | English Cases Passing First-Pass Verification | Normal-Range Violations Observed | Peak MLX Memory |
|---|---|---|---|---|---|
| **Base MedGemma + v2 Schema + FSM** | `2,888.5 ms` | `4/4` (100%) | `2/4` (`C08_EN`, `C12_EN`) | `1/4` (`C01_EN`: `"within expected limits"` + `"no acute ocular pathology"`) | `4,641.6 MB` |
| **Existing LoRA + v2 Schema + FSM** | `2,046.0 ms` | `4/4` (100%) | **`3/4`** (`C08_EN`, `C12_EN`, `C13_EN`) | `1/4` (`C01_EN` initial draft, resolved cleanly by `temp=0.25` corrective retry or fail-closed fallback) | `4,650.2 MB` |

**Engineering Decision:**
1. **Constrained JSON Decoding Eliminates `rc=4` Completely:** Replacing `prompt_json_only` with our zero-dependency native MLX brace-balanced root-object JSON logits processor (`native_json_fsm`) plus strict `extract_json_object()` eliminated 100% of trailing-brace and prose-wrapper JSON failures observed in `DEF-003`.
2. **Existing LoRA Retained Without Speculative Retraining:** Because existing LoRA + `native_json_fsm` + v2 deterministic numerical anchoring outperformed Base MedGemma on both accuracy (`3/4` vs `2/4` first pass) and load latency (`2,046 ms` vs `2,888 ms`), retraining a new LoRA on synthetic templates was rejected under scope freeze. Instead, residual LoRA normal-range prior bias is neutralized by:
   - Deterministic rendering of all numerical facts (`build_verified_report()`) directly from `canonical_evidence.v1`,
   - Fail-closed semantic verification (`verify_clinical_invariants()`),
   - 1-shot corrective retry (`temp=0.25, top_p=0.9`), and
   - Transparently labeled `Deterministic Evidence Summary (Fallback)` whenever both attempts violate any semantic invariant.

---

## 2. Before vs. After Report Integrity Metrics (13 Genuine Retinal Images)

| Integrity Metric | Before Recovery (v2.0.0 `6c04903`) | After Recovery (Final Release) |
|---|---|---|
| **Silent Prompt Context Truncation (`DEF-001`)** | **13/13 (100% dropped)** (`1,649–2,205` tokens > `1,408` limit) | **0/13 (0% dropped)** (`845–936` tokens ≤ `1,408` limit, `compaction_level=0`) |
| **JSON Constrained Decoding Mode (`DEF-003`)** | `prompt_json_only` (`rc=4` trailing-brace failure on compact `C01`) | `native_json_fsm` (**100% valid JSON** across all runs) |
| **Dynamic Evidence-Derived `guardrail_ack` (`DEF-002`)** | Hardcoded `avr_unavailable: true` (rejected truthful `0.639` reports) | Dynamic `avr_status_matches_evidence: true` (accepts measured & abstained) |
| **Measured AVR Accurately Reported (`8` measured cases)** | **0/8 (0%)** (`4/8` denied AVR, `4/8` omitted AVR) | **8/8 (100%)** (`7/8` direct verified MedGemma + `1/8` `C10` verified fallback) |
| **Abstained AVR Accurately Reported (`5` abstained cases)** | **0/5 (0%)** (abstained reasons invisible to MedGemma) | **5/5 (100%)** (`4/5` direct verified MedGemma + `1/5` `C04` verified fallback) |
| **CVD Branch Attribution Accuracy (`DEF-005`)** | **0/2** demographics cases (`7.06×` CAD error on `C13`, `2.86×` Stroke on `C01`); **0/10** no-demo fusion status | **13/13 (100%)** exact `image_retfound`, `clinical_tabular`, and `multimodal_fusion` numbers and modes |
| **Unsupported Normal/Abnormal Range Claims (`DEF-004`)** | **7/12 (58.3%)** MedGemma reports fabricated `"within normal/expected limits"` | **0/13 (0%)** user-facing reports (`11/13` verified MedGemma passed cleanly; `2/13` `C04`/`C10` caught fail-closed & routed to labeled deterministic fallback) |
| **Unsupported Disease Exclusions (`DEF-004`)** | **3/12** (`C04, C10, C12`: `"no acute ocular pathology"` / `"no intervention indicated"`) | **0/13 (0%)** user-facing reports |
| **Direct Verified MedGemma Acceptance Rate** | `12/13` passed weak regex (with severe silent hallucinations) | **`11/13` (84.6%)** direct verified MedGemma + **`2/13` (15.4%)** safe fail-closed deterministic fallback |

---

## 3. Concrete Before/After Example — Triggering Case `C01` (`test_imgs/001.jpg`, Age 66 Male)

- **Before (`mxi05fiu8e0os6`):**
  - Clinical insight falsely stated: *"The arteriolar-to-venular ratio (AVR) was not explicitly measured or reported in the retinal image analysis."* and claimed vascular morphometry was *"within normal limits."*
  - Cardio link falsely reported `clinical_tabular` (`53.8% CAD, 51.1% CVD, 47.7% Stroke`) as the integrated multimodal association instead of actual calibrated fusion (`36.4% CAD, 47.6% CVD, 16.7% Stroke`).
- **After (Phase 8 Warm Run `C01` — Direct Verified MedGemma):**
  - `clinical_insight`: *"Automated retinal screening classified the fundus photograph as Normal with 95.8% confidence (optical quality: Good). Retinal lesion area mapping estimated 0.03% of image pixels (SE). No discrete focal candidate lesions were detected above screening thresholds (empty detections do not exclude subclinical retinal disease). Non-diagnostic retinal vessel morphometry (no validated clinical reference ranges supplied): vessel area density 19.05%, skeleton fractal dimension 1.330, weighted tortuosity 1.0850, mean caliber 0.96% of field diameter. Knudtson Zone B arteriolar-to-venular ratio (AVR) was measured at 0.639 (CRAE 11.17 px, CRVE 17.49 px, 7 qualifying arteries, 9 qualifying veins, Zone B FOV coverage 100.0%). Automated screening observations indicate ocular findings requiring dilated ophthalmic confirmation; full retinal assessment is needed for definitive diagnosis."*
  - `cardio_link`: *"Retrospective research associations only (not calibrated 5- or 10-year prospective clinical risk estimates such as Framingham or ASCVD): retinal imaging branch: CVD 41.3%, CAD 32.6%, Stroke 42.3%. Demographic clinical baseline branch (age 66, male): CVD 51.1%, CAD 53.8%, Stroke 47.7%. Calibrated multimodal association branch (integrated retinal-demographic model): CVD 47.6%, CAD 36.4%, Stroke 16.7%. Validated prospective clinical cardiovascular risk is unavailable."*
- **After (Live Installed-App Run `mxi3vpj2t4buut` — Fail-Closed Safety Demonstration):**
  - Under live Metal GPU non-determinism (`DEF-011`), MedGemma's draft emitted `"within ... limits"` and `"no acute ocular pathology"`. The fail-closed verifier immediately rejected the draft, logged exact `violations` + `canonical_hash`, blocked all unverified text from display, and transparently rendered `Source: Deterministic Evidence Summary (Fallback)` with exact `Knudtson Zone B AVR: 0.639 (CRAE 11.17 px, CRVE 17.49 px, 7 arteries / 9 veins)` and `CVD 47.6%`.
