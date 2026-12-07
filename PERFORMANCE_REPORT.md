# CardioVisionAI current performance and verification

## Native inference

| Measurement | Verified result | Conditions |
| --- | --- | --- |
| Baseline median / p95 E2E inference | 359.8 ms / 377.2 ms | Sequential loopback `POST /inference` (pre-Phase 1 baseline, 3 test images, 2 warmup + 5 rounds) |
| Post-Phase 1 & 2 `--release` E2E inference | 363.39 ms / 394.91 ms (`< 410 ms`) | Full pipeline including Phase 1 Frangi vascular morphometry + Phase 2 calibrated stacker |
| Phase 1 vascular morphometry latency | 22.33 ms (512×512) / 42.49 ms (640×640) / 42.89 ms (1024×1024 FOV-cropped to 512×512) | Native Rust `--release`, SegFormer `MA/HE` dark-lesion exclusion (`< 45 ms`, `0 MB` disk increase) |
| Exported model and metadata size | 1,567,723,819 bytes | Five Core ML bundles + runtime metadata including `fusion_calibrator.json` (`2,366 bytes`, `< 5 KB`) |
| Steady soak RSS | 329.27–336.48 MiB | Final six batches with up to 16 clients (RSS measured on baseline soak; Phase 1/2 adds zero model weights and `< 5 KB` JSON) |

The soak completed 234 requests, including 208 inferences, without a panic or process restart. Latency figures apply to the benchmarked local images and do not include gateway language-generation time.

## Correctness and integration

- Golden full-pipeline parity passed 3,532 field checks across 11 samples. The 28 compared detection boxes had IoU 1.0. Segmentation areas matched.
- Preprocessing passed the tested tensor and ROI checks and preserved uncropped RetinaScope JPEGs byte-for-byte.
- Bundle verification covered all 20 model and metadata files (including `fusion_calibrator.json`, SHA-256 `e4e61b5de97ded3c4b72655efff87bfdf5b2592da18fcba3c88438c34519d28b`). The fixture-backed live stack passed 105/105 checks.
- **Phase 1 Vascular Morphometry Parity:** `0.000%` drift vs. Python on `vad`, `fractal_dimension_skeleton`, and `tortuosity_wmean`; `0.009%` on `tortuosity_median`; `trained_vessel_model: false`; `AVR: UNAVAILABLE`.
- **Phase 2 Calibrated Fusion Parity:** `fusion_calibrator_matches_python_parity_fixture` (`cargo test --release`, 4 cases × 3 targets covering `full` and `no_demographics`) passed with `max_prob_diff = 1.388e-17` and `max_contrib_diff = 1.110e-16` (`< 1e-5` gate).

[Native timing samples](artifacts/ml-service-rs/benchmarks/http-latency.json) · [Parity results](artifacts/ml-service-rs/benchmarks/gate3.json) · [Runtime and integration results](artifacts/ml-service-rs/benchmarks/gate4.json)
