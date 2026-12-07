// CardioVision AI — Standalone Academic Scientific Research Manuscript (Typst 0.15+)

#let accent = rgb("#24619e")
#let rule-dark = rgb("#000000")
#let rule-light = rgb("#9ca3af")
#let muted = rgb("#000000")

#set document(
  title: "CardioVision AI: A Local-First Edge Clinical Decision Support System for Retinal Screening, Automatic Zone B AVR, and Oculomics Research",
  author: ("Mohammad Alshourati", "Qais Alhadeed", "Yara Barjawi"),
)

#set page(
  paper: "us-letter",
  margin: (top: 0.70in, bottom: 0.70in, left: 0.70in, right: 0.70in),
  columns: 2,
  numbering: "1",
  number-align: center,
)

#set columns(gutter: 0.28in)

#set text(
  font: "New Computer Modern",
  size: 10pt,
  lang: "en",
  hyphenate: false,
  fill: rgb("#000000"),
)

#set par(
  justify: true,
  leading: 0.54em,
  spacing: 0.55em,
  first-line-indent: (amount: 1em, all: false),
)

#show raw: set text(
  font: ("Menlo", "DejaVu Sans Mono"),
  size: 8.5pt,
  hyphenate: false,
)

#set heading(numbering: "1.1.")
#show heading: set block(sticky: true)

#show heading.where(level: 1): it => {
  set text(size: 11.5pt, weight: "bold", fill: rgb("#000000"))
  block(above: 0.85em, below: 0.55em, sticky: true, it)
}

#show heading.where(level: 2): it => {
  set text(size: 10.2pt, weight: "bold", fill: rgb("#000000"))
  block(above: 0.75em, below: 0.55em, sticky: true, it)
}

#set math.equation(numbering: "(1)", supplement: [Eq.])
#show math.equation.where(block: true): set block(above: 0.72em, below: 0.72em)

#set figure(gap: 0.55em)
#show figure: set block(breakable: false)
#show figure.caption: it => {
  set text(size: 8.5pt, fill: rgb("#000000"))
  set par(justify: true, leading: 0.48em, first-line-indent: 0pt)
  block(width: 100%, inset: (top: 2.5pt, bottom: 2.5pt))[
    #strong[#it.supplement~#context it.counter.display(it.numbering).] #it.body
  ]
}

#show table: set par(justify: false, leading: 0.44em, first-line-indent: 0pt)
#show table: set text(size: 8.4pt, hyphenate: false)

#set enum(indent: 0.35em, body-indent: 0.4em, spacing: 0.35em)
#set list(indent: 0.35em, body-indent: 0.4em, spacing: 0.35em)

#show link: set text(fill: accent)
#show ref: set text(fill: accent)

#let para-head(title) = {
  v(0.38em, weak: true)
  strong[#title.]
  h(0.35em)
}

#let zws = "\u{200B}"
#let nb(s) = box(s)

// Prevent line breaks across explicit '-' inside prose compounds while keeping
// long technical identifiers, URLs, and DOIs breakable at '-' if needed.
#let breakable-ids = (
  "cardiovision-server",
  "retinascope-v2",
  "x-retinascope-key",
  "report-stream",
  "s41551-018-0195-0",
)
#show regex("[\p{L}\p{N},]+(?:-[\p{L}\p{N},]+)+"): it => {
  if it.text in breakable-ids { it } else { box(it) }
}
#show regex("\b(?:A/V|GB/s)\b"): box

// ============================================================================
// Title Banner (Full-Width Parent Scope, Upright Academic Header)
// ============================================================================
#place(
  top + center,
  float: true,
  scope: "parent",
  clearance: 0.85em,
  block(width: 100%)[
    #align(center)[
      #text(size: 14.4pt, weight: "bold", hyphenate: false)[
        CardioVision AI: A Local-First Edge Clinical Decision Support System \
        for Retinal Screening, Automatic Zone B AVR, and Oculomics Research
      ]
      #v(0.62em)
      #text(size: 10.8pt)[
        Mohammad Alshourati #h(2.2em) Qais Alhadeed #h(2.2em) Yara Barjawi
      ]
      #v(0.30em)
    ]
  ],
)

// ============================================================================
// Abstract (Single Classic Academic Paragraph)
// ============================================================================
#block(
  width: 100%,
  inset: (x: 0.04in, top: 0.02in, bottom: 0.06in),
)[
  #align(center)[#text(size: 10.4pt, weight: "bold")[Abstract]]
  #v(0.22em)
  #set text(size: 9.0pt)
  #set par(leading: 0.51em, first-line-indent: 0pt)
  Retinal fundus photography provides a non-invasive window into both ocular pathology and systemic microvasculature, yet existing artificial intelligence pipelines frequently depend on costly tabletop cameras, cloud-hosted inference, and opaque risk scores unsuitable for privacy-sensitive or resource-constrained clinics. We present *CardioVision AI*, an investigational, local-first Clinical Decision Support System (CDSS) and retinal research workstation engineered strictly for human-in-the-loop screening and triage rather than autonomous diagnosis. The platform unites an accessible optical front-end—an oDocs Eye Care VisoScope 2.0 smartphone indirect ophthalmoscopy (SIO) adapter mounted on a Samsung Galaxy M53 (108~MP 9-in-1 Nona-Binning, $f\/1.8$)—with a hardened local area network (LAN) intake service (RetinaScope V2) preserving uncropped JPEGs byte-for-byte, a native Rust and Apple Core ML runtime executing *seven* Core ML models across *26* SHA-256-verified files (*1,890.0~MiB* signed arm64 application bundle), and an offline 4-bit text-only *MedGemma 2 E4B* clinical reporting sidecar. Building on our five-model ocular and oculomics core (EyeQ held-out test Macro AUROC *0.9779*, $N = "1,226"$; EyePACS 448~px validation Referable DR AUROC *0.9474*, $N = "3,514"$; FGADR SegFormer-B0 validation Mean Dice *0.4440*, $N = 260$; RET-Amrita 5-feature L2 and temperature-calibrated stacker locked duplicate-excluded test AUROC *0.8333 CVD / 0.9065 CAD / 0.7429 Stroke*, $N = 41$), we integrate a fully automatic arteriolar-to-venular ratio (AVR) subsystem combining a pinned Eyened *VascX* optic-disc detector (*45/45* HRF eyes accepted; median center error *9.3~px* / 2.5% disc diameter; diameter error *3.9%*; mixed-FP16 Core ML *69.69~MB*, disc Dice *1.000000*, *33.98~ms*), a *768~×~768 MobileNetV2 U-Net* artery/vein (A/V) segmenter (mean A/V Dice *0.7126* vs. 0.6859 at 512~×~512; thin-vessel centerline recovery *38.70%* vs. 32.59%; FP32 Core ML *2.56~MB*, *9.88~ms*), and native Rust *Knudtson Zone B AVR* with explicit protocol abstention (*9/9* HRF measurable vs. 8/9 at 512~×~512; MAE *0.053* expert geometry / *0.065* fully automatic against mask-derived reference; clean abstention on 6/8 clipped RITE eyes). On Apple Silicon M5 (16~GiB unified memory architecture, UMA), all-core zero-copy `mmap` SHA-256 verification and background lazy AVR loading reach #box(`/health`) readiness in *863~ms* median (background AVR ready in *155~ms* post-health) and achieve *509.8~ms* (RITE 565~×~584) and *1,258.9~ms* (HRF 3504~×~2336) warm seven-model end-to-end latency at *2,259.8~MiB* peak resident set size (RSS), establishing a reproducible offline edge workstation strictly enforcing `risk_percent: null` alongside transparent dataset, caliper-reference, and `CC BY-NC 4.0` disclosures.
]

#v(0.2em)

// ============================================================================
// Section 1: Introduction
// ============================================================================
= Introduction <sec:intro>

Diabetic retinopathy (DR) and systemic cardiovascular disease (CVD) remain leading drivers of preventable blindness and premature mortality worldwide. Although deep learning systems can accurately detect referable DR from color fundus photographs [4], deploying automated retinal analysis in primary care and low-resource clinics remains constrained by four persistent barriers: (1)~the capital expense and physical immobility of tabletop mydriatic fundus cameras; (2)~network latency, intermittent connectivity, and patient-privacy liabilities inherent to cloud-hosted inference services; (3)~monolithic diagnostic pipelines that omit image-quality gating, vessel-class separation, or transparent abstention boundaries when retinal anatomy is clipped; and (4)~unconstrained clinical text generators prone to fabricating prospective risk percentages or unavailable microvascular ratios.

To address these barriers without overstating clinical readiness, we developed *CardioVision AI*, an investigational, local-first Clinical Decision Support System (CDSS) and retinal fundus research workstation running natively on Apple Silicon (arm64, macOS~15+). CardioVision AI is explicitly positioned as a human-in-the-loop screening, triage, and oculomics research workstation—neither an autonomous diagnostic replacement nor cleared Software as a Medical Device (SaMD). Every analysis pass gates image gradability before staging DR, localizing retinal micro-lesions, computing automatic Zone B Knudtson arteriolar-to-venular ratio (AVR) with explicit abstention, evaluating exploratory retrospective cardiovascular association indices with prospective clinical risk strictly returned as `null`, and optionally synthesizing guardrail-verified English clinical summaries completely offline.

Our work delivers five verified engineering and scientific contributions:
+ *Accessible Optical-to-Edge Acquisition:* We pair an open-source oDocs Eye Care VisoScope 2.0 smartphone indirect ophthalmoscopy (SIO) adapter [10] and a Samsung Galaxy M53 (108~MP 9-in-1 Nona-Binning sensor, $f\/1.8$) with a hardened local area network (LAN) Hypertext Transfer Protocol / Server-Sent Events (HTTP/SSE) intake service (RetinaScope V2) that preserves uncropped clinical JPEGs byte-for-byte without external cloud transmission.
+ *Automatic VascX + 768~×~768 A/V + Knudtson Zone B AVR with Explicit Abstention:* Advancing beyond single-channel Frangi vesselness (which left AVR unavailable), we train a 768~×~768 MobileNetV2 U-Net [13] for artery/vein (A/V) separation on pinned LES-AV, HRF-AV, and RITE cohorts—lifting mean A/V Dice from 0.6859 to *0.7126* and thin-vessel centerline recovery from 32.59% to *38.70%*—pair it with a pinned Eyened VascX optic-disc detector [2] (*45/45* HRF eyes accepted; 9.3~px median center error), and implement native Rust Knudtson Zone B AVR [8, 16] achieving *9/9* HRF coverage (mean absolute error, MAE, *0.053* expert geometry / *0.065* fully automatic) while returning `avr: null` with machine-readable abstention reasons on clipped field of view (FOV) captures or sparse vessel sets.
+ *Optimized Native Rust / Seven-Model Core ML Runtime:* By combining all-core zero-copy `mmap` SHA-256 verification across 26 pinned files, selective mixed-FP16 Core ML compression for VascX (*69.69~MB*, *33.98~ms*, disc Dice *1.000000*), and #nb[`Mutex`/`Condvar`-synchronized] background lazy loading for AVR models, the signed arm64 bundle (*1,890.0~MiB*, *208.0~MiB* saved) reaches #box(`/health`) in *863~ms* median (background AVR ready in *155~ms*), executes warm seven-model end-to-end (E2E) inference in *509.8–1,258.9~ms* at *2,259.8~MiB* peak resident set size (RSS), and passes *3,532/3,532* golden parity checks, *11/11* Rust release tests, and a 234-request concurrency soak with zero panics.
+ *Calibrated Low-Dimensional Multimodal Fusion and Locked Test Validation:* A SHA-256-verified 5-feature L2 and temperature-calibrated stacker (`fusion_calibrator.json`, 2,366~B) eliminates historical neural fusion collapse for CVD, coronary artery disease (CAD), and Stroke on RET-Amrita nested 5-fold development cross-validation (CV) ($N = 184$: CVD 0.7694, CAD 0.8046, Stroke 0.6665) and locked duplicate-excluded held-out test ($N = 41$: *CVD 0.8333, CAD 0.9065, Stroke 0.7429*; Rust/Python parity $1.39 times 10^(-17)$), while strictly enforcing `risk_percent: null`.
+ *Guardrail-Verified Offline MedGemma Reporting:* An ephemeral 4-bit text-only Apple MLX worker (`MedGemma 2 E4B`, `mlx-lm 0.32.2`) translates stripped diagnostic JavaScript Object Notation (JSON) (\~1.2~KB, zero raw images) into structured clinical prose audited by deterministic post-generation invariants forbidding fabricated prospective risks or numeric AVR claims during abstention.

// ============================================================================
// Section 2: Related Work
// ============================================================================
= Related Work <sec:related_work>

#para-head[Retinal Image Quality, DR Grading, and Lesion Segmentation]
Automated DR screening from color fundus photography achieved clinical-grade sensitivity and specificity in landmark multi-grader studies [4], with performance commonly evaluated via area under the precision–recall curve (AUPRC) and ordinal quadratic weighted kappa (QWK). In portable and non-mydriatic settings, however, glare, defocus, and media opacity severely degrade downstream staging unless ungradable images are filtered upfront. Fu et al. [3] formalized three-class retinal quality assessment (Good, Usable, Reject) via the EyeQ benchmark across complementary color spaces. Modern hierarchical convolutional backbones such as ConvNeXt [9] deliver strong accuracy–latency tradeoffs and integrate cleanly with Gradient-weighted Class Activation Mapping (Grad-CAM) [14] for class-discriminative saliency without architectural alteration. Beyond image-level DR grading, fine-grained lesion annotation benchmarks such as FGADR [18] provide pixel-level masks for hard exudates (EX), soft exudates (SE), microaneurysms (MA), and hemorrhages (HE), supporting dense transformer decoders such as SegFormer [17] and single-stage focal object detectors such as YOLO11 [15].

#para-head[Retinal A/V Separation and Zone B AVR Protocols]
Generalized retinal arteriolar narrowing and venular widening are established microvascular biomarkers associated with chronic hypertension, endothelial dysfunction, and incident stroke. Knudtson et al. [8] and Wong et al. [16] standardized the Central Retinal Arteriolar Equivalent (CRAE), Central Retinal Venular Equivalent (CRVE), and AVR summary formulas by iteratively pairing the six widest arterioles and six widest venules crossing Zone B—the concentric annulus spanning $0.5$ to $1.0$ optic-disc diameters ($D_d$) from the disc margin ($2 R_d$ to $3 R_d$ from disc center). Publicly accessible pixel-annotated A/V datasets—specifically HRF-AV [1, 5], LES-AV [11], and RITE [7]—enable supervised A/V vessel separation using lightweight encoder–decoder architectures such as MobileNetV2 U-Net [13], while specialized optic-disc segmenters such as Eyened VascX [2] automate anatomical reference localization. Because narrow-field fundus photographs frequently truncate Zone B, clinical fidelity requires explicit FOV coverage verification and deterministic abstention rather than silent extrapolation over partial vessel trees.

#para-head[Retinal Foundation Models, Oculomics, and Portable Edge CDSS]
Poplin et al. [12] demonstrated that deep neural networks can infer cardiovascular risk factors and major adverse cardiovascular events (MACE) directly from retinal fundus photographs, reporting an area under the receiver operating characteristic curve (AUROC) of $approx 0.70$. Subsequently, Zhou et al. [19] introduced RETFound, a 304M-parameter Vision Transformer Large (ViT-Large/16) self-supervised on 1.6~million retinal images, which adapts efficiently to small clinical cohorts via Low-Rank Adaptation (LoRA) [6]. On the acquisition side, open-source smartphone indirect ophthalmoscopy hardware such as oDocs VisoScope 2.0 [10] substantially lowers the optical hardware barrier for field screening. CardioVision AI bridges these streams into a single offline Apple Silicon workstation combining verified portable intake, seven-model Core ML ocular and A/V/AVR inference, calibrated low-dimensional multimodal stacking, and guardrail-checked local MedGemma reporting.

// ============================================================================
// Section 3: System Architecture and Methodology
// ============================================================================
= System Architecture and Methodology <sec:method>

== Physical Optical Acquisition and RetinaScope V2 Intake <sec:hardware>

For physical fundus capture, CardioVision AI pairs an *oDocs Eye Care VisoScope 2.0* [10]—an open-source selective laser sintering (SLS) 3D-printed handheld SIO adapter housing a 20D condensing lens (\~45° FOV)—with a *Samsung Galaxy M53* smartphone (108~MP wide camera employing 9-in-1 Nona-Binning to 12~MP effective resolution, $f\/1.8$ aperture). Rather than routing patient photographs through third-party cloud storage, captures transfer over a local Wi-Fi LAN using *RetinaScope V2* (`retinascope-v2.ts`), an HTTP/SSE intake service hardened with constant-time `x-retinascope-key` shared-secret authentication, POSIX `0o600` atomic `.part` temporary writes followed by operating-system `fsync` and atomic rename, cryptographic SHA-256 upload receipts, and verified byte-for-byte preservation of uncropped clinical JPEGs.

== Seven-Model Native Rust / Apple Core ML Runtime and Startup Engineering <sec:runtime>

To eliminate Python interpreter overhead and runtime drift on Apple Silicon (arm64, macOS~15+) with 16~GiB unified memory architecture (UMA), CardioVision AI compiles all seven neural models into Apple Core ML (`.mlpackage`) bundles executed natively from a Rust server (`cardiovision-server`) through a statically compiled Objective-C bridge (`objc/coreml_bridge.m`), alongside native Rust clinical, Frangi morphometry, calibrated fusion, and Knudtson Zone B AVR modules. After removing the redundant 140.58~MB (140,576,714-byte) ONNX duplicate of the optic-disc detector from the macOS application bundle (while preserving the pinned upstream reference copy in staging) and compressing the Core ML optic-disc model to selective mixed FP16, the active macOS asset inventory comprises *26* SHA-256-verified files (`models/`: *1,564.1~MiB*; unpacked signed `.app` bundle: *1,890.0~MiB*, saving *208.0~MiB* relative to the initial 27-file FP32 build):

+ *EyeQ Quality Gating (FP16 Core ML, 55.66~MB):* ConvNeXt-Tiny [9] ($1 times 3 times 256 times 256$, EyeQ `process_without_gb` preprocessing) classifying fundus frames as Good, Usable, or Reject [3] prior to clinical interpretation.
+ *EyePACS DR Staging + Analytical Grad-CAM (FP16 Core ML + Rust, 55.66~MB):* ConvNeXt-Tiny (`Arm_4_Res448`, $1 times 3 times 448 times 448$, logit temperature/bias calibration `[1.0, 2.5, 1.0, 2.0, 1.0]`) exporting both 5-class `logits` and `features_last` ($1 times 768 times 14 times 14$) so native Rust computes exact analytical Grad-CAM saliency maps [14] with zero backpropagation overhead.
+ *SegFormer-B0 Micro-Lesion Segmentation (FP32 Core ML, 14.87~MB):* Fine-tuned on FGADR [17, 18] ($1 times 3 times 640 times 640 -> 1 times 4 times 160 times 160$) with validation-calibrated per-class thresholds ($t_("EX") = 0.811$, $t_("SE") = 0.808$, $t_("MA") = 0.636$, $t_("HE") = 0.850$), also providing MA/HE dark-lesion masks to prevent false vessel responses during Frangi vascular morphometry.
+ *YOLO11x Focal Lesion Detection (FP32 Core ML, 227.35~MB):* Ultralytics `yolo11x` [15] (letterboxed $1024 times 1024$, four lesion classes), explicitly flagged across the registry, user interface, and paper as an _unverified external asset_ pending local mean average precision (mAP) validation.
+ *RETFound ViT-Large + LoRA (FP32 Core ML, 1.213~GB):* 304M-parameter ViT-Large/16 [19] with Fold-0 LoRA adaptation [6] ($1 times 3 times 224 times 224$) emitting exploratory retrospective CVD, CAD, and Stroke logits.
+ *VascX Optic-Disc Detector (Mixed-FP16 Core ML, 69.69~MB):* Derived from the pinned Eyened `disc_may26.onnx` ConvNeXtV2 detector [2] (commit `9a402c06`, SHA-256 `8e392791...`, `CC BY-NC 4.0`), consuming $1 times 3 times 512 times 512$ ImageNet-normalized circular-FOV crops (with exact rank-4 separable pooling replacing the ONNX rank-6 `AdaptiveAvgPool2d` lowering). Direct FP16 conversion overflowed ConvNeXtV2 Global Response Normalization (GRN) layers (`max_abs_delta = 11.27`). Selective mixed-precision export (`FP16ComputePrecision` with an operator selector retaining GRN, reduction, and normalization ops in FP32 while storing all convolution and matrix-multiplication weights in FP16) halved storage (*138.83~MB → 69.69~MB*, saving *69.14~MB*), accelerated warm inference 1.82× (*61.85~ms → 33.98~ms*; 7.1× faster than 243.47~ms ONNX Runtime CPU), and preserved exact geometry (disc mask Dice *1.000000* on HRF `06_dr`, 0.025~px center / 0.038~px diameter error; Dice *0.999902* on RITE `28_training`, 0.001~px center / 0.000~px diameter error).
+ *768~×~768 MobileNetV2 U-Net A/V Segmenter (FP32 Core ML, 2.56~MB):* Compact encoder–decoder [13] ($1 times 3 times 768 times 768 -> 1 times 2 times 768 times 768$, warm median *9.88~ms*) emitting two independent sigmoid channels (`artery`, `vein`; threshold $"logit" >= 0$) so arteriovenous crossings retain simultaneous dual-class labels. Alongside the seven Core ML bundles, native Rust executes the `ClinicalHead` GELU multi-layer perceptron (7,789~B), the calibrated multimodal fusion stacker (2,366~B), and Frangi Hessian vascular morphometry—computing vessel area density (VAD), vessel length density (VLD), fractal dimension $D_0$, tortuosity, and mean caliber.

#para-head[Startup Engineering and Background Lazy AVR Loading]
At process launch, `manifest.rs` dispatches fail-closed SHA-256 integrity checks across all available CPU cores (worker pool clamped `1..16`, saturating all 10 Apple Silicon M5 cores) using zero-copy `mmap` and `madvise(MADV_SEQUENTIAL)` inside `coreml_bridge.m`. Because cryptographic SHA-256 is inherently sequential within a single file, streaming the *1.213~GB* RETFound `weight.bin` on one M5 performance core (\~2.85~GB/s hardware crypto throughput) establishes a tight empirical verification floor of *425–429~ms*, while the remaining 25 pinned files finish concurrently in \<100~ms. Immediately after synchronous loading and warmup of the five core ocular/oculomics models (#nb[432–437~ms]), `cardiovision-server` opens `/health` in *863~ms* cached median (down from 1,397~ms on the 27-file build) and spawns a background thread that loads and warms `optic_disc` and `av_vessel` (#nb[154–155~ms] post-health) into a #nb[`Mutex`/`Condvar`-synchronized] `LazySlot<AvrModels>`. Any early `/inference` request blocks cleanly on the condition variable until readiness with zero race conditions or dropped payloads.

== Automatic Optic-Disc Detection, 768~×~768 A/V Segmentation, and Knudtson Zone B AVR <sec:avr_method>

#para-head[Dataset Curation and Matched Resolution Training]
We consolidated three public, no-login retinal A/V datasets pinned by archive SHA-256: *LES-AV* (22 eyes) [11], *HRF-AV* (45 eyes) [1, 5], and *RITE* (40 eyes paired pixel-for-pixel with DRIVE FOV masks) [7], totaling *107* fundus images partitioned into *86* training and *21* validation images (seed~42: 9 HRF-AV, 4 LES-AV, and 8 RITE in validation). Conservative numeric grouping and cross-split duplicate screening confirmed zero exact or near-duplicate overlap across splits (maximum normalized green-channel thumbnail correlation $0.9410 < 0.985$). Ambiguous HRF green pixels, uncertain white vessel labels, and out-of-FOV pixels are excluded from training loss and evaluation using Dice and intersection over union (IoU) metrics. Holding model architecture, ImageNet initialization, training split, and effective batch size ($4 times 2 = 8$) strictly constant under PyTorch 2.7.1 with Apple Metal Performance Shaders (MPS), we trained matched 512~×~512 (4.64~min, peak 2.23~GiB MPS driver allocation) and 768~×~768 (10.07~min over 60 epochs, best epoch~57, peak *5.41~GiB* MPS driver, *3.56~GiB* live MPS tensors, *1.43~GiB* process RSS on Apple M5) MobileNetV2 U-Nets on FOV-cropped, aspect-ratio-preserved, bilinearly resized canvases with ImageNet RGB normalization and no contrast-limited adaptive histogram equalization (CLAHE).

#para-head[VascX Quality Gates and Knudtson Zone B Protocol]
Given a native color fundus photograph, `src/cv/avr.rs` verifies color, contrast, and spatial resolution sanity, extracts the circular retinal aperture via trimmed algebraic circle fitting, warps the aperture to $1024 times 1024$ and resizes to $512 times 512$ for `optic_disc.mlpackage`, and enforces *six* deterministic disc acceptance gates: (i)~mean component probability $>= 0.80$; (ii)~area-equivalent diameter spanning #nb[$3.5%$–$32%$] of fundus diameter; (iii)~no competing connected component reaching $>= 50%$ of the primary component area; (iv)~$>= 97%$ of component pixels lying inside the retinal FOV; (v)~minor-to-major covariance eigenvalue ratio $>= 0.18$; and (vi)~valid image grid bounds.

Accepted disc geometry $(x_d, y_d, D_d)$ with radius $R_d = D_d / 2$ maps onto the 768~×~768 A/V coordinate frame to define *Zone B* ($2 R_d <= r <= 3 R_d$, corresponding to $0.5$–$1.0 thin D_d$ from the optic-disc margin) [16]. Distinct 8-connected Zhang–Suen skeleton strands crossing the $2.5 thin R_d$ midline ($[2.45 thin R_d, 2.55 thin R_d]$) are measured by the median of perpendicular bilinear mask transects sampled at $0.25$~px step size, explicitly excluding branch junctions, FOV exits, and opposite-class crossings. The six widest qualifying arterioles and six widest qualifying venules are aggregated via Knudtson's iterative widest-with-narrowest pairing equations [8]:
$ w'_("A") = 0.88 (w_1^2 + w_2^2)^(1/2), quad w'_("V") = 0.95 (w_1^2 + w_2^2)^(1/2), \ "AVR" = "CRAE" / "CRVE". $ <eq:knudtson>

#para-head[Explicit Clinical Abstention]
Rather than extrapolating unreliable vessel ratios from truncated fields or degraded captures, the Rust engine returns `avr: null` accompanied by a machine-readable `status` and human-readable `reason` under four deterministic conditions: (1)~`invalid_fundus` when color/contrast sanity checks fail; (2)~`disc_unavailable` when VascX acceptance gates reject the optic disc; (3)~`insufficient_zone_b_coverage` when less than 90% of analytical Zone B lies inside the retinal FOV; and (4)~`insufficient_vessels` when fewer than six qualifying arterioles or six qualifying venules satisfy measurement rules. All four states propagate directly into the API JSON payload, the React clinical dashboard, and the reporting sidecar guardrails.

== Calibrated Multimodal Fusion and Offline MedGemma 2 E4B Sidecar <sec:multimodal>

On the RET-Amrita cohort ($N = 184$ development records: 57 CVD, 39 CAD, 26 Stroke; 46-record held-out test set quarantined until model freeze), leak-free nested 5-fold outer / 4-fold inner CV replaced a collapsing high-dimensional neural fusion head with a *5-feature L2-regularized and temperature-calibrated logistic stacker* combining `age`, `sex_male`, and three raw out-of-fold (OOF) RETFound logits, paired with a *3-feature no-demographics fallback* serialized in `fusion_calibrator.json` (2,366~B):
$ hat(p)_t = sigma(a_t (beta_(0,t) + beta_t^top z_t) + b_t), quad z_(i,t) = (x_i - mu_(i,t)) / sigma_(i,t), $ <eq:calibrated_stacker>
where $sigma(dot.c)$ denotes the logistic sigmoid, $z_(i,t)$ standardizes feature $x_i$ using training-fold statistics $(mu_(i,t), sigma_(i,t))$, and $(a_t, b_t)$ are post-hoc temperature calibration parameters minimizing 10-bin expected calibration error (ECE) for target $t in {"CVD", "CAD", "Stroke"}$. Because RET-Amrita encodes cross-sectional retrospective labels rather than longitudinal incidence, the API strictly preserves `risk_percent: null` and `is_calibrated_clinical_risk: false`.

For optional local narrative synthesis, `cardiovision-server` exposes `POST /report-stream` behind a single-slot concurrency semaphore that launches an ephemeral 4-bit text-only *MedGemma 2 E4B* worker under Apple MLX (`mlx-lm 0.32.2`, vision and audio towers stripped). The worker consumes only a \~1.2~KB stripped diagnostic metrics JSON (zero raw or base64 fundus images). Deterministic post-generation guardrails validate strict JSON schema conformance, allowlisted clinical guideline identifiers, absence of internal model names or raw JSON keys, non-diagnostic framing, prohibition of prospective #nb[5- or 10-year] cardiovascular risk claims while `risk_percent` is `null`, and strict prohibition of numeric AVR mentions whenever `avr.status != "measured"` or `avr.avr` is `null`.

// ============================================================================
// Section 4: Experimental Results
// ============================================================================
= Experimental Results <sec:experiments>

== Numerical Parity, Startup Speed, Latency, and Soak Stability <sec:systems_results>

// Table 1: Full-width parity table
#figure(
  placement: top,
  scope: "parent",
  table(
    columns: (2.25fr, 1.5fr, 1.9fr, 2.35fr, 1.15fr, 0.72fr),
    stroke: none,
    align: (left, left, left, left, center, center),
    inset: (x: 4.5pt, y: 3.6pt),
    table.hline(stroke: 0.9pt + rule-dark),
    table.header(
      [*Component*], [*Precision*], [*Verification Scope*], [*Observed Max Diff / Metric*], [*Cap*], [*Status*],
    ),
    table.hline(stroke: 0.5pt + rule-dark),
    [EyeQ Quality], [FP16 (Core ML)], [Max abs. prob. diff], [$1.29 times 10^(-3)$], [$5.0 times 10^(-3)$], [PASS],
    [EyePACS DR + Grad-CAM], [FP16 (Core ML + Rust)], [Max abs. prob. diff], [$1.50 times 10^(-3)$], [$5.0 times 10^(-3)$], [PASS],
    [SegFormer-B0 Lesions], [FP32 (Core ML)], [Max prob / Rel. area], [0.0 / 0.0], [$1.0 times 10^(-3)$], [PASS],
    [YOLO11x Focal Lesions], [FP32 (Core ML)], [28/28 IoU / Conf. $Delta$], [IoU = 1.0 / $7.45 times 10^(-7)$], [$1.0 times 10^(-3)$], [PASS],
    [RETFound ViT-L + LoRA], [FP32 (Core ML)], [Max abs. prob. diff], [$8.94 times 10^(-8)$], [$1.0 times 10^(-3)$], [PASS],
    [VascX Optic Disc (`06_dr`)], [Mixed FP16 (Core ML)], [Dice / Ctr / Diam $Delta$], [1.000000 / 0.025 / 0.038~px], [$>= 0.999$ / \<0.5], [PASS],
    [768~×~768 A/V U-Net (`06_dr`)], [FP32 (Core ML `ALL`)], [Max logit $Delta$ / A,V Dice], [$9.09 times 10^(-5)$ / 0.999997, 0.999988], [$1.0 times 10^(-3)$], [PASS],
    [Rust Clinical Head], [FP32 (Native Rust)], [Max abs. prob. diff], [0.0], [$1.0 times 10^(-3)$], [PASS],
    [Vascular Morphometry], [Native Rust (Frangi)], [VAD / $D_0$ / wmean / med.], [0.000% / 0.009%], [\<0.1%], [PASS],
    [Calibrated Fusion Stacker], [Native Rust (JSON)], [Prob / Contrib (4 cases)], [$1.39 times 10^(-17)$ / $1.11 times 10^(-16)$], [$1.0 times 10^(-5)$], [PASS],
    [Knudtson Zone B Math], [Native Rust], [CRAE/CRVE/AVR vs. Py.], [\<$1.0 times 10^(-12)$ (exact)], [$1.0 times 10^(-9)$], [PASS],
    table.hline(stroke: 0.45pt + rule-light),
    [*Aggregate Verification*], [*7-Model Runtime*], [*Golden + Release Tests*], [*3,532/3,532 golden; 11/11 Rust*], [*0 fail*], [*PASS*],
    table.hline(stroke: 0.9pt + rule-dark),
  ),
  caption: [End-to-end numerical parity between the native Rust / Apple Core ML runtime and reference PyTorch, ONNX Runtime, and Python implementations across all seven neural models and native analytical modules.],
) <tab:parity>

@tab:parity reports numerical parity across all seven Core ML models and native analytical Rust modules. Every one of the *3,532/3,532* core golden field assertions and *11/11* Rust release unit tests (0.08~s, zero compiler warnings—covering exact Knudtson $< 1.0 times 10^(-12)$ parity, all four Zone B abstention gates, and concurrent `LazySlot` AVR synchronization) passed cleanly.

// Figure 1: Single-column latency benchmark
#figure(
  placement: bottom,
  image("fig1_latency.png", width: 100%),
  caption: [Paired five-model core loopback `POST /inference` latency across three local fundus benchmarks (15 timed requests; PyTorch 2.10.0). Native Rust / Core ML achieves 359.8~ms median (377.2~ms p95) versus 550.9~ms median (595.1~ms p95) for Python / MPS (1.53× speedup).],
) <fig:latency>

As shown in @fig:latency, the five-model core executes in *359.8~ms* median (1.53× faster than Python/MPS; 363.39–394.91~ms with Frangi morphometry and calibrated stacking) and completed a *234-request* concurrency soak (up to 16 simultaneous clients) with zero panics and steady RSS of 329.27–336.48~MiB. Extending to the complete seven-model pipeline (adding 768~×~768 A/V at *9.88~ms* warm and mixed-FP16 VascX at *33.98~ms* warm) on Apple Silicon M5 (16~GiB UMA) yields the following verified deployment metrics:
- *Optimized Startup (3 consecutive cached boots, packaged 26-file app):* All-core zero-copy `mmap` SHA-256 verification completes in #nb[*425–429~ms*] (Runs 1–3: 510 / 425 / 429~ms), synchronous five-model load and warmup take #nb[*432–437~ms*] (Runs 1–3: 619 / 437 / 432~ms), and `/health` readiness is reached in *863~ms* median (Runs 1–3: 1,130 / 863 / 862~ms; reduced from 1,397~ms on the 27-file build). Background AVR loading and warmup finish in #nb[*154–155~ms*] post-health (Runs 1–3: 160 / 155 / 154~ms; #nb[*1,016–1,018~ms*] since process start for cached boots).
- *Full Seven-Model Warm E2E Latency and Peak Memory:* Median warm end-to-end latency is *509.8~ms* (min 500.8~ms) on RITE (565~×~584) and *1,258.9~ms* (min 1,237.0~ms) on full-resolution HRF (3504~×~2336), with peak RSS bounded at *2,259.8~MiB* (\~2.21~GiB, saving 139~MiB relative to the FP32 optic-disc build at 2,398.9~MiB).
- *Signed Production Application Bundle:* Packaging `Cardio Vision AI.app` verified all 26 SHA-256 digests in `afterPack`, passed `codesign --verify --deep --strict`, trimmed unpacked footprint by *208.0~MiB* (2,098.0~MiB → *1,890.0~MiB*), and booted cleanly from #box(raw("/Applications"))#raw("/Cardio Vision AI.app") with all eight manifest components reporting ready.

== Retinal A/V Resolution Ablation and Automatic Zone B AVR <sec:av_avr_results>

// Table 2: Full-width A/V + AVR comparison table
#figure(
  placement: top,
  scope: "parent",
  table(
    columns: (2.2fr, 0.78fr, 0.72fr, 0.78fr, 0.78fr, 1.55fr, 2.5fr),
    stroke: none,
    align: (left, right, right, right, right, center, left),
    inset: (x: 4.5pt, y: 3.6pt),
    table.hline(stroke: 0.9pt + rule-dark),
    table.header(
      [*Resolution / Pipeline*], [*Artery Dice*], [*Vein Dice*], [*Mean Dice*], [*Mean IoU*], [*Thin Correct / Missed*], [*HRF AVR Coverage & MAE*],
    ),
    table.hline(stroke: 0.5pt + rule-dark),
    [512~×~512 (Matched Grid, 21 Val)], [0.6503], [0.7214], [0.6859], [0.5230], [32.59% / 56.51%], [8/9; MAE 0.062 (paired 8, exp. disc)],
    [*768~×~768 (Expert Geometry)*], [*0.6815*], [*0.7438*], [*0.7126*], [*0.5545*], [*38.70% / 48.60%*], [*9/9; MAE 0.053* (paired 8 & all 9)],
    [*768~×~768 + Auto VascX Disc*], [*0.6815*], [*0.7438*], [*0.7126*], [*0.5545*], [*38.70% / 48.60%*], [*9/9; MAE 0.065* (vs. exp.: 0.021)],
    table.hline(stroke: 0.9pt + rule-dark),
  ),
  caption: [Matched 512~×~512 versus 768~×~768 MobileNetV2 U-Net validation comparison on the common 768 grid (21 validation eyes: 9 HRF-AV, 4 LES-AV, 8 RITE) and HRF Knudtson Zone B AVR agreement against the mask-derived expert reference.],
) <tab:av_avr>

// Figure 2: A/V ablation + HRF AVR plot
#figure(
  placement: top,
  scope: "parent",
  image("fig3_av_avr_validation.png", width: 100%),
  caption: [*Panel A:* Matched 512~×~512 versus 768~×~768 MobileNetV2 U-Net ablation across 21 validation eyes on the common 768 grid, showing $+0.0267$ Mean A/V Dice gain, $+6.11$~pp thin-vessel correct-class recovery, and $-7.91$~pp reduction in missed thin vessels. *Panel B:* HRF validation Knudtson Zone B AVR across all 9 eyes; 768~×~768 recovers `06_dr` (where 512~×~512 abstained at 4~A / 5~V) and tracks the mask-derived reference closely under both expert geometry (MAE 0.053) and fully automatic VascX detection (MAE 0.065; inter-pipeline auto vs. expert MAE 0.021).],
) <fig:av_avr>

// Figure 3: Qualitative overlays
#figure(
  placement: top,
  scope: "parent",
  image("fig4_qualitative_avr.png", width: 100%),
  caption: [Verified automatic VascX optic-disc detection and Knudtson Zone B AVR overlays (white circle: disc margin; yellow rings: Zone B $0.5$–$1.0 thin D_d$; red/blue markers: top-6 qualifying arterioles/venules). *(a)* `HRF-AV 06_dr` (DR, recovered at 768~×~768: Auto AVR 0.643, 7~A / 8~V, 100% Zone B). *(b)* `HRF-AV 13_h` (Healthy: Auto AVR 0.640, 10~A / 6~V, 100% Zone B). *(c)* `RITE 28_training`: explicit abstention (`AVR = null`) because analytical Zone B FOV coverage (64.1%) lies below the 90% protocol threshold.],
) <fig:qual_avr>

@tab:av_avr, @fig:av_avr, and @fig:qual_avr detail the matched resolution ablation and automatic Zone B AVR validation:
- *Resolution Impact (512~×~512 vs. 768~×~768):* Raising input resolution to 768~×~768 increased Artery Dice from 0.6503 to *0.6815* ($+0.0312$), Vein Dice from 0.7214 to *0.7438* ($+0.0224$), Mean A/V Dice from 0.6859 to *0.7126* ($+0.0267$; per-source 768~×~768 Mean A/V Dice: HRF-AV 0.6990, LES-AV 0.7544, RITE 0.7048), and Mean IoU from 0.5230 to *0.5545* ($+0.0315$). Across all native centerlines, correct-class-only recovery rose from 51.31% to *56.26%* ($+4.95$~pp) while missed centerlines fell from 36.30% to *30.90%* ($-5.40$~pp). On thin native centerlines ($<= 2$~px equivalent at 512~×~512), input-scale visibility improved from 88.95% to *95.35%* ($+6.40$~pp), correct-class-only recovery rose from 32.59% to *38.70%* ($+6.11$~pp), missed points declined from 56.51% to *48.60%* ($-7.91$~pp), and single-class A/V swap rate edged down from 18.73% to *18.21%* ($-0.52$~pp).
- *VascX Optic-Disc Geometry (45 HRF Eyes):* Evaluated against Friedrich-Alexander-Universität (FAU) Expert~A annotations [1], VascX accepted *45/45 (100%)* HRF eyes with a median center error of *9.3~px* (2.5% of reference disc diameter) and median absolute diameter error of *3.9%*. The largest single Expert~A outlier (`02_dr`, 189.1~px) fell only *5.4~px* from Expert~B; all primary summary statistics strictly retain Expert~A.
- *Zone B AVR Agreement, Abstention, and Native Rust E2E Parity:* On the nine HRF validation eyes, 768~×~768 achieved *9/9* measurable coverage—recovering `06_dr`, where 512~×~512 detected only 4~A / 5~V and abstained—while lowering paired-8 MAE from 0.062 (512~×~512) to *0.053* (768~×~768 expert geometry across both paired-8 and all 9 eyes). Fully automatic 768~×~768 + VascX achieved *0.065* MAE across all 9 eyes, with a mean absolute inter-pipeline discrepancy of only *0.021* between automatic and expert-geometry AVR. Across the full 21-image validation split in automatic mode, *14/21* eyes were measured (HRF-AV 9/9; LES-AV 3/4 with one `insufficient_vessels`; RITE 2/8) while *6/8* narrow-field RITE eyes cleanly abstained (`insufficient_zone_b_coverage`; published DRIVE FOV coverage 61.8%–82.3% \< 90%). In live native Rust/Core ML execution, `HRF-AV/06_dr` produced `status: "measured"` with AVR *0.6358* (7~A / 6~V, CRAE 6.817~px, CRVE 10.722~px, Zone B coverage 99.98%, disc center within 0.25~px of Python `0.6432`), and `RITE/28_training` cleanly abstained (`insufficient_zone_b_coverage`, 67.62% FOV coverage, `avr: null`, 566.8~ms).

== Ocular Screening and RET-Amrita Calibrated Fusion Benchmarks <sec:ocular_results>

@tab:diagnostic, @fig:benchmarks, and @tab:ret_amrita summarize ocular screening and retrospective cardiovascular association benchmarks across the integrated workstation. On the EyeQ held-out test set ($N = "1,226"$, 848 subjects), quality gating attained *0.9779* Macro AUROC, *0.9227* Macro AUPRC, *0.8810* Macro F1, 0.1076 Brier score, and *0.0152* ECE. On EyePACS 448px validation ($N = "3,514"$), DR staging achieved *0.9474* Referable DR ($>=$ Grade~2) AUROC (*0.8875* AUPRC), *0.7847* QWK, and *0.8933* Macro AUROC. On FGADR validation ($N = 260$), threshold calibration improved SegFormer-B0 Mean Dice from 0.3797 to *0.4440* (EX 0.5368, HE 0.5214, SE 0.3899, MA 0.3279).

// Table 3: Unified subsystem benchmark summary with [a]-[e] disclosures
#figure(
  placement: top,
  scope: "parent",
  block(width: 100%)[
    #table(
      columns: (1.5fr, 1.42fr, 1.38fr, 2.75fr, 1.55fr),
      stroke: none,
      align: (left, left, left, left, left),
      inset: (x: 4.5pt, y: 3.6pt),
      table.hline(stroke: 0.9pt + rule-dark),
      table.header(
        [*Component*], [*Precision & Input*], [*Dataset & Split ($N$)*], [*Verified Clinical / Research Metrics*], [*Verification Status*],
      ),
      table.hline(stroke: 0.5pt + rule-dark),
      [*1. EyeQ Quality* (ConvNeXt-Tiny)],
      [FP16 Core ML; $1 times 3 times 256 times 256$],
      [EyeQ Held-Out Test ($N = "1,226"$, 848 subj.)],
      [*Test:* Macro AUROC *0.9779*, Macro AUPRC *0.9227*, Macro F1 *0.8810*, Brier 0.1076, ECE *0.0152*],
      [*VERIFIED* (Held-Out Test)],
      [*2. EyePACS DR + Grad-CAM*],
      [FP16 Core ML + Rust CAM; 448~×~448],
      [EyePACS Validation ($N = "3,514"$)],
      [*Val:* Referable DR ($>=$G2) AUROC *0.9474*, AUPRC *0.8875*; QWK *0.7847*, Macro AUROC *0.8933*],
      [*VERIFIED WITH LIMITATIONS* [a]],
      [*3. SegFormer-B0 Lesions*],
      [FP32 Core ML; 640~×~640],
      [FGADR Validation Only ($N = 260$)],
      [*Val Mean Dice:* 0.3797 → *0.4440* (calibrated): EX 0.5368, HE 0.5214, SE 0.3899, MA 0.3279],
      [*VERIFIED WITH LIMITATIONS* [b]],
      [*4. YOLO11x Focal Lesions*],
      [FP32 Core ML; letterbox 1024],
      [External (`DR-15`, 2026-06-21)],
      [None locally verified (runtime parity: 28/28 boxes IoU = 1.0)],
      [*UNVERIFIED EXTERNAL ASSET* [c]],
      [*5. VascX + 768 A/V + Zone B AVR*],
      [Mixed FP16 + FP32 Core ML + Rust],
      [HRF (45 disc / 9 AVR), LES (4), RITE (8)],
      [Disc *45/45* (9.3~px err); A/V Dice *0.7126*; HRF AVR *9/9*, MAE *0.053* (exp) / *0.065* (auto)],
      [*VERIFIED WITH LIMITATIONS* [d]],
      [*6. RETFound + Clinical + 5f Stacker*],
      [FP32 Core ML + Native Rust JSON],
      [RET-Amrita Dev CV (184) & Locked Test (41)],
      [*Test ($N = 41$):* CVD *0.8333* (ECE 0.1354), CAD *0.9065* (ECE 0.1056), Stroke *0.7429* (ECE 0.0283)],
      [*EXPLORATORY RESEARCH ONLY* [e]],
      table.hline(stroke: 0.9pt + rule-dark),
    )
    #v(0.45em)
    #block(width: 100%, inset: (x: 2pt))[
      #set text(size: 8.0pt, fill: rgb("#000000"))
      #set par(justify: true, leading: 0.48em, first-line-indent: 0pt)
      *Evaluation Disclosures:*
      [a]~EyePACS 448px held-out test metrics are absent from the repository.
      [b]~FGADR held-out test remains unevaluated (`test_images_opened: 0`).
      [c]~YOLO11x external asset lacks local mAP and confusion-matrix logs.
      [d]~HRF and RITE omit patient-level linkage metadata beyond image IDs; AVR reference is mask-derived rather than independent human caliper; VascX weights carry `CC BY-NC 4.0`.
      [e]~RET-Amrita reflects retrospective cross-sectional diagnoses without smoking, blood pressure, lipids, or glycated hemoglobin (HbA1c); `risk_percent` remains strictly `null`.
    ]
    #v(4pt)
  ],
  caption: [Unified benchmark summary across all CardioVision AI subsystems with explicit split, evaluation, and licensing disclosures.],
) <tab:diagnostic>

// Figure 4: Ocular & RET-Amrita benchmarks
#figure(
  placement: top,
  scope: "parent",
  image("fig2_diagnostic_benchmarks.png", width: 100%),
  caption: [*Panel A:* Verified ocular screening performance across EyeQ Held-Out Test ($N = "1,226"$), EyePACS 448px Validation ($N = "3,514"$), and FGADR SegFormer-B0 Validation ($N = 260$). *Panel B:* RET-Amrita retrospective cardiovascular association benchmarks demonstrating that the frozen 5-feature L2 and temperature-calibrated stacker resolves prior neural fusion collapse on nested 5-fold development CV ($N = 184$) and generalizes cleanly on the duplicate-excluded locked test set ($N = 41$).],
) <fig:benchmarks>

On RET-Amrita, the historical neural fusion head (`cvd_fusion`) exhibited severe small-sample overfitting and miscalibration on nested 5-fold development CV ($N = 184$: CVD AUROC 0.6397 / ECE 0.2321, CAD 0.6030 / 0.1826, Stroke 0.6760 / 0.2015). Replacing it with the frozen 5-feature L2 and temperature-calibrated stacker restored discrimination and calibration on development CV (*0.7694* CVD / ECE *0.0475*, *0.8046* CAD / ECE *0.0599*, *0.6665* Stroke / ECE *0.0227*). On the quarantined duplicate-excluded locked test set ($N = 41$), the calibrated 5-feature stacker outperformed the Clinical-only baseline on all three endpoints (*0.8333* vs. 0.8241 CVD, *0.9065* vs. 0.9032 CAD, *0.7429* vs. 0.6595 Stroke) while reducing Stroke 10-bin ECE by 9.5× relative to the legacy linear blend (0.0283 vs. 0.2685). Results on the full $N = 46$ test split remained closely aligned (0.8323 CVD, 0.9056 CAD, 0.7546 Stroke AUROC; ECE 0.1493 / 0.0893 / 0.0462).

// Table 4: RET-Amrita complete AUROC + ECE table (placed at top of next page after Fig 4 so Section 5 starts cleanly underneath)
#pagebreak(weak: true)
#figure(
  placement: top,
  scope: "parent",
  table(
    columns: (2.8fr, 1.05fr, 0.9fr, 1.05fr, 0.9fr, 1.15fr, 0.95fr),
    stroke: none,
    align: (left, right, right, right, right, right, right),
    inset: (x: 4.5pt, y: 3.6pt),
    table.hline(stroke: 0.9pt + rule-dark),
    table.header(
      [*RET-Amrita Model / Split*], [*CVD AUROC*], [*CVD ECE*], [*CAD AUROC*], [*CAD ECE*], [*Stroke AUROC*], [*Stroke ECE*],
    ),
    table.hline(stroke: 0.5pt + rule-dark),
    table.cell(colspan: 7, align: left)[_Development Nested 5-Fold CV ($N = 184$: 57 CVD, 39 CAD, 26 Stroke)_],
    [Hist. Neural Fusion (`cvd_fusion`)], [0.6397], [0.2321], [0.6030], [0.1826], [0.6760], [0.2015],
    [Clinical Only (Age + Sex, L2)], [0.7699], [0.0490], [0.8094], [0.0560], [0.6092], [0.0176],
    [RETFound OOF Raw], [0.6484], [0.1449], [0.6460], [0.1658], [0.6429], [0.2346],
    [*Calibrated 5f Stacker (Full)*], [*0.7694*], [*0.0475*], [*0.8046*], [*0.0599*], [*0.6665*], [*0.0227*],
    [Calibrated 3f Stacker (No-Demo)], [0.6566], [0.0311], [0.6375], [0.0230], [0.6329], [0.0063],
    table.hline(stroke: 0.45pt + rule-light),
    table.cell(colspan: 7, align: left)[_Locked One-Shot Test — Duplicate-Excluded ($N = 41$: 14 CVD, 10 CAD, 6 Stroke; Full $N = 46$ in text)_],
    [Clinical Only (Age + Sex)], [0.8241], [0.0877], [0.9032], [0.1177], [0.6595], [0.0407],
    [Legacy Blend (0.85/0.15, 0.35/0.65)], [0.8492], [0.2594], [0.9097], [0.2491], [0.5667], [0.2685],
    [*Calibrated 5f Stacker (Full)*], [*0.8333*], [*0.1354*], [*0.9065*], [*0.1056*], [*0.7429*], [*0.0283*],
    [Calibrated 3f Stacker (No-Demo)], [0.8122], [0.1394], [0.8290], [0.1324], [0.7619], [0.0807],
    table.hline(stroke: 0.9pt + rule-dark),
  ),
  caption: [RET-Amrita nested 5-fold development CV ($N = 184$) and duplicate-excluded locked held-out test ($N = 41$) AUROC and 10-bin Expected Calibration Error (ECE). The full $N = 46$ locked test set achieves 0.8323 CVD, 0.9056 CAD, and 0.7546 Stroke AUROC (ECE 0.1493 / 0.0893 / 0.0462).],
) <tab:ret_amrita>

// ============================================================================
// Section 5: Limitations, Ethics, Clinical Scope, and Licensing
// ============================================================================
= Limitations, Ethics, Clinical Scope, and Licensing <sec:discussion>

To uphold rigorous scientific transparency and prevent misinterpretation of investigational benchmarks, we document five explicit methodological, clinical, and licensing boundaries:

+ *Patient-Level Linkage in Public A/V Cohorts:* Public LES-AV [11] reports one image per patient, whereas HRF-AV [1, 5] and RITE [7] do not publish patient-level linkage metadata beyond image identifiers. Although HRF numeric indices were grouped conservatively across cohorts and exact/near-duplicate screening verified zero cross-split image overlap (maximum normalized green-channel correlation $0.9410 < 0.985$), strict patient-level independence across HRF and RITE splits cannot be independently verified.
+ *Mask-Derived AVR Reference vs. Independent Expert Caliper:* Reported AVR MAE (*0.053* expert geometry / *0.065* fully automatic) quantifies agreement against the same Knudtson Zone B caliber algorithm executed on native expert-annotated A/V masks. Independent clinician-graded caliper ground truth (such as IVAN or SIVA standardized reading-center measurements) was not available in the public HRF-AV release.
+ *Standard Fundus Domain and Protocol Abstention:* Eyened VascX `disc_may26.onnx` [2] is trained and documented for standard color fundus photography. Unconventional optical fields, severe media opacity, or narrow-field captures—exemplified by 6/8 RITE validation eyes whose published DRIVE Zone B FOV coverage spans 61.8%–82.3%—appropriately trigger explicit abstention (`avr: null`) rather than extrapolated vessel ratios.
+ *Unverified Ocular Splits, Retrospective Oculomics, and Clinical Scope:* EyePACS 448px held-out test metrics, FGADR held-out test scores (`test_images_opened: 0`), and local YOLO11x mAP logs remain absent from the repository. Furthermore, RET-Amrita provides retrospective cross-sectional diagnoses lacking longitudinal follow-up and systemic covariates (blood pressure, lipid panels, smoking status, HbA1c) [12]; consequently, `risk_percent` remains strictly `null` and does not represent prospective #nb[5- or 10-year] atherosclerotic cardiovascular disease (ASCVD) or Framingham risk. CardioVision AI is not cleared SaMD, and prospective Institutional Review Board (IRB)-approved clinical validation on live VisoScope 2.0 captures is mandatory before any clinical deployment.
+ *Model Attribution and Non-Commercial Licensing (`CC BY-NC 4.0`):* The optic-disc detector weights (`disc_may26.onnx`, upstream commit `9a40`#zws`2c06`#zws`8ec1`#zws`e929`#zws`6798`#zws`485e`#zws`4047`#zws`41dc`#zws`4f3f`#zws`eb67`, SHA-256 `8e39`#zws`2791`#zws`2004`#zws`c06a`#zws`29ae`#zws`35a8`#zws`e751`#zws`58e5`#zws`8e1a`#zws`3b05`#zws`3e7e`#zws`8a5d`#zws`2c37`#zws`dcfd`#zws`eb14`#zws`f2be`, and its derived mixed-FP16 Core ML package `optic_disc.mlpackage`) are distributed by Eyened (`Eyened/vascx`) [2] under *Creative Commons Attribution-NonCommercial 4.0 International (`CC BY-NC 4.0`)*. Upstream attribution must be preserved and commercial deployment is prohibited under that license. Public retinal A/V datasets (`LES-AV`, `HRF-AV`, `RITE`/`DRIVE`) and the `MobileNetV2` ImageNet initialization remain governed by their respective academic and open-source licenses.

// ============================================================================
// Section 6: Conclusion
// ============================================================================
= Conclusion <sec:conclusion>

We presented *CardioVision AI*, a local-first, human-in-the-loop retinal CDSS and oculomics research workstation engineered natively for Apple Silicon. The platform unifies portable VisoScope 2.0 and Galaxy M53 capture, byte-for-byte RetinaScope V2 LAN intake, a cryptographically pinned seven-model Rust and Apple Core ML engine (26 SHA-256-verified files, *1,890.0~MiB* signed arm64 bundle, *863~ms* cached median `/health` readiness via all-core zero-copy `mmap` hashing and background lazy AVR loading, #nb[*509.8–1,258.9~ms*] warm E2E latency, *2,259.8~MiB* peak RSS), and an offline guardrail-verified MedGemma 2 E4B clinical reporting sidecar. Integrating pinned VascX optic-disc detection (*45/45* HRF accepted, *9.3~px* median error, *69.69~MB* mixed-FP16 Core ML at *33.98~ms* with *1.000000* disc Dice), 768~×~768 MobileNetV2 U-Net A/V segmentation (*0.7126* mean Dice, *38.70%* thin-vessel centerline recovery), and native Rust Knudtson Zone B AVR with explicit abstention (*9/9* HRF measurable, *0.053* expert / *0.065* automatic MAE) establishes a reproducible, privacy-preserving edge research workstation backed by strict empirical disclosures.

// ============================================================================
// References ([1]-[19], complete bibliographic metadata)
// ============================================================================
#set heading(numbering: none)
= References <sec:references>

#block[
  #set text(size: 8.3pt)
  #set par(justify: true, first-line-indent: 0pt, hanging-indent: 1.68em, leading: 0.46em, spacing: 0.34em)

  [1] A. Budai, R. Bock, A. Maier, J. Hornegger, and G. Michelson. Robust vessel segmentation in fundus images. _International Journal of Biomedical Imaging_, 2013:154860, 2013. doi: 10.1155/2013/154860.

  [2] Eyened Research Group. VascX optic disc segmentation model (`disc_may26.onnx`, commit `9a402c06`, CC BY-NC 4.0). Hugging Face Model Repository: `https://huggingface.co/Eyened/vascx`, 2026.

  [3] H. Fu, B. Wang, J. Shen, S. Cui, Y. Xu, J. Liu, and L. Shao. Evaluation of retinal image quality assessment networks in different color-spaces. In _Medical Image Computing and Computer Assisted Intervention (MICCAI)_, 2019.

  [4] V. Gulshan, L. Peng, M. Coram, M. C. Stumpe, D. Wu, A. Narayanaswamy, S. Venugopalan, K. Widner, T. Madams, J. Cuadros, R. Kim, R. Raman, P. C. Nelson, J. L. Mega, and D. R. Webster. Development and validation of a deep learning algorithm for detection of diabetic retinopathy in retinal fundus photographs. _JAMA_, 316(22):2402–2410, 2016. doi: 10.1001/jama.2016.17216.

  [5] R. Hemelings, B. Elen, I. Stalmans, K. Van Keer, P. De Boever, and M. B. Blaschko. Artery–vein segmentation in fundus images using a fully convolutional network. _Computerized Medical Imaging and Graphics_, 76:101636, 2019. doi: 10.1016/j.compmedimag.2019.05.004.

  [6] E. J. Hu, Y. Shen, P. Wallis, Z. Allen-Zhu, Y. Li, S. Wang, L. Wang, and W. Chen. LoRA: Low-rank adaptation of large language models. In _International Conference on Learning Representations (ICLR)_, 2022.

  [7] Q. Hu, M. D. Abràmoff, and M. K. Garvin. Automated separation of binary overlapping trees in low-contrast color retinal images. In _Medical Image Computing and Computer-Assisted Intervention (MICCAI)_, pages 436–443, 2013.

  [8] M. D. Knudtson, K. E. Lee, L. D. Hubbard, T. Y. Wong, R. Klein, and B. E. K. Klein. Revised formulas for summarizing retinal vessel diameters. _Current Eye Research_, 27(3):143–149, 2003. doi: 10.1076/ceyr.27.3.143.16049.

  [9] Z. Liu, H. Mao, #nb[C.-Y.] Wu, C. Feichtenhofer, T. Darrell, and S. Xie. A ConvNet for the 2020s. In _Proceedings of the IEEE/CVF Conference on Computer Vision and Pattern Recognition (CVPR)_, pages #nb[11976–11986], 2022. doi: 10.1109/CVPR52688.2022.01167.

  [10] oDocs Eye Care. VisoScope 2.0: Open-source smartphone indirect ophthalmoscopy retinal imaging adapter. oDocs Eye Care, 2024.

  [11] J. I. Orlando, J. B. Breda, K. Van Keer, M. B. Blaschko, P. J. Blanco, and C. A. Bulant. Towards a glaucoma risk index based on simulated hemodynamics from fundus images. In _Medical Image Computing and Computer-Assisted Intervention (MICCAI)_, pages 65–73, 2018.

  [12] R. Poplin, A. V. Varadarajan, K. Blumer, Y. Liu, M. V. McConnell, G. S. Corrado, L. Peng, and D. R. Webster. Prediction of cardiovascular risk factors from retinal fundus photographs via deep learning. _Nature Biomedical Engineering_, 2:158–164, 2018. doi: 10.1038/s41551-018-0195-0.

  [13] M. Sandler, A. Howard, M. Zhu, A. Zhmoginov, and #nb[L.-C.] Chen. MobileNetV2: Inverted residuals and linear bottlenecks. In _Proceedings of the IEEE/CVF Conference on Computer Vision and Pattern Recognition (CVPR)_, pages 4510–4520, 2018.

  [14] R. R. Selvaraju, M. Cogswell, A. Das, R. Vedantam, D. Parikh, and D. Batra. Grad-CAM: Visual explanations from deep networks via gradient-based localization. In _Proceedings of the IEEE International Conference on Computer Vision (ICCV)_, pages 618–626, 2017. doi: 10.1109/ICCV.2017.74.

  [15] Ultralytics. Ultralytics YOLO11 Model Documentation. Ultralytics Documentation, 2024.

  [16] T. Y. Wong, M. D. Knudtson, R. Klein, B. E. K. Klein, S. M. Meuer, and L. D. Hubbard. Computer-assisted measurement of retinal vessel diameters in the Beaver Dam Eye Study: Methodology, correlation between eyes, and effect of refractive errors. _Ophthalmology_, 111(6):1183–1190, 2004. doi: 10.1016/j.ophtha.2003.09.039.

  [17] E. Xie, W. Wang, Z. Yu, A. Anandkumar, J. M. Alvarez, and P. Luo. SegFormer: Simple and efficient design for semantic segmentation with transformers. In _Advances in Neural Information Processing Systems (NeurIPS)_, 2021.

  [18] Y. Zhou, B. Wang, L. Huang, S. Cui, and L. Shao. A benchmark for studying diabetic retinopathy: Segmentation, grading, and transferability. _IEEE Transactions on Medical Imaging_, 40(3):818–828, 2021. doi: 10.1109/TMI.2020.3037771.

  [19] Y. Zhou, M. A. Chia, S. K. Wagner, M. S. Ayhan, D. J. Williamson, R. R. Struyven, T. Liu, M. Xu, M. G. Lozano, P. Woodward-Court, et al. A foundation model for generalizable disease detection from retinal images. _Nature_, 622:156–163, 2023. doi: 10.1038/s41586-023-06555-x.
]
