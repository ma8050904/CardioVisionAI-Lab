# CardioVision AI — Ground-Truth Evidence Bundle (Paper v2)

**Authors:** Mohammad Alshourati, Qais Alhadeed, Yara Barjawi  
**Release:** 2.0.0-research (Apple Silicon arm64, macOS 15+)  
**Editorial Rules:**
- Strictly use **CardioVision AI** (never `CardioVisionAI`).
- Strictly use **LoRA** (Low-Rank Adaptation).
- Clinical Decision Support System (CDSS) and local retinal fundus research workstation framing; investigational non-SaMD software; prospective clinical risk is explicitly `null`.

---

## 1. Explicit `[MISSING_IN_REPO]` Disclosures

To enforce strict empirical honesty, the following evaluations do not exist in the repository and must never be fabricated or inferred:
1. `[MISSING_IN_REPO: EyePACS 448px Arm_4_Res448 independent held-out test split metrics and per-class sensitivity/specificity]` (the historic `runs/eyepacs/final_test_v1/test_metrics.json` evaluated the older 320px `full_smart_v1` model `best_noncollapse.pt`, not the active 448px production checkpoint).
2. `[MISSING_IN_REPO: SegFormer-B0 FGADR independent held-out test split metrics (test_images_opened: 0)]`.
3. `[MISSING_IN_REPO: YOLO11x local validation/test mAP, sample size N, loss logs, and confusion matrix]`.
4. `[MISSING_IN_REPO: RET-Amrita quarantined 46-patient held-out test split metrics (heldout_test_accessed: false)]`.

---

## 2. Six-Component Model & Runtime Inventory

| # | Component | Architecture & Precision | Input / Output Tensors | Dataset & Split ($N$) | Source Checkpoint SHA-256 (Size) | Core ML / Rust Runtime Artifact SHA-256 | Verified Clinical Metrics | Status / Disclosure |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **EyeQ Quality** | ConvNeXt-Tiny (`Linear(768, 3)`), **FP16** (Core ML) | In: `1x3x256x256` (`process_without_gb` 800px $\to$ 256px)<br>Out: `logits 1x3` (Good, Usable, Reject) | EyeQ **Held-Out Test** ($N=1{,}226$, 848 subjects); Val (Epoch 2) | `6f53a87c47c5130ba2bda57f2bd1a8d3877968c55c31e1ce3a839d882e8ce767` (334,088,831 B) | `eyeq.mlpackage` weights: `a9dc39d4e8fb102038959022122bb142a6511af0e922bd986d1cb2bdcc2bb12e` (55,656,512 B) | **Test:** Macro AUPRC **0.9227**, Macro AUROC **0.9779**, Macro F1 **0.8810**, Brier **0.1076**, ECE **0.0152**<br>**Val:** Macro AUPRC 0.9532, AUROC 0.9914, F1 0.9060, Brier 0.0797 | **VERIFIED** (Independent Held-Out Test) |
| 2 | **EyePACS DR + Grad-CAM** | ConvNeXt-Tiny (`Arm_4_Res448`, `Linear(768, 5)`), **FP16** (Core ML) + Rust analytical Grad-CAM | In: `1x3x448x448` (FOV 512 pad $\to$ 448px)<br>Out: `logits 1x5`, `features_last 1x768x14x14`; Logit adj `[1.0, 2.5, 1.0, 2.0, 1.0]` | EyePACS **Validation** ($N=3{,}514$) | `c7c0a18e3e68a36ebe9b7f3d0bf9aaf499e92c8d471d969b58104bb1553895fe` (334,106,021 B) | `eyepacs.mlpackage` weights: `47f963ebac80c25c081d3195e06eefb286e75d9f2c49c723171267404b8d8bd7` (55,659,584 B); `eyepacs_cam_head.json`: `54a7a33a85f1103db85fc467464dfa11ebbe1006519a0cf785514b82019ed8a9` | **Val:** QWK **0.7847**, Macro AUROC **0.8933**, Macro AUPRC **0.5983**, Macro F1 **0.5769**, Bal. Acc **0.5565**; Referable DR ($\ge$G2): AUROC **0.9474**, AUPRC **0.8875** | **VERIFIED WITH LIMITATIONS** — `[MISSING_IN_REPO: EyePACS 448px Arm_4_Res448 independent held-out test split metrics and per-class sensitivity/specificity]` |
| 3 | **SegFormer-B0 Lesions** | SegFormer-B0 (`nvidia/segformer-b0-finetuned-ade-512-512`), **FP32** (Core ML) | In: `1x3x640x640` (Lanczos)<br>Out: `logits 1x4x160x160` (EX, SE, MA, HE; bilinear upsampled) | FGADR **Validation Only** ($N=260$, `test_images_opened: 0`) | `0344829f46f60fcf6c1ab75e959c0ceca13f0d3e45e0163a819a01b14b940f7c` (44,839,737 B, Epoch 20); Calib JSON: `758d62b497667f31266c90f5aa7110bc189c058e17e9aa315686a4b21656cbc3` | `segformer.mlpackage` weights: `b49e2030545ebf6d7bf63d0c574ce01576caf426c575096860eab8519299db55` (14,872,704 B) | **Val Mean Dice:** 0.3797 (default 0.50) $\to$ **0.4440** (calibrated):<br>EX (t=0.811): Dice **0.5368**, IoU 0.3668<br>SE (t=0.808): Dice **0.3899**, IoU 0.2421<br>MA (t=0.636): Dice **0.3279**, IoU 0.1961<br>HE (t=0.850): Dice **0.5214**, IoU 0.3527 | **VERIFIED WITH LIMITATIONS** — `[MISSING_IN_REPO: SegFormer-B0 FGADR independent held-out test split metrics (test_images_opened: 0)]` |
| 4 | **YOLO11x Focal Lesions** | Ultralytics `yolo11x.yaml` (scale `x`), **FP32** (Core ML) | In: `1x3xHxW` (nominal `1024x1024` letterbox)<br>Out: `head8/16/32` (`1x68x...`, 4 classes) | External (`Diabetic-Retinopathy-15`, trained 2026-06-21) | `2c7e5f62e0cb66824772000fe52e46429158f85383fcc9d2926b153748fc477a` (114,488,274 B) | `yolo.mlpackage` weights: `ace9df400eb9cc39a0babe59446dc60b022ade8b27d0f57facd2d63dcb700991` (227,348,480 B) | None locally verified | **UNVERIFIED EXTERNAL ASSET** — `[MISSING_IN_REPO: YOLO11x local validation/test mAP, sample size N, loss logs, and confusion matrix]` |
| 5 | **RETFound ViT-Large + LoRA** | RETFound ViT-Large/16 (304M Nature CFP) + Fold-0 **LoRA** (4 blocks), **FP32** (Core ML) | In: `1x3x224x224` (`ImageOps.pad` bicubic)<br>Out: `logits 1x3` (CVD, CAD, Stroke) | RET-Amrita **Dev 5-Fold OOF** ($N=184$) | Backbone: `e1e4f66a1b792eeb6e2efaf158f33be35c8255f36b3d17ed67cd5129da246485` (3,952,489,221 B)<br>LoRA Adapter: `873f7faea4f418832cb7c5281c0adace14c93e3d95ace923f0aa09914a11088e` (549,995 B) | `retfound.mlpackage` weights: `2d94991584a0990b5ab58fc67940ddad4a7b94e5b6322565666ae9281673847d` (1,213,237,760 B) | **5-Fold OOF ($N=184$):**<br>CVD (57 pos): AUROC **0.6484**, AUPRC 0.4458<br>CAD (39 pos): AUROC **0.6460**, AUPRC 0.3202<br>Stroke (26 pos): AUROC **0.6429**, AUPRC 0.2568 | **EXPLORATORY RESEARCH ONLY** — `[MISSING_IN_REPO: RET-Amrita quarantined 46-patient held-out test split metrics (heldout_test_accessed: false)]` |
| 6 | **Rust Clinical Head** | GELU MLP (`3 -> 8 -> 16 -> 3`), **FP32** (Native Rust) | In: Standardized Age (mean 56.3231, std 13.2737) + One-hot Sex (female, male)<br>Out: 3 logits (CVD, CAD, Stroke) | RET-Amrita **Dev 5-Fold OOF** ($N=184$) | `2876afd3021312ccfe22282e401e6cd532c15b3435c3bf2a5602d53459693690` (3,997 B)<br>Preproc JSON: `bb0290f2c45425a62eee56706666c362810daa21f6ffe83998f664ff8c60316b` (156 B) | `clinical_head.json`: `32fbbf4aa643fd1e61ff6a46091ae69d47ee0cee4de1a36879aecb00d4ec6d22` (7,789 B) | **5-Fold OOF ($N=184$):**<br>CVD: AUROC **0.7516**, AUPRC 0.5700<br>CAD: AUROC **0.7326**, AUPRC 0.5532<br>Stroke: AUROC **0.5235**, AUPRC 0.1907 | **EXPLORATORY RESEARCH ONLY** — `[MISSING_IN_REPO: RET-Amrita quarantined 46-patient held-out test split metrics (heldout_test_accessed: false)]`; No smoking, BP, lipids, or HbA1c |

---

## 3. RET-Amrita Multimodal Finding & Empirical Disclosures ($N=184$ 5-Fold OOF)

| Model / Branch | Input Modality | CVD AUROC (AUPRC) | CAD AUROC (AUPRC) | Stroke AUROC (AUPRC) |
| :--- | :--- | :---: | :---: | :---: |
| Comparator A: Frozen EfficientNet-B0 + Logistic Heads | Retinal image only (not demographic) | 0.5878 (—) | 0.6622 (—) | 0.4552 (—) |
| Comparator B: Rust Clinical Head GELU MLP | Age + Sex only (demographic baseline) | **0.7516** (0.5700) | **0.7326** (0.5532) | 0.5235 (0.1907) |
| RETFound ViT-Large + LoRA | Retinal image only | 0.6484 (0.4458) | 0.6460 (0.3202) | 0.6429 (0.2568) |
| Trained Neural Fusion Head (`cvd_fusion_v1`) | RETFound embeddings + Age + Sex | 0.6397 (0.4007) | 0.6030 (0.2608) | **0.6760** (0.2356) |
| **Delta (Neural Fusion vs. Clinical Head)** | Multimodal vs. Demographics | **-0.1119** (degradation) | **-0.1296** (degradation) | **+0.1525** (gain) |

- **Headline Stroke Multimodal Finding:** Combining retinal imaging with Age and Sex yields a **+0.1525 AUROC gain** for retrospective Stroke association (rising from **0.5235** demographic-only Clinical Head to **0.6760** neural fusion, also exceeding RETFound image-only at **0.6429** by +0.0331).
- **Mandatory Negative Disclosed Findings:** On the same development cohort, neural multimodal fusion **degraded** discrimination relative to demographics alone for **CVD (-0.1119 AUROC: 0.7516 $\to$ 0.6397)** and **CAD (-0.1296 AUROC: 0.7326 $\to$ 0.6030)**.
- **Production Heuristic Late Blend:** The deployed inference engine uses fixed development-derived weights ($\text{CVD/CAD} = 0.85 \times \text{Clinical} + 0.15 \times \text{Image}$; $\text{Stroke} = 0.35 \times \text{Clinical} + 0.65 \times \text{Image}$), which have **never been evaluated** on the quarantined 46-patient held-out test set.
- **Prospective Risk = `null`:** RET-Amrita labels are retrospective cross-sectional diagnoses without longitudinal follow-up horizons; `risk_percent` is explicitly `null` in all production API responses, and hardcoded risk lookups (`[5, 25, 50, 85, 98]`) were eliminated.

---

## 4. Verified Systems, Parity, Latency & Hardware Metrics

### 4.1 Numerical Parity (11 Golden Cases: 8 Accepted, 3 Rejected)
- **Field Checks:** **3,532 / 3,532 passed** (0 failures).
- **Object Detection (YOLO11x):** **28 / 28 matched boxes** achieved **IoU = 1.0**; maximum confidence difference = **$7.45 \times 10^{-7}$**.
- **Segmentation (SegFormer-B0):** Relative lesion-area difference = **0.0**; max probability difference = **0.0** (cap $10^{-3}$).
- **Preprocessing & Geometry:** All **43** input tensor comparisons matched; max crop coordinate difference = **0 pixels**; uncropped RetinaScope JPEGs preserved **byte-for-byte**.
- **Max Absolute Probability Differences:**
  - EyeQ (FP16): **$1.29 \times 10^{-3}$** (0.001292 vs. $5 \times 10^{-3}$ cap)
  - EyePACS (FP16): **$1.50 \times 10^{-3}$** (0.001499 vs. $5 \times 10^{-3}$ cap)
  - RETFound (FP32): **$8.94 \times 10^{-8}$** (vs. $10^{-3}$ cap)
  - Clinical Head (FP32): **$0.0$** (vs. $10^{-3}$ cap)

### 4.2 End-to-End Loopback Inference Latency (`http-latency.json`)
Measured sequentially over loopback `POST /inference` across 3 local images (2 warmup rounds + 5 measured rounds per image = 15 timed requests; PyTorch 2.10.0):
- **Native Rust / Core ML:** **359.8 ms median** (359.80 ms), **377.2 ms p95** (377.16 ms)
  - `001_male_65`: median **359.80 ms** (range 354.16–362.19 ms)
  - `moderate_male_65`: median **374.81 ms** (range 369.02–381.33 ms)
  - `rect_moderate_832x512`: median **299.70 ms** (range 298.34–306.90 ms)
- **Rollback Python / MPS:** **550.9 ms median** (550.92 ms), **595.1 ms p95** (595.09 ms)
  - `001_male_65`: median **550.92 ms** (range 549.28–560.32 ms)
  - `moderate_male_65`: median **589.42 ms** (range 585.19–604.93 ms)
  - `rect_moderate_832x512`: median **484.97 ms** (range 481.72–497.03 ms)
- **Verified Speedup:** **1.53$\times$** median speedup (**1.58$\times$** p95 speedup).

### 4.3 Bundle Footprint, Soak Stability & Integration Tests
- **Exported Bundle Footprint:** **1,567,721,453 bytes** (~1.46 GiB) across **19** SHA-256-verified model and metadata files (5 Core ML `.mlpackage` bundles + 4 runtime JSON metadata files).
- **Concurrency Soak:** **234 total requests** (208 `/inference`, 13 `/prepare-retinascope`, 13 `/health`) with up to **16 concurrent clients**; **0 panics**, **0 process restarts**; steady RSS bounded between **329.27 and 336.48 MiB** across the final 6 batches (7.16 MiB range).
- **Integration & Unit Tests:** **105/105** installed-stack integration checks passed (local Gemini contract fixture), **5/5** API gateway tests passed, **13/13** frontend tests passed, typechecks and production build passed.

### 4.4 Hardware & RetinaScope V2 Optical Intake
- **Optical Front-End:** **oDocs Eye Care VisoScope 2.0** — open-source SLS 3D-printed handheld smartphone indirect ophthalmoscopy (SIO) adapter with 20D condensing lens (~45° FOV) and universal sliding mount.
- **Capture Device:** **Samsung Galaxy M53** — 108 MP wide-angle primary sensor with **9-in-1 Nona-Binning** (12 MP effective binned output), f/1.8 aperture for low-light non-mydriatic sensitivity.
- **Local Edge Sync (`RetinaScope V2`):** Local LAN Wi-Fi HTTP + Server-Sent Events (SSE) protocol (`artifacts/api-server/src/routes/retinascope-v2.ts`), constant-time `x-retinascope-key` (`crypto.timingSafeEqual`), atomic `0o600` `.part` write + OS `fsync` + atomic rename, SHA-256 receipt, and **byte-for-byte preservation** of uncropped JPEGs on intake.

---

## 5. Verified Bibliography (11 References)

1. Huazhu Fu et al. Evaluation of retinal image quality assessment networks in different color-spaces. In *MICCAI*, 2019.
2. Varun Gulshan, Lily Peng, Marc Coram, et al. Development and validation of a deep learning algorithm for detection of diabetic retinopathy in retinal fundus photographs. *JAMA*, 2016. DOI: 10.1001/jama.2016.17216.
3. Edward J. Hu, Yelong Shen, Phillip Wallis, et al. LoRA: Low-rank adaptation of large language models. In *ICLR*, 2022.
4. Zhuang Liu, Hanzi Mao, Chao-Yuan Wu, et al. A ConvNet for the 2020s. In *IEEE/CVF CVPR*, 2022. DOI: 10.1109/CVPR52688.2022.01167.
5. Ramprasaath R. Selvaraju, Michael Cogswell, Abhishek Das, et al. Grad-CAM: Visual explanations from deep networks via gradient-based localization. In *IEEE/CVF ICCV*, 2017. DOI: 10.1109/ICCV.2017.74.
6. Ultralytics. Ultralytics YOLO11 model documentation. Ultralytics documentation, 2024.
7. Enze Xie, Wenhai Wang, Zhiding Yu, et al. SegFormer: Simple and efficient design for semantic segmentation with transformers. In *NeurIPS*, 2021.
8. Yukun Zhou, Mark A. Chia, Siegfried K. Wagner, et al. A foundation model for generalizable disease detection from retinal images. *Nature*, 2023. DOI: 10.1038/s41586-023-06555-x.
9. Yi Zhou et al. A benchmark for studying diabetic retinopathy: Segmentation, grading, and transferability. *IEEE Transactions on Medical Imaging*, 2021. DOI: 10.1109/TMI.2020.3037771.
10. oDocs Eye Care. VisoScope 2.0: Open-source smartphone indirect ophthalmoscopy retinal imaging adapter. oDocs Eye Care, 2024.
11. Ryan Poplin, Avinash V. Varadarajan, Katy Blumer, Yun Liu, Michael V. McConnell, Greg S. Corrado, Lily Peng, and Dale R. Webster. Prediction of cardiovascular risk factors from retinal fundus photographs via deep learning. *Nature Biomedical Engineering*, 2, 158–164, 2018. DOI: 10.1038/s41551-018-0195-0.
