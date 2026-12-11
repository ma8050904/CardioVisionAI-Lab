# Final performance benchmarks

Measured on this Apple Silicon M5 with 16 GiB of unified memory. The signed Tauri campaign used the native Core ML stack, loopback gateway, local MLX runtime, and the 13 recurring cases. Native timing covers the complete native HTTP response, including overlays. Report timing covers the gateway generation lane, including worker loads, corrective attempts and the observed fallback. Disk verification and build activity also occurred on the host during the campaign.

| Measurement | Samples | Median | Mean | Range |
| --- | ---: | ---: | ---: | ---: |
| Seven-model native HTTP imaging | 13 | 1.97 s | 1.93 s | 0.54–3.78 s |
| MedGemma report lane | 13 | 10.13 s | 13.33 s | 8.16–21.62 s |
| End-to-end application report | 13 | 12.05 s | 14.51 s | 9.62–23.60 s |
| Medical Council deliberation | 13 | 32.64 s | 30.28 s | 21.90–37.84 s |

The largest retained report MLX peak was 4,626.2 MiB among accepted reports with usage frames. The campaign sampled a combined process RSS maximum of 2,937.1 MiB and a Python worker RSS maximum of 2,548.2 MiB. RSS and MLX allocation measure different quantities and cannot be added.

[Raw campaign and memory samples](raw_evidence/installed-acceptance.json) · [Adapter comparison](02_MEDGEMMA_FINAL_EVALUATION.md)
