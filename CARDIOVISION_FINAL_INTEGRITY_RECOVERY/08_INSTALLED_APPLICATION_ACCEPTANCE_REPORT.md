# 08 — Installed Application Acceptance Report

**Installed Application:** `/Applications/Cardio Vision AI.app` (`v2.0.0`, arm64 Tauri v2 desktop bundle)  
**Final DMG Installer:** `artifacts/cardio-vision/src-tauri/target/aarch64-apple-darwin/release/bundle/dmg/CardioVisionAI-2.0.0-arm64.dmg` (`1.5 GiB`, SHA-256 `6828190725ee2ca1335185445ffb5881e993fd0afad0ea171c4cd9c82d878a9e`)  
**Pre-Recovery Backup:** `/Users/mohammedalshourati/Backups/CardioVisionAI-v2.0.0-pre-recovery/Cardio Vision AI.app` (verified intact)  
**SHA-256 Manifest:** `CARDIOVISION_FINAL_INTEGRITY_RECOVERY/SHA256_ARTIFACT_MANIFEST.json` (`15` hashed release artifacts)

---

## 1. Build, Code Signing & Bundle Integrity Verification

- **Rust Native Inference Server (`cardiovision-server`):** Rebuilt `--release` (`4,886,640 bytes`, SHA-256 `14c85737df26c2e3...`, 0 warnings).
- **API Gateway (`dist/index.mjs`) & Vite Frontend (`frontend-build/`):** Rebuilt cleanly (`4.2 MB` bundle, `2.22 s` Vite build, zero TypeScript errors).
- **Bundle Verification (`verify-tauri-bundle.mjs`):** **PASSED** — `1,702.9 MiB` signed `.app`, **26/26** Core ML model and metadata SHA-256 checksums verified.
- **Code Signing (`codesign --verify --deep --strict`):** **VALID** — bottom-up signed with `Apple Development: mhmd92.1@icloud.com (62358XU6P9)` both in build staging and after installation to `/Applications/Cardio Vision AI.app`.
- **English-Only Verification:** Frontend `language-context.tsx` locked exclusively to `"en"`, Arabic language toggle absent from UI, all API routes/prompts/council/errors/disclaimers/reports exclusively in English.

---

## 2. Live Installed-App Acceptance Runs (Real End-to-End Execution)

All tests executed against the live installed `/Applications/Cardio Vision AI.app` (`PID 52990`, `cardio-node PID 53071`, `cardiovision-server PID 53073`) with zero cloud LLM APIs:

| Live Run | Report ID | Input Image & Demographics | Observed Live Installed-App Behavior | Saved Evidence |
|---|---|---|---|---|
| **Run 1 (Cold Abstained AVR)** | `mxi3ll4e53bco4` | `C12` (`tight_crop_shadow_184x187.png`, Age 66 M) | `provider: local.medgemma2-e4b-text-q4`, `fallback_used: false`, `load_ms: 4307`, `prompt_tokens: 893` (`lvl=0`), `native_json_fsm`. UI displayed `Source: Verified On-Device MedGemma Synthesis`, accurate abstained Zone B AVR (`65.7% < 90%`), exact calibrated CVD branches (`49.1/35.5/16.5%`), zero normal-range claims. | `raw_evidence/installed_app_c12_abstained_report.json`, `raw_evidence/installed_app_c12_abstained_report.jpg` |
| **Run 2 (Warm Worker Reuse)** | `mxi3nkaf6c6kpg` | Consecutive scan on `C12` | Confirmed warm worker reuse **`load_ms: 0`**, `fallback_used: false`, `total_ms: 17011.8`, `peak_mlx_memory_bytes: 4.91 GB`. | `raw_evidence/installed_app_runtime_log_excerpt.txt` |
| **Run 3 (Triggering Demo Case `C01` — Measured AVR `0.639`)** | `mxi3vpj2t4buut` | `test_imgs/001.jpg` (Age 66 M, **Measured AVR `0.639`**) | MedGemma draft attempted `"within ... limits"` + `"no acute ocular pathology"` (`867` prompt tokens, `compaction_level: 0`). Fail-closed guardrail **caught both violations live**, logged full `violations[]` + `canonical_hash`, blocked unverified prose, and transparently displayed `Source: Deterministic Evidence Summary (Fallback)` with **`Knudtson Zone B AVR measured at 0.639 (CRAE 11.17 px, CRVE 17.49 px; 7 arteries / 9 veins; no validated clinical reference range supplied)`** and exact `47.6% / 36.4% / 16.7%` calibrated fusion. | `raw_evidence/installed_app_c01_report.json`, `raw_evidence/installed_app_c01_avr_and_report.jpg` |
| **Run 4 (Live Medical Specialists Council on `C01`)** | `council_0b2fccf65345` (bound to `mxi3vpj2t4buut`) | `C01` (`canonical_hash: b0c588f4...`) | `59,474 ms`, single warm MLX chat worker (`PID 54306`). `validation_audit`: `passes_validated: 8`, `ai_passes_accepted: 6`, `retries_triggered: 1`, `fallbacks_triggered: 1`. **Caught live 100× written-percentage hallucination (`uncorroborated_written_percentage`) on `r1_internist` twice and quarantined it.** CMO Executive Verdict accurately cited **`Knudtson Zone B AVR of 0.639`** lacking validated reference ranges, rejected confirmed CVD diagnosis, and displayed explicit Simulated AI disclaimer. | `raw_evidence/installed_app_c01_council_verdict.jpg`, `raw_evidence/installed_app_runtime_log_excerpt.txt` |

---

## 3. Startup, Persistence, Offline Operation & Clean Shutdown

- **Clean Startup:** `health_ready_ms = 4,731 ms`, `avr_load+warmup = 631 ms`, `window_created_ms = 5,626 ms`.
- **Encrypted Persistence & Timestamp Integrity:** Reports persisted as AES-256-GCM encrypted files under `~/Library/Application Support/Cardio Vision AI/reports/<report_id>.json` with exact `created_at` (`Date: December 11, 2026`), `canonical_evidence`, and `report_provenance`.
- **Offline Operation:** Zero remote LLM calls; 100% of imaging inference, MedGemma reporting, and Medical Council deliberation executed locally on Apple Silicon M5.
- **Session Isolation:** Switching from `C12` (`mxi3s2hnj6cot4`) via `New Scan` to `C01` (`mxi3vpj2t4buut`) cleanly cleared prior report and council state and bound the subsequent council session (`council_0b2fccf65345`) to `mxi3vpj2t4buut`.
- **Clean Shutdown:** Graceful quit via macOS AppleEvent (`tell application "Cardio Vision AI" to quit`) terminated `cardio-vision-tauri`, `cardio-node`, `cardiovision-server`, and `medgemma_sidecar.py` cleanly (`ZERO_RESIDUAL_PROCESSES`).
