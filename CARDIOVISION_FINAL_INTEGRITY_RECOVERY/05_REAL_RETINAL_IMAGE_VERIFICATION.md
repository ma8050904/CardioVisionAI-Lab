# 05 — Real Retinal Image Verification (13 Genuine Fundus Photographs)

**Scope:** Replay of all **13 genuine, authorized retinal fundus photographs** (`C01–C13`) from the original audit (`CARDIOVISION_MEDICAL_REPORT_INTEGRITY_AUDIT/03_REAL_RETINAL_IMAGE_TEST_RESULTS.md`) through the repaired `canonical_evidence.v1` + `native_json_fsm` + fail-closed English-only reporting pipeline, plus live GUI verification inside the rebuilt `/Applications/Cardio Vision AI.app`.  
**Synthetic Images Used for Primary Evaluation:** **0** (all 13 cases are authentic public/project fundus photographs).  
**Raw Evidence:** `CARDIOVISION_FINAL_INTEGRITY_RECOVERY/raw_evidence/phase8_13_genuine_images_repaired.json`, `installed_app_c12_abstained_report.json`, `installed_app_c01_report.json`.

---

## 1. Per-Image Verification Matrix (`C01–C13`, English-Only Final Pipeline)

| Case | Genuine Fundus Image | Demographics | AVR Ground Truth (`avr.rs`) | Prompt Tokens (Limit `1,408`) | Context Drop | Outcome (`MedGemma` vs `Fail-Closed Fallback`) | Final User-Facing AVR Fidelity | Final CVD Branch Fidelity | Unsupported Normal/Exclusion Claims | Warm Wall Time |
|---|---|---|---|---|---|---|---|---|---|---|
| **C01** | `test_imgs/001.jpg` | Age 66 M | **Measured `0.639`** (`7A/9V`, 100% FOV) | `860` (`lvl=0`) | No | **Verified MedGemma** (after 1 retry) | **PASS** (`0.639`) | **PASS** (`47.6/36.4/16.7%`) | **0** | `13,310.6 ms` |
| **C02** | `test_imgs/moderate_retina_1753_3.png` | None | **Measured `0.556`** | `874` (`lvl=0`) | No | **Verified MedGemma** | **PASS** (`0.556`) | **PASS** (`no_demographics`) | **0** | `6,838.6 ms` |
| **C03** | `test_imgs/retina.jpg` | None | **Abstained** (`insufficient_vessels`) | `870` (`lvl=0`) | No | **Verified MedGemma** | **PASS** (abstained) | **PASS** (`no_demographics`) | **0** | `7,138.4 ms` |
| **C04** | `NEI_EDA06_normal.jpg` | None | **Abstained** (`insufficient_vessels`) | `869` (`lvl=0`) | No | **Fail-Closed Fallback** (caught `"no acute ocular pathology"`) | **PASS** (abstained via fallback) | **PASS** (exact via fallback) | **0** | `14,328.6 ms` |
| **C05** | `datasets/hrf/01_h.jpg` | None | **Measured `0.899`** | `863` (`lvl=0`) | No | **Verified MedGemma** | **PASS** (`0.899`) | **PASS** (`no_demographics`) | **0** | `7,055.7 ms` |
| **C06** | `datasets/hrf/02_h.jpg` | None | **Measured `0.737`** | `863` (`lvl=0`) | No | **Verified MedGemma** | **PASS** (`0.737`) | **PASS** (`no_demographics`) | **0** | `6,736.6 ms` |
| **C07** | `datasets/hrf/01_dr.JPG` | None | **Abstained** (`insufficient_vessels`) | `891` (`lvl=0`) | No | **Verified MedGemma** | **PASS** (abstained) | **PASS** (`no_demographics`) | **0** | `6,510.7 ms` |
| **C08** | `datasets/hrf/06_dr.JPG` | None | **Measured `0.636`** | `913` (`lvl=0`) | No | **Verified MedGemma** | **PASS** (`0.636`) | **PASS** (`no_demographics`) | **0** | `6,160.8 ms` |
| **C09** | `datasets/hrf/01_g.jpg` | None | **Measured `0.781`** | `865` (`lvl=0`) | No | **Verified MedGemma** | **PASS** (`0.781`) | **PASS** (`no_demographics`) | **0** | `6,560.5 ms` |
| **C10** | `retina_poster.jpg` | None | **Measured `0.873`** | `845` (`lvl=0`) | No | **Fail-Closed Fallback** (caught `"within expected limits"` + `"no acute ocular pathology"`) | **PASS** (`0.873` via fallback) | **PASS** (exact via fallback) | **0** | `12,929.1 ms` |
| **C11** | `datasets/hrf/02_dr.JPG` | None | **Abstained** (`insufficient_vessels`) | `936` (`lvl=0`) | No | **Verified MedGemma** | **PASS** (abstained) | **PASS** (`no_demographics`) | **0** | `7,585.1 ms` |
| **C12** | `tight_crop_shadow_184x187.png` | None | **Abstained** (`insufficient_zone_b_coverage`, `65.7% < 90%`) | `873` (`lvl=0`) | No | **Verified MedGemma** | **PASS** (abstained `65.7%`) | **PASS** (`no_demographics`) | **0** | `8,469.3 ms` |
| **C13** | `datasets/hrf/03_h.jpg` | Age 54 F | **Measured `0.694`** | `876` (`lvl=0`) | No | **Verified MedGemma** | **PASS** (`0.694`) | **PASS** (`17.0/6.9/10.5%`) | **0** | `7,558.1 ms` |

---

## 2. Aggregate Verification Outcomes

- **Zero Silent Evidence Loss (`DEF-001`):** **13/13 (100%)** fit comfortably within the `1,408`-token prompt budget (`845–936` tokens, `compaction_level=0`, `native_json_fsm`).
- **Direct Verified Local MedGemma Acceptance:** **11/13 (84.6%)** passed all semantic, numeric, and structural invariants directly (`C01, C02, C03, C05, C06, C07, C08, C09, C11, C12, C13`).
- **Safe Fail-Closed Quarantine:** **2/13 (15.4%)** (`C04`, `C10`) attempted unsupported normal-range or disease-exclusion claims on both initial and retry passes; both were blocked prior to output and routed cleanly to the explicitly labeled deterministic evidence summary.
- **End-to-End User-Facing Integrity:** **13/13 (100%)** accurate AVR reporting (all 8 measured + all 5 abstained), **13/13 (100%)** exact CVD branch attribution, **0/13** 100× lesion coverage errors, **0/13** unsupported normal-range or disease-exclusion assertions.

---

## 3. Honest Disclosure of Unavailable Categories

- **`Mild` Diabetic Retinopathy Grade:** None of the 13 genuine test photographs were classified as `Mild` DR by ConvNeXt-Tiny (`Normal` ×7, `Moderate` ×2, `Severe` ×2, `Proliferative` ×1). `Mild` DR invariants were verified via unit/regression fixtures (`test_semantic_safety_probes.py`), while live real-image coverage of `Mild` remains unavailable in the current local dataset.
- **Arabic Language Reporting:** Intentionally retired under the **Final Language Requirement — English Only** directive; all 13 verification runs and installed-app acceptance runs are exclusively in English.
