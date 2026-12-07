# CardioVision AI: A Local-First Edge Clinical Decision Support System for Retinal Screening, Automatic Zone B AVR, and Oculomics Research

**Venue / Category:** JISETF / Regeneron ISEF 2027 — Health & Medicine  
**Authors:** Mohammad Alshourati, Qais Alhadeed, Yara Barjawi

## Strict Naming, Framing & Formatting Constraints
- Always write **CardioVision AI** (two words with a space; never `CardioVisionAI`).
- Always write **LoRA** (Low-Rank Adaptation).
- Position strictly as an investigational **Clinical Decision Support System (CDSS)** and local retinal fundus research workstation (non-SaMD software; human-in-the-loop screening/triage rather than autonomous diagnosis). Prospective clinical risk (`risk_percent`) is strictly `null` and `is_calibrated_clinical_risk` is `false`.
- **Title & Header Visual DNA:** Crisp 2-line title (`CardioVision AI: A Local-First Edge Clinical Decision Support System\\for Retinal Screening, Automatic Zone B AVR, and Oculomics Research`), upright author block with `JISETF / Regeneron ISEF 2027 · Health & Medicine`, no awkward italicized third tagline, and a classic single cohesive paragraph Abstract.

## Core Problem & Motivation
Diabetic retinopathy (DR) and systemic cardiovascular/cerebrovascular diseases remain leading causes of preventable blindness and premature mortality worldwide. Primary care and low-resource deployment is constrained by four barriers: (1) tabletop mydriatic fundus camera capital cost and immobility, (2) cloud-hosted latency, connectivity, and patient-privacy liabilities, (3) monolithic diagnostic pipelines lacking quality gating, A/V separation, or transparent clinical abstention, and (4) unconstrained text generators prone to fabricating prospective risks or unavailable microvascular ratios.

## Hardware-to-Edge CDSS Architecture
1. **Optical Front-End:** **oDocs Eye Care VisoScope 2.0** (open-source SLS 3D-printed handheld smartphone indirect ophthalmoscopy [SIO] adapter, 20D lens, ~45° FOV) + **Samsung Galaxy M53** (108 MP 9-in-1 Nona-Binning to 12 MP effective, $f/1.8$).
2. **Local Edge Intake (`RetinaScope V2`):** Local Wi-Fi LAN HTTP/SSE route (`retinascope-v2.ts`) with constant-time `x-retinascope-key` authentication (`crypto.timingSafeEqual`), POSIX `0o600` atomic `.part` writes + OS `fsync` + atomic rename, SHA-256 receipts, and byte-for-byte uncropped JPEG preservation with zero cloud transit.
3. **Seven-Model Native Rust / Apple Core ML Runtime & Startup Engineering:** 26 SHA-256-verified files (`1,564.1 MiB` in `models/`, `1,890.0 MiB` unpacked signed arm64 `.app`, `208.0 MiB` saved after dropping redundant ONNX duplicate and applying selective mixed-FP16 optic-disc compression). All-core zero-copy `mmap` SHA-256 (`425–429 ms` bounded by single-file hashing of `1.213 GB` RETFound weights) + 5-model synchronous warmup (`432–437 ms`) reaches `/health` in **`863 ms` median**, with `Mutex`/`Condvar`-synchronized `LazySlot<AvrModels>` background AVR warmup finishing **`154–155 ms` post-health**.
4. **Automatic Optic-Disc (`VascX`) + `768×768` A/V + Knudtson Zone B AVR with Explicit Abstention:**
   - Selective mixed-FP16 `optic_disc.mlpackage` (`69.69 MB`, `33.98 ms` warm, `1.000000` disc Dice on `06_dr`) avoiding ConvNeXtV2 GRN overflow (`max_abs_delta = 11.27`). Six deterministic disc acceptance gates.
   - `768×768` MobileNetV2 U-Net (`av_vessel.mlpackage`, `2.56 MB` FP32, `9.88 ms` warm), dual-channel logits (`logit >= 0`), trained on 86/21 split across HRF-AV, LES-AV, and RITE (107 eyes, seed 42, zero duplicate overlap).
   - Native Rust Knudtson Zone B (`0.5–1.0 D_d` / `2–3 R_d`) AVR (`k_A = 0.88`, `k_V = 0.95`, `AVR = CRAE / CRVE`) with four explicit abstention statuses (`invalid_fundus`, `disc_unavailable`, `insufficient_zone_b_coverage` `< 90%`, `insufficient_vessels` `< 6` per class).
5. **Calibrated Multimodal Fusion & Offline MedGemma 2 E4B Sidecar:**
   - Frozen 5-feature L2 + Temperature-calibrated stacker (`age`, `sex_male`, 3 raw OOF RETFound logits) + 3-feature fallback (`fusion_calibrator.json`, `2,366 B`) replacing historical collapsing neural fusion on RET-Amrita (`N=184` dev, `N=41` duplicate-excluded / `N=46` full locked test) while enforcing `risk_percent: null` and `is_calibrated_clinical_risk: false`.
   - Ephemeral 4-bit text-only MLX worker (`MedGemma 2 E4B`, `mlx-lm 0.32.2`) behind a single-slot semaphore (`POST /report-stream`, `~1.2 KB` stripped JSON, zero images) with deterministic post-generation guardrails.

## Mandatory Disclosures (5 Explicit Limitations, Ethics & Licensing Items)
1. HRF and RITE omit patient-level linkage metadata beyond image IDs (LES-AV is 1 image/patient; max green-channel correlation `0.9410 < 0.985`).
2. AVR MAE (`0.053` expert / `0.065` auto / `0.021` inter-pipeline) compares against mask-derived Knudtson reference rather than independent human caliper (IVAN/SIVA).
3. VascX targets standard color fundus photography; clipped FOVs (e.g., 6/8 RITE eyes at `61.8%–82.3%` Zone B coverage) trigger explicit abstention.
4. EyePACS 448px test, FGADR held-out test (`test_images_opened: 0`), and YOLO11x local mAP remain absent/unverified; RET-Amrita lacks systemic labs/longitudinal follow-up (`risk_percent: null`), requiring prospective IRB-approved VisoScope 2.0 validation.
5. Eyened VascX `disc_may26.onnx` (`9a402c06...`, SHA-256 `8e392791...`) and derived `optic_disc.mlpackage` are licensed under **CC BY-NC 4.0** (attribution required, non-commercial use only).
