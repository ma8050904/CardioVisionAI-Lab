# 01 — Active Runtime Verification

**Audit Scope:** Installed desktop application `/Applications/Cardio Vision AI.app` and workspace `/Users/mohammedalshourati/Projects/CardioVisionAI-Lab`  
**Audit Mode:** Read-only runtime and source-code inspection (no production files modified)  
**Verification Date:** 2026-12-10  
**Raw Evidence:** [`raw_evidence/phase1_runtime_inventory.json`](raw_evidence/phase1_runtime_inventory.json)

---

## 1. Installed Application Identity (VERIFIED)

| Field | Verified Value |
|---|---|
| Bundle Path | `/Applications/Cardio Vision AI.app` |
| Bundle Name / Identifier | `Cardio Vision AI` (`com.cardiovisionai.desktop`) |
| Bundle Version | `2.0.0` (`CFBundleShortVersionString = 2.0.0`, `CFBundleVersion = 2.0.0`) |
| Main Desktop Executable | `/Applications/Cardio Vision AI.app/Contents/MacOS/cardio-vision-tauri` (`11,557,008 B`, SHA-256 `aad29b5d6ede87de...`) |
| Workspace Git HEAD | `6c049039c77fcbeaf35406e0dfbf2cbf6b85927c` (`2026-12-07 22:01:56 +0300`, `release: CardioVision AI v2.0.0 (Tauri v2 + 7-Model Core ML + Final Papers)`) |
| Packaged Node Gateway Binary | `/Applications/Cardio Vision AI.app/Contents/MacOS/cardio-node` (`121,201,936 B`, SHA-256 `2dd38397a0a70218...`) |
| Packaged API Bundle | `/Applications/Cardio Vision AI.app/Contents/Resources/artifacts/api-server/dist/index.mjs` (`4,320,722 B`, SHA-256 `ae1c0fbed9f0dd80...`) |
| Packaged Rust Inference Binary | `/Applications/Cardio Vision AI.app/Contents/MacOS/cardiovision-server` (`4,870,480 B`, SHA-256 `f9dd0dbdca2272b5...`) |
| Core ML Model Manifest | `/Applications/Cardio Vision AI.app/Contents/Resources/artifacts/ml-service-rs/models/exported_manifest.json` (`17,543 B`, SHA-256 `d0a010d9be3acc22...`) |

---

## 2. Live Process Tree & Active Ports (VERIFIED)

Inspected directly via `ps -Ao pid,ppid,lstart,command` and `ps eww` while `/Applications/Cardio Vision AI.app` was running on macOS:

| PID | PPID | Executable / Command | Role & Active Runtime Flags |
|---:|---:|---|---|
| `38212` | `1` | `/Applications/Cardio Vision AI.app/Contents/MacOS/cardio-vision-tauri` | Tauri v2 desktop shell serving frontend (`127.0.0.1:8083`) |
| `38213` | `38212` | `/Applications/Cardio Vision AI.app/Contents/MacOS/cardio-node ./dist/index.mjs` | Express API gateway (`*:8080`, `CARDIO_PACKAGED=1`, `CARDIO_LOCAL_MEDGEMMA=1`, `CARDIO_ENABLE_LAN=1`, `REPORTS_DIR=~/Library/Application Support/Cardio Vision AI/reports`) |
| `38214` | `38212` | `/Applications/Cardio Vision AI.app/Contents/MacOS/cardiovision-server` | Native Rust + Core ML inference & MedGemma sidecar host (`127.0.0.1:8001`, `CARDIO_ML_MODELS_DIR=.../Resources/artifacts/ml-service-rs/models`) |
| `38215` | `38212` | `dns-sd -R CardioVisionAI _retinascope._tcp local 8080` | Bonjour LAN advertisement for RetinaScope V2 |

Note on Tauri vs Electron: While `artifacts/cardio-vision/package.json` still lists `"main": "electron.cjs"` for legacy packaging, the installed application bundle `/Applications/Cardio Vision AI.app` executes the compiled Tauri v2 binary `cardio-vision-tauri`.

---

## 3. Active Core ML Model Suite (VERIFIED)

Verified from packaged `exported_manifest.json` inside `/Applications/Cardio Vision AI.app/Contents/Resources/artifacts/ml-service-rs/models/`:

1. **EyeQ Quality Gate** — Fundus image gradability (`Good` / `Usable` / `Reject`) and shadow monitor (`eyeq_shadow_rejected`).
2. **ConvNeXt-Tiny (EyePACS)** — 5-class Diabetic Retinopathy grading (`Normal`, `Mild`, `Moderate`, `Severe`, `Proliferative`) + Grad-CAM saliency.
3. **YOLOv11x** — Focal retinal lesion localization (`Microaneurysms Hemorrhages`, `Exudates CottonWoolSpots RetinalScarring`, `Venous Beading`).
4. **SegFormer** — Pixel-level lesion segmentation (`MA`, `HE`, `EX`, `SE`) with calibrated class thresholds (`EX: 0.811`, `HE: 0.85`, `MA: 0.636`, `SE: 0.808`).
5. **768×768 Artery/Vein Segmentation Model** — Core ML `av_logits` (`[1, 2, 768, 768]`) feeding classical morphometry (`VAD`, `VLD`, `fractal_dimension_skeleton`, `tortuosity_wmean`, `mean_caliber_fov_pct`) and Knudtson Zone B AVR (`artifacts/ml-service-rs/src/cv/avr.rs`).
6. **VascX Optic-Disc Detector** — Core ML optic-disc localization (`512×512`) providing `native_disc` and Zone B ring (`2r–3r`) validation.
7. **RETFound ViT-Large + Exploratory CVD Heads** — Retrospective exploratory association scores (`CVD`, `CAD`, `Stroke`) across `image_retfound`, `clinical_tabular` (age/sex), and `multimodal_fusion` (`full` or `no_demographics`).

---

## 4. Active MedGemma Weights, LoRA Adapter, and Reporting Route (VERIFIED)

Both `cardio-node` (`PID 38213`) and `cardiovision-server` (`PID 38214`) run with `CARDIO_LOCAL_MEDGEMMA=1` and point to the local MLX runtime inside the workspace:

| Component | Exact Path & Artifact Verification |
|---|---|
| Python Interpreter | `isef-medgemma-staging/.mlx-runtime/venv/bin/python` |
| Sidecar Script | `isef-medgemma-staging/sidecar/medgemma_sidecar.py` (`19,429 B`, SHA-256 `43302f4ac545486c...`) |
| Prompts Module | `isef-medgemma-staging/sidecar/prompts.py` (`4,033 B`, SHA-256 `e6db8f5086fa6b2b...`) |
| Schema & Verifier | `isef-medgemma-staging/sidecar/schemas.py` (`10,388 B`, SHA-256 `d3344e2459ef8734...`) |
| Base Model Weights | `isef-medgemma-staging/.mlx-runtime/models/medgemma2-e4b-text-q4/` (`4.20 GB` 4-bit quantized text-only MedGemma 2 E4B in MLX format; `config.json` SHA-256 `fd1191956638f29e...`) |
| LoRA Adapter Weights | `isef-medgemma-staging/adapters/medgemma2-oculomics-lora/adapters.safetensors` (`5,118,717 B`, SHA-256 `3d145f733a2354a2...`) |
| LoRA Training Config | `rank=8`, `alpha=16`, `scale=2.0`, `num_layers=16`, `iters=220`, `max_seq_length=1792`, `keys=[self_attn.q_proj, self_attn.v_proj, self_attn.o_proj]`, `seed=42` |
| Grammar Enforcement | `grammar_mode = "prompt_json_only"` (`outlines_core` FSM is NOT active in the runtime venv) |

### Active Code Routing Verification

Packaged `dist/index.mjs` was checked directly and confirmed to contain `streamLocalMedGemmaInsights`, `CARDIO_LOCAL_MEDGEMMA`, `/cardio/retry-insights`, and the hardcoded `"AVR not assessed"` string in the Medical Council formatter (`raw_evidence/phase1_runtime_inventory.json`).

| Operation | Active Route & Execution Path | Adapter Loaded? | Deterministic Verifier Run? |
|---|---|---|---|
| **Primary Medical Report** | Desktop UI → `POST /api/cardio/analyze` (`cardio.ts:288-333`) → `streamLocalMedGemmaInsights()` (`cardio.ts:178-210`) → `POST http://127.0.0.1:8001/report-stream` (`server.rs:454-525`) → cold spawn `medgemma_sidecar.py` (report mode) | **YES** (`--adapter-path medgemma2-oculomics-lora`, `server.rs:287-293`) | **YES** (`verify_clinical_invariants()`, `medgemma_sidecar.py:363`) — on failure, gateway falls back to `buildLocalEvidenceInsights()` (`cardio.ts:329-333`) |
| **Medical Specialists Council** | Desktop UI → `POST /api/cardio/medical-council/deliberate` (`medical-council.ts:640-723`) → 7 calls via `gemini-client.ts` (`mode: "chat"`) → `POST http://127.0.0.1:8001/report-stream` → warm chat worker `medgemma_sidecar.py` | **NO** (`server.rs:287`: `if !is_chat_mode` skips `--adapter-path`) | **NO** (`medgemma_sidecar.py:350-352` returns raw text immediately in `mode == "chat"`) |
| **Retry Insights Route** | `POST /api/cardio/retry-insights` (`cardio.ts:593-652`) → calls `generateLlmInsights()` directly (`cardio.ts:613`), **bypassing** `CARDIO_LOCAL_MEDGEMMA === "1"` and defaulting `lang` to `"ar"` (`cardio.ts:617`) | **NO** (cloud Gemini or deterministic fallback) | **NO** (does not invoke local MedGemma sidecar) |

---

## 5. Provenance of the Triggering Demonstration Report (`mxi05fiu8e0os6`) (VERIFIED)

Decrypted directly from `/Users/mohammedalshourati/Library/Application Support/Cardio Vision AI/reports/mxi05fiu8e0os6.json` (and visually verified in live UI screenshots [`raw_evidence/live_ui_avr_vs_report_mxi05fiu8e0os6.jpg`](raw_evidence/live_ui_avr_vs_report_mxi05fiu8e0os6.jpg) and [`raw_evidence/live_ui_report_mxi05fiu8e0os6.jpg`](raw_evidence/live_ui_report_mxi05fiu8e0os6.jpg)):

- **Session / Report ID:** `mxi05fiu8e0os6`
- **Created Timestamp:** `2026-12-10T20:21:24.150Z`
- **Source Image:** `test_imgs/001.jpg` (`512×512`, SHA-256 `06b1837c76aa3cbe...`), Age `66`, Sex `male`
- **Report Generator:** **Local MedGemma 2 E4B + LoRA** (`is_local_synthesis: false`, `llm_error: null`)
- **Same Session Confirmed:** Both the displayed `KNUDTSON ZONE B AVR: Measured 0.639` (`avr = 0.6388187569196158`, `7` arteries, `9` veins) and the contradictory text `"The arteriolar-to-venular ratio (AVR) was not explicitly measured or reported in the retinal image analysis."` reside inside the exact same persisted report object `mxi05fiu8e0os6.json` and were rendered simultaneously on screen.
- **Ruled Out:** The discrepancy was **NOT** caused by a remote model, **NOT** caused by a deterministic fallback (`is_local_synthesis: false`), and **NOT** caused by a cached or stale session from a previous scan.
