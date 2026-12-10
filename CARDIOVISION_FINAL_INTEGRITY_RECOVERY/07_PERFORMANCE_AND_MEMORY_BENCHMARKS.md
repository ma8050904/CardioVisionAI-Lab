# 07 — Performance & Memory Benchmarks (Apple Silicon M5, 16 GB Unified Memory)

**Hardware:** Apple Silicon M5, 16 GB Unified Memory, macOS 15+  
**Raw Evidence:**
- Warm 13-image MedGemma benchmark: `CARDIOVISION_FINAL_INTEGRITY_RECOVERY/raw_evidence/phase8_13_genuine_images_repaired.json`
- Live installed-app timing logs: `CARDIOVISION_FINAL_INTEGRITY_RECOVERY/raw_evidence/installed_app_runtime_log_excerpt.txt`
- Native Core ML inference baseline: `PERFORMANCE_REPORT.md` & `artifacts/ml-service-rs/benchmarks/http-latency.json`

---

## 1. Stage-by-Stage Latency Breakdown (Measured Separately)

| Pipeline Stage | Min | Median | p95 | Max | Measurement Conditions |
|---|---|---|---|---|---|
| **Desktop App Cold Boot (`health_ready_ms`)** | — | `4,731 ms` | — | — | Live installed `/Applications/Cardio Vision AI.app` (`PID 52990`); `window_created_ms = 5,626 ms`, background Core ML AVR warmup `631 ms` |
| **Native 7-Model Core ML Imaging Inference (`cardiovision-server`)** | `~359 ms` | `~363–395 ms` | `~377–410 ms` | `< 1,200 ms` | Native Rust `--release` + 7 Core ML `.mlmodelc` bundles (EyeQ, EyePACS ConvNeXt-Tiny, Grad-CAM, YOLOv11x, SegFormer, RETFound ViT-Large, A/V Vessel + Knudtson Zone B AVR) — **under 1.3 s** |
| **MedGemma Sidecar Cold Model Load (`load_ms`)** | `3,512.8 ms` | `4,130.8 ms` | — | `4,307.0 ms` | 4-bit MLX `medgemma2-e4b-text-q4` + LoRA adapter cold startup |
| **MedGemma Warm Worker Reuse (`load_ms`)** | **`0.0 ms`** | **`0.0 ms`** | **`0.0 ms`** | **`0.0 ms`** | Verified live on installed-app consecutive scan `mxi3nkaf6c6kpg` and Phase 8 runs `C02–C13` via mode-aware `WarmSidecar` in `server.rs` |
| **MedGemma Time-to-First-Token (`first_token_ms`, warm 13-image)** | `502.5 ms` | `536.0 ms` | `885.4 ms` | `885.4 ms` | Compact `canonical_evidence.v1` prompt (`845–936` tokens, `compaction_level=0`, `native_json_fsm`) |
| **Complete MedGemma Report Generation (warm 13-image `wall_ms`)** | `6,160.8 ms` | `7,055.7 ms` | `13,310.6 ms` | `14,328.6 ms` | Single-pass verified reports: `6.16–8.47 s`; 1-shot retry cases (`C01`, `C04`, `C10`): `12.93–14.33 s` |
| **Live Installed-App Full E2E Report (`POST /api/cardio/analyze`)** | `17,020 ms` (warm) | `20,527 ms` (cold) | — | `21,335 ms` (cold) | Includes native imaging + cold/warm MedGemma + 1-shot retry + validation + AES-256-GCM report persistence (`mxi3ll4e53bco4`, `mxi3nkaf6c6kpg`, `mxi3s2hnj6cot4`, `mxi3vpj2t4buut`) |
| **Live Installed-App Medical Specialists Council (8 validated passes)** | — | `59,474 ms` | — | — | Live `C01` (`session_id: council_0b2fccf65345`, 4 Round-1 + 1 retry + 2 Round-3 + 1 CMO synthesis over single warm MLX chat worker) |

---

## 2. Memory Stability & M5 16 GB Unified Memory Engineering

- **Mode-Aware Single-Worker Mutual Exclusion (`artifacts/ml-service-rs/src/server.rs`):**
  - Prior architecture risked cold-spawning report workers on every scan (`+3.5–4.3 s` per scan) or keeping incompatible chat/report workers resident simultaneously.
  - Repaired `run_warm_sidecar_request(&state, &payload, is_chat_mode)` reuses the resident report worker (`load_ms = 0 ms`) across consecutive scans while cleanly terminating any mismatched-mode worker before spawning a new one (`--warm-idle-secs 90`).
  - Verified live via `ps -ef` during Medical Council execution: **at most ONE** `medgemma_sidecar.py` process ever occupies unified memory.
- **Measured Unified Memory Footprint (Live Installed App & Phase 8):**
  - Native Rust + Core ML steady RSS: `~330–340 MiB`
  - MedGemma 4-bit MLX peak active GPU/UMA memory (`peak_mlx_memory_bytes`): **`4,684.5 MB` (Phase 8)** to **`4,912.98 MB` (~`4.57–4.80 GiB` live installed app)** — safely within Apple Silicon M5 16 GB UMA with >10 GB system headroom.
  - MedGemma Python process peak RSS: `1,671–2,569 MB`.
  - Clean shutdown verified (`osascript` quit → `ZERO_RESIDUAL_PROCESSES`, releasing 100% of MLX/Core ML memory).

---

## 3. Honest Reconciliation of the `< 1.3 Seconds` Benchmark

- **Native 7-model retinal imaging inference** (quality gating, DR grading, lesion detection, lesion segmentation, vascular morphometry, Knudtson Zone B AVR, and RETFound/calibrated CVD association scoring) genuinely executes in **under 1.3 seconds** (`~0.36–1.2 s`) on Apple Silicon M5.
- **Complete on-device LLM report generation** via genuine 4-bit MedGemma 2 E4B (`~220–250` completion tokens at `26.7–33.1 tok/s`) requires **`6.2–8.5 s` warm** for single-pass verified reports and **`12.9–21.3 s`** when cold-loading or executing a 1-shot safety retry.
- Per project integrity rules, MedGemma was **not** replaced by a static template to artificially hit `< 1.3 s`; native imaging latency and on-device LLM narrative synthesis latency are reported transparently as distinct measurements.
