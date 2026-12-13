#import "style.typ": *
#show: document.with("01", "Research Plan and Experimental Methodology", "Retrospective methods record for student review")

#banner(caution: true)[The original dated, signed research plan was unavailable. This audit reconstructs methods from files and reports. ISEF requires the student to author their own research plan. Use this document to locate and check evidence while the student prepares the official plan in their own words. See E24.]

= Research problem and rationale

Color fundus photographs can show retinal lesions and vessel geometry. This project investigates what an Apple Silicon workstation can extract from those images under explicit quality and uncertainty constraints. It also examines whether image-derived signals add discrimination for existing cardiovascular diagnoses in a retrospective cohort. Recognition of an existing label answers a different scientific question from estimating future disease or informing an individual care decision.

Gulshan et al. provide an external precedent for reference-standard validation of diabetic retinopathy (DR) screening. EyeQ supplies quality labels, and FGADR supplies lesion masks. Poplin et al. and RETFound motivate the study of retinal associations with systemic disease. Knudtson et al. supply the vessel-width reduction method used for the AVR endpoint. Published results from those studies are context for the design. The project’s own task outcomes are in document 02. [E02, E11, E25]

== Questions reconstructed from the experiments

+ *Retinal analysis.* How well do quality classification, five-class DR grading, and lesion segmentation agree with their respective reference labels on the available splits?
+ *Vascular measurement.* On the same validation eyes and output grid, does training and inference at 768 × 768 improve artery/vein segmentation and thin-centerline recovery relative to 512 × 512? How often can automatic disc geometry support a Zone B AVR, and how closely does it agree with the mask-derived reference?
+ *Oculomics.* Does a compact image-plus-demographics stacker improve retrospective CVD, CAD or stroke discrimination and calibration relative to image-only or demographics-only branches? How sensitive are results to known duplicate exclusion?
+ *Engineering.* Can the packaged local system deliver readable retinal results and a grounded report while retaining numerical parity, enforcing abstention and meeting a proposed 1.3 s complete-workflow target? The timing threshold was evaluated in this audit.

== Project-specific engineering visible in the artifacts

RetinaScope V2 intake and preparation, conversion and orchestration for native inference, vessel and disc geometry with explicit Zone B abstention, low-dimensional stacking with an image-only fallback, and gated local reporting are implemented integration work. The trained components use existing architectures, datasets and, in some cases, third-party weights. Individual implementation, training and testing contributions require a student-authenticated record. [E01, E07–E14]

#pagebreak()
= Materials and experimental units

#tab("1", [Source material and scope], (1.05fr, 1.5fr, 1.55fr), ([Task], [Material], [Unit and reference]), (
  ([Gradability], [EyeQ subset of EyePACS. Held-out summary covers 1,226 images from 848 subjects.], [Photograph with Good / Usable / Reject label. Subject grouping is reported for the test set.]),
  ([DR grade], [EyePACS 448 px development arm. 3,514 validation images.], [Photograph with grades 0–4. Grade ≥2 defines the referable analysis endpoint.]),
  ([Lesion mapping], [FGADR. Threshold audit covers 260 validation images.], [Per-pixel EX, SE, MA and HE masks. Evaluation pools lesion pixels by class.]),
  ([Vessels and AVR], [HRF-AV, LES-AV, RITE linked with DRIVE field masks. 107 eyes, 86 train / 21 validation, per report.], [Eye with artery/vein masks. Nine HRF validation eyes had a mask-derived AVR reference.]),
  ([Association], [RET-Amrita. 230 records / 500 images, with 184 development records and 46 held-out records.], [Existing recorded diagnoses. Each record keeps its images together. One person may have multiple records.]),
  ([Runtime], [Installed arm64 Tauri package, Apple M5 / 16 GiB, 7 Core ML bundles, Node gateway, text-only MLX runtime.], [Loopback request on a documented byte-identical fixture. Software behavior is distinct from the accuracy of a medical endpoint.]),
), evidence: [E01–E06, E09–E13, E17])

*Acquisition materials.* The hardware design describes a Samsung Galaxy M53, oDocs VisoScope 2.0 adapter and 20-diopter condensing lens. Intake is designed for original JPEG transfer on a local network. The adapter was unavailable for the audit. The runtime used archived and publicly sourced images via file upload. [E14, E21]

*Isolation and controls.* Hold the cohort, image/label pairing, reference, operating rules and evaluation grid fixed when comparing A/V resolutions. Keep the input bytes, package, reporting mode and machine fixed while separating native timing from report completion. Record image size and whether a report used deterministic fallback. Historical full cohort re-runs require gated datasets and missing run artifacts, as listed in documents 02 and 07.

#pagebreak()
= Procedures and endpoints

#tab("2", [Evaluation procedures], (1.03fr, 2.39fr, 1.02fr), ([Evaluation], [Procedure and controls], [Endpoints]), (
  ([Ocular classifiers], [Use the corresponding trained checkpoint and fixed preprocessing. Evaluate quality class scores on the reported EyeQ holdout. Use the 448 px DR arm on its validation set and aggregate classes 2–4 for referable DR.], [Macro AUROC, AUPRC, F1, QWK, Brier/ECE as available.]),
  ([Lesion segmentation], [Resize RGB to 640 px, apply the fixed model, project logits to source resolution and compare a universal 0.50 cutoff with validation-selected per-class cutoffs.], [Dice, IoU, precision and recall.]),
  ([A/V, disc and AVR], [Use the archived source-balanced split and common 768 grid. Trace native reference centerlines back to the input grid. Evaluate disc center and diameter against expert annotations. Use the same Zone B width rules for expert and automatic geometry.], [A/V Dice/IoU, thin-centerline recovery, disc geometry error, AVR MAE and coverage.]),
  ([Association and fusion], [Use frozen record partitions. Aggregate image predictions by record. Fit standardization, L2 regularization and calibration within development folds, then evaluate frozen weights on the named held-out partition and known-duplicate-excluded subset.], [AUROC/AUPRC, Brier, ECE and reported bootstrap CIs.]),
  ([Software checks], [Compare exported-model outputs to the retained backend outputs. Check manifest digests, request stability, rejected input, in-app report delivery and access control. Test latency at HTTP response completion.], [Parity error, status, elapsed time and retained historical RSS/soak telemetry.]),
), evidence: [E02–E07, E09–E13, E16–E19])

AUROC measures classification ranking over thresholds. AUPRC is sensitive to class prevalence. Quadratic weighted kappa (QWK) gives larger penalties to more distant ordinal disagreements. Dice and intersection over union (IoU) quantify mask overlap. Brier is mean squared error against a binary outcome, and expected calibration error (ECE) summarizes reliability by score bins. Coverage is the fraction of eyes with a returned AVR. Lower AVR mean absolute error (MAE) is evaluated conditional on a valid returned measurement.

== Risks and limitations

Potential errors include narrow or unevenly illuminated fields, sparse vessel classes, falsely reassuring absent detections, domain shift, duplicate records, and unsupported language-model assertions. Study controls include a hard image interpretability check, nonblocking EyeQ warnings, null-valued AVR on abstention, null prospective risk, a fixed local report fallback and clinician review. See document 05 for optical safety, participant rules and the approval evidence gap.
