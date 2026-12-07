# CardioVisionAI current project report

**Current desktop release** 2.0.0 · Apple Silicon · macOS 15 or later

CardioVisionAI analyzes color fundus photographs for retinal research. A single native Rust service runs five Core ML models and one Rust clinical model. An Electron desktop app displays the results through a React interface and a local TypeScript gateway.

## Current application

| Workflow | What the application provides |
| --- | --- |
| Image intake | Local fundus uploads and RetinaScope capture intake through a paired device |
| Retinal grading | EyeQ image-quality assessment and EyePACS five-class diabetic retinopathy grading with confidence and class probabilities |
| Retinal visualization | Original fundus, YOLOv11x lesion boxes, analytical Grad-CAM, SegFormer lesion masks, and a native Rust Frangi Hessian vascular overlay with quantitative morphometry (`VAD`, `VLD`, `fractal_dimension_skeleton`, `tortuosity_wmean`, `mean_caliber_fov_pct`; SegFormer `MA/HE` dark-lesion exclusion; `trained_vessel_model: false`; `AVR: UNAVAILABLE`) |
| Exploratory associations | RETFound image-based scores, optional age and sex scores from the Rust ClinicalHead, and a calibrated 5-feature L2 + Temperature multimodal stacker (`fusion_calibrator.json`, 2,366 B, SHA-256 verified) with 3-feature no-demographics fallback and per-target top feature contributions |
| Report and feedback | A structured evidence summary, token-protected report viewing and printing, and clinician feedback |
| Medical Council and audio | A multi-specialist council and follow-up questions through the gateway, local macOS speech synthesis, and a live voice interface that requires a configured provider |

The cardiovascular scores describe retrospective research associations. The application leaves `risk_percent` empty and labels the scores as uncalibrated research output. Retinal results and generated summaries support research review.

## Verified release evidence

- The native runtime verified all 20 model and metadata files at startup (including `fusion_calibrator.json`, `2,366 bytes`, SHA-256 `e4e61b5de97ded3c4b72655efff87bfdf5b2592da18fcba3c88438c34519d28b`). The full pipeline passed 3,532 field checks across 11 golden cases. SegFormer lesion areas matched and all 28 checked YOLO boxes matched exactly.
- **Phase 1 Vascular Morphometry (Native Rust):** Verified `0.000%` parity drift vs. Python on `vad`, `fractal_dimension_skeleton`, and `tortuosity_wmean` (`0.009%` on `tortuosity_median`), `< 45 ms` vascular compute latency (`22.33 ms` on 512x512, `42.49 ms` on 640x640, `42.89 ms` on 1024x1024 FOV-cropped to 512x512), `0 MB` disk increase, and E2E `--release` latency `363.39 ms` / `394.91 ms` (`< 410 ms`).
- **Phase 2 Calibrated Multimodal Fusion:** Eliminated historical neural fusion degradation with Rust/Python parity `max_prob_diff = 1.388e-17` (`< 1e-5` gate). Nested 5-fold dev CV (`n=184`): CVD AUROC `0.7694` (ECE `0.0475`), CAD `0.8046` (ECE `0.0599`), Stroke `0.6665` (ECE `0.0227`). Locked one-shot held-out test (`n=41` duplicate-excluded): CVD `0.8333` (ECE `0.1354`), CAD `0.9065` (ECE `0.1056`), Stroke `0.7429` (ECE `0.0283`); full `n=46`: CVD `0.8323`, CAD `0.9056`, Stroke `0.7546`. `risk_percent: null` and retrospective association disclaimers remain strictly intact.
- The Rust service completed 234 requests in a soak run, including 208 inference requests, with zero panics or restarts.
- The installed arm64 app passed 105/105 integration checks with the local Gemini contract fixture. The desktop workflow also accepted a synthetic RetinaScope capture, preserved the prepared JPEG byte-for-byte, and moved the receipt to completed after automatic analysis.
- Baseline native inference recorded a median of 359.8 ms and a p95 of 377.2 ms across 15 sequential requests on three local test images; post-Phase 1/2 `--release` E2E latency measured `363.39 ms` / `394.91 ms` (`< 410 ms`).

[Architecture](ARCHITECTURE_MAP.md) · [Model registry](MODEL_REGISTRY.json) · [Performance and test conditions](PERFORMANCE_REPORT.md) · [Operator guide](USER_HANDOFF.md) · [Test scope](TEST_RESULTS.md)
