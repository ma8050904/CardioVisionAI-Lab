# CardioVision AI — Verified Experimental Log (Ground Truth, Updated Release)

All numbers below are empirically verified from `isef-av-vessel-staging/outputs/PAPER_UPDATE_BRIEF.md`, `isef-av-vessel-staging/outputs/RELEASE_VERIFICATION.md`, and `output/paper_v2/evidence_bundle.json`. Do NOT fabricate or alter any metric.

## Available Verified Figures (in `figures/`)
1. `figures/fig1_latency.pdf` / `.png`: Paired 5-model core loopback `POST /inference` latency across 3 benchmarked local fundus images (15 timed requests; PyTorch 2.10.0). Native Rust/Core ML achieves **359.8 ms median** (`377.2 ms` p95) vs **550.9 ms median** (`595.1 ms` p95) for Python/MPS (**1.53× median speedup**, **1.58× p95**).
2. `figures/fig3_av_avr_validation.pdf` / `.png`: Panel A — Matched `512×512` vs `768×768` MobileNetV2 U-Net ablation across 21 validation eyes on the common 768 grid. Panel B — HRF validation Knudtson Zone B AVR agreement across 9 eyes (`06_dr` recovered at 768; MAE `0.053` expert / `0.065` auto / `0.021` inter-pipeline).
3. `figures/fig4_qualitative_avr.pdf` / `.png`: Qualitative automatic VascX + Zone B AVR overlays: `(a) HRF-AV 06_dr` (DR, Auto AVR `0.643`, `7 A / 8 V`, `100%` Zone B), `(b) HRF-AV 13_h` (Healthy, Auto AVR `0.640`, `10 A / 6 V`, `100%` Zone B), `(c) RITE 28_training` (clipped FOV `64.1% < 90%`, abstained `AVR = null`).
4. `figures/fig2_diagnostic_benchmarks.pdf` / `.png`: Panel A — Verified ocular screening (`EyeQ` Test `0.9779` Macro AUROC, `EyePACS` Val `0.9474` Ref. DR AUROC, `FGADR` Val `0.4440` Mean Dice). Panel B — `RET-Amrita` calibrated 5-feature stacker resolving neural fusion collapse on Dev CV (`N=184`) and Locked Duplicate-Excluded Test (`N=41`).

---

## Table 1: End-to-End Numerical Parity & Aggregate Verification
- `EyeQ Quality` (`FP16 Core ML`, `1×3×256×256`, `55.66 MB`): max abs prob diff `1.29e-3`, cap `5.0e-3`, PASS.
- `EyePACS DR + Grad-CAM` (`FP16 Core ML + Rust`, `1×3×448×448`, `55.66 MB`): max abs prob diff `1.50e-3`, cap `5.0e-3`, PASS.
- `SegFormer-B0 Lesions` (`FP32 Core ML`, `1×3×640×640 -> 1×4×160×160`, `14.87 MB`): max prob / rel area diff `0.0 / 0.0`, cap `1.0e-3`, PASS.
- `YOLO11x Focal Lesions` (`FP32 Core ML`, letterbox `1024`, `227.35 MB`): `28/28` boxes `IoU = 1.0`, conf delta `7.45e-7`, cap `1.0e-3`, PASS.
- `RETFound ViT-L + LoRA` (`FP32 Core ML`, `1×3×224×224`, `1.213 GB`): max abs prob diff `8.94e-8`, cap `1.0e-3`, PASS.
- `VascX Optic Disc (06_dr)` (`Mixed FP16 Core ML`, `1×3×512×512`, `69.69 MB`): Dice `1.000000`, center delta `0.025 px`, diameter delta `0.038 px` vs ONNX Runtime (`RITE/28_training`: Dice `0.999902`, `0.001 px` / `0.000 px`); warm latency `33.98 ms` (`1.82×` vs `61.85 ms` FP32 Core ML, `7.1×` vs `243.47 ms` ORT CPU).
- `768×768 A/V U-Net (06_dr)` (`FP32 Core ML ALL`, `1×3×768×768 -> 1×2×768×768`, `2.56 MB`): max logit delta `9.09e-5` (`ALL`) / `9.51e-5` (`CPU_ONLY`), A/V Dice `0.999997, 0.999988`, warm latency `9.88 ms` (`ALL`).
- `Rust Clinical Head` (`FP32 Native Rust`, `7,789 B`): max abs prob diff `0.0`, cap `1.0e-3`, PASS.
- `Vascular Morphometry` (`Native Rust (Frangi)`): VAD / D0 / wmean / median `< 0.1%` (`0.000% / 0.009%`), PASS.
- `Calibrated Fusion Stacker` (`Native Rust (JSON)`, `2,366 B`): prob / contrib delta across 4 cases `1.39e-17 / 1.11e-16`, cap `1.0e-5`, PASS.
- `Knudtson Zone B Math` (`Native Rust`): CRAE / CRVE / AVR vs Python `< 1.0e-12` (exact), cap `1.0e-9`, PASS.
- `Aggregate`: `3,532/3,532` golden field checks, `11/11` Rust release unit tests (`0.08 s`, `0` warnings), `234`-request concurrency soak (up to 16 clients, `0` panics, steady RSS `329.27–336.48 MiB`), `105/105` integration checks.

## Startup, Bundle Footprint & Full 7-Model E2E Telemetry (Apple Silicon M5, 16 GiB UMA)
- **Active Bundle:** `26` SHA-256-verified files (`models/` `1,564.1 MiB`; unpacked signed `.app` `1,890.0 MiB` — saved `208.0 MiB` vs initial 27-file build `2,098.0 MiB`; removed redundant `140.58 MB` ONNX duplicate + `69.14 MB` saved via mixed-FP16 disc). `codesign --verify --deep --strict` valid on `/Applications/Cardio Vision AI.app`.
- **Cached Packaged Startup (3 consecutive runs):**
  - `verify`: `510 / 425 / 429 ms` (`425–429 ms` steady cached floor bounded by sequential SHA-256 of `1.213 GB` RETFound `weight.bin` across 1 P-core while 25 other files finish concurrently in `< 100 ms`).
  - `core_load+warmup`: `619 / 437 / 432 ms` (`432–437 ms` cached).
  - `time_to_health`: **`863 ms` median** (`1,130 / 863 / 862 ms`, down from `1,397 ms` on 27-file build).
  - `background_avr_ready` (`LazySlot<AvrModels>`): `160 / 155 / 154 ms` post-health (`1,290 / 1,018 / 1,016 ms` since start).
- **Warm 7-Model E2E Latency & Memory:**
  - `RITE 565×584`: **`509.8 ms` median** (`min 500.8 ms`); `RITE/28_training` abstained cleanly (`insufficient_zone_b_coverage`, `67.62%` FOV, `avr: null`, `566.8 ms`).
  - `HRF 3504×2336`: **`1,258.9 ms` median** (`min 1,237.0 ms`); `HRF-AV/06_dr` measured `avr = 0.6358` (`7 A / 6 V`, `CRAE 6.817 px`, `CRVE 10.722 px`, `99.98%` Zone B, disc center within `0.25 px` of Python `0.6432`).
  - Peak RSS: **`2,259.8 MiB`** (`~2.21 GiB`, `-139 MiB` vs `2,398.9 MiB` FP32 disc build).

---

## Table 2: Matched 512×512 vs 768×768 A/V Ablation (107 Eyes: 86 Train / 21 Val, Seed 42) & HRF Zone B AVR
- Datasets: HRF-AV (`45` eyes), LES-AV (`22` eyes), RITE (`40` eyes paired with DRIVE FOV masks). Val split: 9 HRF-AV, 4 LES-AV, 8 RITE. Max green-channel cross-split correlation `0.9410 < 0.985` (0 duplicates).
- 768 Training (PyTorch 2.7.1 MPS, 60 epochs, best epoch 57, batch `4×2=8`): `10.07 min` (vs `4.64 min` at 512), peak `5.41 GiB` MPS driver (vs `2.23 GiB` at 512), `3.56 GiB` live tensors, `1.43 GiB` RSS.
- **Common 768 Grid Validation (21 eyes):**
  - `512×512`: Artery Dice `0.6503`, Vein Dice `0.7214`, Mean A/V Dice `0.6859`, Mean IoU `0.5230`; All centerlines correct `51.31%` / missed `36.30%`; Thin ($\le 2$ px @ 512) visible `88.95%`, correct `32.59%`, missed `56.51%`, swap `18.73%`.
  - `768×768`: Artery Dice **`0.6815`** (`+0.0312`), Vein Dice **`0.7438`** (`+0.0224`), Mean A/V Dice **`0.7126`** (`+0.0267`; HRF-AV `0.6990`, LES-AV `0.7544`, RITE `0.7048`), Mean IoU **`0.5545`** (`+0.0315`); All centerlines correct **`56.26%`** (`+4.95 pp`) / missed **`30.90%`** (`-5.40 pp`); Thin visible **`95.35%`** (`+6.40 pp`), correct **`38.70%`** (`+6.11 pp`), missed **`48.60%`** (`-7.91 pp`), swap **`18.21%`** (`-0.52 pp`).
- **VascX 45 HRF Eyes vs FAU Expert A:** **`45/45` (100%)** acceptance, median center error **`9.3 px`** (`2.5%` disc diameter), median absolute diameter error **`3.9%`**. Single largest Expert A outlier (`02_dr`, `189.1 px`) lay `5.4 px` from Expert B.
- **HRF Validation Zone B AVR (9 eyes):**
  - `512` (Expert Geom): **`8/9`** (`06_dr` abstained at 4A/5V), paired-8 MAE **`0.062`**.
  - `768` (Expert Geom): **`9/9`** (`06_dr` recovered), MAE **`0.053`** (paired 8 & all 9).
  - `768 + Auto VascX`: **`9/9`**, MAE **`0.065`** vs mask-derived reference; inter-pipeline MAE vs 768 Expert Geom = **`0.021`**.
- **All 21 Validation Eyes (Auto Mode):** `14/21` measured (HRF-AV `9/9`; LES-AV `3/4` with 1 `insufficient_vessels`; RITE `2/8` with 6 `insufficient_zone_b_coverage` at `61.8%–82.3% < 90%`). Qualitative examples: `HRF-AV/06_dr` auto AVR `0.643` (`7A/8V`, `100%` Zone B), `HRF-AV/13_h` auto AVR `0.640` (`10A/6V`, `100%` Zone B), `RITE/28_training` abstained (`64.1%` FOV, `AVR = null`).

---

## Table 3 & Table 4: Ocular Screening & RET-Amrita Calibrated Fusion Benchmarks
1. `EyeQ`: Test (`N=1,226`, 848 subj.) Macro AUROC **`0.9779`**, AUPRC **`0.9227`**, F1 **`0.8810`**, Brier `0.1076`, ECE **`0.0152`**.
2. `EyePACS 448px`: Val (`N=3,514`) Referable DR AUROC **`0.9474`** (AUPRC `0.8875`), QWK **`0.7847`**, Macro AUROC `0.8933` (`[a]` test absent).
3. `FGADR SegFormer-B0`: Val (`N=260`) Mean Dice `0.3797` -> **`0.4440`** (EX `0.5368`, HE `0.5214`, SE `0.3899`, MA `0.3279`) (`[b]` `test_images_opened: 0`).
4. `YOLO11x`: external (`DR-15`), runtime parity `28/28 IoU=1.0`, local mAP unverified (`[c]`).
5. `VascX + 768 A/V + Zone B AVR`: `[d]` HRF/RITE linkage, mask-derived caliper ref, `CC BY-NC 4.0`.
6. `RET-Amrita Calibrated 5f Stacker` (`[e]` retrospective, `risk_percent: null`):
   - **Dev Nested 5-Fold CV (`N=184`: 57 CVD, 39 CAD, 26 Stroke):**
     - Hist. Neural Fusion (`cvd_fusion`): CVD `0.6397` (ECE `0.2321`), CAD `0.6030` (`0.1826`), Stroke `0.6760` (`0.2015`).
     - Clinical Only (Age+Sex, L2): CVD `0.7699` (`0.0490`), CAD `0.8094` (`0.0560`), Stroke `0.6092` (`0.0176`).
     - RETFound OOF Raw: CVD `0.6484` (`0.1449`), CAD `0.6460` (`0.1658`), Stroke `0.6429` (`0.2346`).
     - **Calibrated 5f Stacker (Full):** CVD **`0.7694`** (**`0.0475`**), CAD **`0.8046`** (**`0.0599`**), Stroke **`0.6665`** (**`0.0227`**).
     - Calibrated 3f Stacker (No-Demo): CVD `0.6566` (`0.0311`), CAD `0.6375` (`0.0230`), Stroke `0.6329` (`0.0063`).
   - **Locked One-Shot Test — Duplicate-Excluded (`N=41`: 14 CVD, 10 CAD, 6 Stroke):**
     - Clinical Only (Age+Sex): CVD `0.8241` (`0.0877`), CAD `0.9032` (`0.1177`), Stroke `0.6595` (`0.0407`).
     - Legacy Blend (0.85/0.15, 0.35/0.65): CVD `0.8492` (`0.2594`), CAD `0.9097` (`0.2491`), Stroke `0.5667` (`0.2685`).
     - **Calibrated 5f Stacker (Full):** CVD **`0.8333`** (**`0.1354`**), CAD **`0.9065`** (**`0.1056`**), Stroke **`0.7429`** (**`0.0283`**, `9.5×` lower ECE vs legacy blend).
     - Calibrated 3f Stacker (No-Demo): CVD `0.8122` (`0.1394`), CAD `0.8290` (`0.1324`), Stroke `0.7619` (`0.0807`).
   - **Full Locked Test (`N=46`):** CVD `0.8323` (`0.1493`), CAD `0.9056` (`0.0893`), Stroke `0.7546` (`0.0462`).
