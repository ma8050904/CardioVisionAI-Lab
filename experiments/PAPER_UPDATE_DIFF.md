# Research Paper Update Summary (`CardioVision_AI_ISEF2027.tex` -> `CardioVisionAI_Research_Paper.pdf`)

**Compiled Artifacts:**
- `output/paper_v2/CardioVision_AI_ISEF2027.pdf` (recompiled via `tectonic`)
- `output/pdf/CardioVisionAI_Research_Paper.pdf` (synced from `output/paper_v2/CardioVision_AI_ISEF2027.pdf`)

## Sections Updated (Exact Parity with `experiments/cardio_fusion/PHASE2_FUSION_REPORT.md`)
1. **Abstract & Introduction Contributions:**
   - Updated manifest verification count from 19 to **20 SHA-256-verified files** (`1,567,723,819 bytes`, including `fusion_calibrator.json` at `2,366 bytes`).
   - Added **Phase 1 Native Rust Frangi Hessian Vascular Morphometry**: `22.33 ms` (512×512), `42.49 ms` (640×640), `42.89 ms` (1024×1024 FOV-cropped to 512×512), `< 45 ms`, `0.000%` parity drift on VAD/$D_0$/tortuosity (`0.009%` median), SegFormer `MA/HE` dark-lesion exclusion, `0 MB` disk increase, `trained_vessel_model: false`, `AVR: UNAVAILABLE`, and post-Phase 1/2 E2E `--release` latency `363.39–394.91 ms` (`< 410 ms`).
   - Replaced legacy neural fusion degradation / fixed heuristic blend narrative with **Phase 2 Calibrated 5-Feature L2 + Temperature Stacker** (`fusion_calibrator.json`, `2,366 B`, `max_prob_diff = 1.388e-17` Rust/Python parity) + 3-feature no-demographics fallback.
2. **Methodology (Sections 3.2 & 3.3):**
   - Documented native Rust classical vascular morphometry (`cv.rs`) and the leak-free nested 5-fold outer / 4-fold inner CV stacking pipeline (`Eq. 1`) using 5-fold OOF RETFound scalar logits, strict test quarantine until artifact freeze, and preserved `risk_percent: null` / `is_calibrated_clinical_risk: false`.
3. **Experimental Results (Table 1 Parity, Section 4.1 Latency, Table 3 RET-Amrita Ablation & Locked Test):**
   - Added Vascular Morphometry (`0.000% / 0.009%`) and Calibrated Fusion Stacker (`1.39e-17 / 1.11e-16`) rows to Table 1 (`tab:parity`).
   - Updated Table 3 (`tab:ret_amrita`) with all verified metrics matching `PHASE2_FUSION_REPORT.md`:
     - **Nested 5-Fold Dev CV (`n=184`):** CVD `0.7694` (ECE `0.0475`), CAD `0.8046` (ECE `0.0599`), Stroke `0.6665` (ECE `0.0227`); No-Demo: CVD `0.6566`, CAD `0.6375`, Stroke `0.6329`.
     - **Locked One-Shot Test — Full (`n=46`):** CVD `0.8323` (ECE `0.1493`), CAD `0.9056` (ECE `0.0893`), Stroke `0.7546` (ECE `0.0462`); No-Demo: CVD `0.8065`, CAD `0.8444`, Stroke `0.7106`.
     - **Locked One-Shot Test — Duplicate-Excluded (`n=41`):** CVD `0.8333` (ECE `0.1354`), CAD `0.9065` (ECE `0.1056`), Stroke `0.7429` (ECE `0.0283`); No-Demo: CVD `0.8122`, CAD `0.8290`, Stroke `0.7619`.
4. **Discussion, Limitations, and Conclusion:**
   - Documented elimination of CVD/CAD neural fusion collapse, pruning of weak ocular+vascular scalars on `n=184`, remaining unverified ocular splits (EyePACS 448px test, FGADR test, YOLO11x external asset), modest test positive counts (6–14), retrospective label boundaries (`risk_percent: null`), and `AVR: UNAVAILABLE`.
