#import "style.typ": *
#show: document.with("02", "Experimental Validation Report", "Benchmark evidence, new package measurements and limitations")

#banner[*Complete reporting exceeded 1.3 s.* On the installed Tauri build, the nine accepted test requests finished in 10.44–18.67 s with verified local MedGemma response delivery. Separate native responses took 0.407–0.987 s. These timings describe the tested package, machine and fixtures. [E17]]

= Ocular model evidence

#tab("1", [Reported quality and diabetic retinopathy performance], (1.25fr, 1.37fr, 2fr), ([Evaluation], [Evidence and unit], [Archived metrics]), (
  ([EyeQ validation], [Historical checkpoint summary, epoch 2. Count unavailable in retained summary.], [Macro AUROC 0.9914; AUPRC 0.9532; F1 0.9060; Brier 0.0797.]),
  ([EyeQ held-out test], [Historical test summary. 1,226 images, 848 subjects.], [Macro AUROC 0.9779; AUPRC 0.9227; F1 0.8810; Brier 0.1076; ECE 0.0152.]),
  ([EyePACS 448 px], [Validation only. 3,514 images in Arm 4.], [QWK 0.7847; macro AUROC 0.8933, AUPRC 0.5983, F1 0.5769; balanced accuracy 0.5565.]),
  ([EyePACS referable DR], [Same validation set; positive class is grade ≥2.], [AUROC 0.9474; AUPRC 0.8875.]),
  ([YOLO11x], [External retinal detection weights. Historical runtime parity.], [28/28 compared boxes at IoU 1.0; clinical lesion mAP, reference sample size and confusion matrix unavailable.]),
), evidence: [E01–E03, E06, E19, E23])

The EyeQ figures are traceable to archived summaries. Per-image scores and labels, the original training checkpoint and contemporary epoch logs were unavailable. The 448 px EyePACS model uses the EyePACS-specific crop and research-reported class adjustment. A historical 320 px checkpoint was assessed on a test set, and its metrics are inapplicable to the deployed 448 px model. Ocular ROC curves and confusion matrices were omitted because corresponding predictions or counts were unavailable.

The runtime can reject an unreadable or non-retinal image via the independent interpretability check. EyeQ can also produce a nonblocking Reject warning after the image passes that safeguard. In the new run, the proliferative-retinopathy example followed that warning path and the synthetic blue fixture returned HTTP 422. [E10, E17]

#pagebreak()
= Lesion segmentation and vascular resolution

#tab("2", [FGADR validation-only threshold audit, 260 images], (1.35fr, .7fr, .74fr, .74fr, .68fr, .72fr, .68fr), ([Class], [Cutoff], [Dice at 0.50], [Tuned Dice], [IoU], [Precision], [Recall]), (
  ([Hard exudates], [0.811], [0.4689], [0.5368], [0.3668], [0.5069], [0.5703]),
  ([Soft exudates], [0.808], [0.3046], [0.3899], [0.2421], [0.3932], [0.3866]),
  ([Microaneurysms], [0.636], [0.3071], [0.3279], [0.1961], [0.2870], [0.3823]),
  ([Hemorrhages], [0.850], [0.4381], [0.5214], [0.3527], [0.4862], [0.5622]),
  ([Mean Dice], [Varies], [0.3797], [0.4440], [—], [—], [—]),
), evidence: [E03. The audit records zero opened test images. The tuned cutoffs were chosen on these validation data.])

#tab("3", [Matched A/V validation at a common 768 grid], (2.38fr, .9fr, .9fr, 1.04fr), ([Metric], [512 × 512], [768 × 768], [Change]), (
  ([Artery Dice], [0.6503], [0.6815], [+0.0312]),
  ([Vein Dice], [0.7214], [0.7438], [+0.0224]),
  ([Mean A/V Dice], [0.6859], [0.7126], [+0.0267]),
  ([Mean IoU], [0.5230], [0.5545], [+0.0315]),
  ([All centerlines correctly recovered], [51.31%], [56.26%], [+4.95 pp]),
  ([All centerlines missed], [36.30%], [30.90%], [−5.40 pp]),
  ([Thin centerlines visible at input scale], [88.95%], [95.35%], [+6.40 pp]),
  ([Thin centerlines correctly recovered], [32.59%], [38.70%], [+6.11 pp]),
  ([Thin centerlines missed], [56.51%], [48.60%], [−7.91 pp]),
  ([Thin single-class swaps], [18.73%], [18.21%], [−0.52 pp]),
), evidence: [E09, E23. Thin is ≤2 px equivalent width at 512. Swap rate is a single-class statistic. pp denotes percentage points.])

The reported comparison used MobileNetV2 U-Net on 107 eyes, split into 86 training and 21 validation eyes with seed 42. The 21-eye set comprised 9 HRF-AV, 4 LES-AV and 8 RITE eyes. The archival log reports the best 768 epoch was 57 of 60, effective batch size 8, 10.07 min training and 5.41 GiB peak MPS driver allocation, compared with 4.64 min and 2.23 GiB for 512. Maximum cross-split green-channel correlation was 0.9410 at the reported duplicate threshold of 0.985. Biological patient linkage was incomplete. Original staging logs and per-eye predictions were unavailable, so these are retained validation summaries. [E09, E23]

#pagebreak()
= Optic disc and Zone B AVR

#tab("4", [Reported disc geometry and AVR accuracy], (1.69fr, 1.02fr, 2.2fr), ([Configuration], [Coverage], [Measurement and comparison]), (
  ([VascX vs. HRF Expert A disc geometry], [45/45 accepted], [Median center error 9.3 px (2.5% of disc diameter); median absolute diameter error 3.9%. A 189.1 px Expert A outlier was 5.4 px from Expert B.]),
  ([512 A/V with expert disc], [8/9 HRF eyes], [AVR MAE 0.062 on the paired eight. The ninth eye, 06_dr, had only 4 arteries and 5 veins.]),
  ([768 A/V with expert disc], [9/9 HRF eyes], [AVR MAE 0.053 on both the paired eight and all nine (rounded).]),
  ([768 A/V with automatic disc], [9/9 HRF eyes], [AVR MAE 0.065 vs. mask-derived reference; inter-pipeline MAE 0.021 vs. expert geometry.]),
  ([768 A/V + automatic disc, all sources], [14/21 measured], [HRF 9/9; LES-AV 3/4 (one sparse-vessel case); RITE 2/8 (six clipped fields, 61.8%–82.3% Zone B coverage).]),
), evidence: [E09, E11, E23. AVR MAE is conditional on measurement and uses algorithmic reference widths from expert masks.])

#let coverage(name, n, possible) = grid(columns: (1.06fr, 3fr, .85fr), gutter: 9pt, align: horizon,
  strong(name),
  box(width: 100%, height: 8pt, fill: pale, box(width: (n / possible * 100) * 1%, height: 8pt, fill: teal)),
  align(right)[#n / #possible],
)
#fig("1", [Automatic Zone B AVR coverage on the matched validation set.], [
  #coverage([HRF-AV], 9, 9)
  #v(7pt)
  #coverage([LES-AV], 3, 4)
  #v(7pt)
  #coverage([RITE], 2, 8)
  #v(7pt)
  #coverage([Combined], 14, 21)
], [Visualized from archival counts, E09 and E23. Codex with Typst, 2026.])

The HRF reference is Knudtson reduction on expert A/V masks with reference geometry. Independent manual caliper readings were unavailable. The validation summary gives all source-specific coverage rates, including abstentions. Accuracy and comparability outside these images are undetermined. The current code requires adequate FOV coverage, accepted disc geometry and six qualifying vessels per class, and signals an unavailable numeric result when a condition fails.

Classical Frangi morphometry is a separate quantity. Its historical Rust/Python check reported 0.000% relative difference for VAD, skeleton fractal dimension and weighted mean tortuosity, and 0.009% for median tortuosity. Computation measured 22.33/42.49/42.89 ms on 512/640/1024 inputs respectively, with the 1024 source standardized to a 512 FOV. [E06, E09]

#pagebreak()
= Historical RETFound development benchmarks

#fig("2", [Empirical ROC curves from archived out-of-fold score rows.],
  image("../supporting_evidence/current/historical_oof_roc.svg", width: 100%),
  [New arithmetic from historical RET-Amrita data (184 records), E04, E16. Dashed diagonal is chance. CVD denotes the cohort’s combined cardiovascular disease label. Chart by Codex with Python, 2026.])

#tab("5", [Historical OOF discrimination and illustrative confusion matrices], (1.85fr, 1.1fr, 1.1fr, 1.1fr), ([Model and measure], [CVD], [CAD], [Stroke]), (
  ([RETFound AUROC / AUPRC], [0.6484 / 0.4458], [0.6460 / 0.3202], [0.6429 / 0.2568]),
  ([RETFound matrix], [90 37 / 33 24], [105 40 / 23 16], [120 38 / 16 10]),
  ([Clinical MLP AUROC / AUPRC], [0.7516 / 0.5700], [0.7326 / 0.5532], [0.5235 / 0.1907]),
  ([Clinical MLP matrix], [85 42 / 16 41], [90 55 / 12 27], [95 63 / 14 12]),
  ([Neural fusion AUROC / AUPRC], [0.6397 / 0.4007], [0.6030 / 0.2608], [0.6760 / 0.2356]),
  ([Neural fusion matrix], [89 38 / 28 29], [99 46 / 20 19], [109 49 / 12 14]),
), evidence: [E04, E16. Matrix entries are TN FP / FN TP, with actual classes as rows and predictions as columns. Score ≥0.50 is an illustrative cutoff for these archived model scores. It carries no clinical decision rule.])

The earlier RETFound October 9 summary recorded AUROCs 0.6360/0.6336/0.6200 (CVD/CAD/stroke). The October 31 run provided the RETFound inputs for the later stacker. The retained reports contain fold summaries and best validation epochs but lack complete original epoch logs. The historical EfficientNet-B0 image-only comparator was reported at 0.5878/0.6622/0.4552 AUROC, with its prediction rows unavailable in this checkout. Historical high-dimensional neural fusion lowered CVD and CAD AUROC relative to the demographics-only MLP while improving stroke discrimination. [E02, E04, E05]

#pagebreak()
= Calibrated fusion and locked evaluation

#tab("6", [AUROC / ECE across development and locked-test analyses], (2.01fr, 1fr, 1fr, 1fr), ([Analysis and model], [CVD], [CAD], [Stroke]), (
  ([Dev (184) • age + sex L2], [0.7699 / 0.0490], [0.8094 / 0.0560], [0.6092 / 0.0176]),
  ([Dev • compact 5-feature], [0.7694 / 0.0475], [0.8046 / 0.0599], [0.6665 / 0.0227]),
  ([Dev • 3-feature fallback], [0.6566 / 0.0311], [0.6375 / 0.0230], [0.6329 / 0.0063]),
  ([Locked (41) • age + sex], [0.8241 / 0.0877], [0.9032 / 0.1177], [0.6595 / 0.0407]),
  ([Locked (41) • legacy blend], [0.8492 / 0.2594], [0.9097 / 0.2491], [0.5667 / 0.2685]),
  ([Locked (41) • compact 5-feature], [0.8333 / 0.1354], [0.9065 / 0.1056], [0.7429 / 0.0283]),
  ([Locked (41) • 3-feature fallback], [0.8122 / 0.1394], [0.8290 / 0.1324], [0.7619 / 0.0807]),
  ([Locked (46) • compact 5-feature], [0.8323 / 0.1493], [0.9056 / 0.0893], [0.7546 / 0.0462]),
), evidence: [E05. Dev positives 57/39/26. Locked 41 positives 14/10/6. Full locked 46 positives 15/10/7. Each denominator is a record count.])

#tab("7", [Locked 41, compact stacker, uncertainty and score error], (1.04fr, 1.68fr, 1.68fr, .88fr), ([Target], [AUROC (95% CI)], [AUPRC (95% CI)], [Brier]), (
  ([CVD], [0.8333 (0.670–0.949)], [0.7772 (0.546–0.929)], [0.1630]),
  ([CAD], [0.9065 (0.771–0.990)], [0.8239 (0.555–0.972)], [0.1183]),
  ([Stroke], [0.7429 (0.513–0.925)], [0.3315 (0.117–0.727)], [0.1191]),
), evidence: [E05. Intervals are the archived record-bootstrap intervals. They do not address unknown within-patient correlation.])

Five outer and four inner development folds tuned the stacker with stored RETFound OOF logits. This nests the stacker, while the upstream encoders were represented by precomputed OOF scores. Complete nesting of both levels together was not established. On development data, the 5-feature arm was close to age/sex alone on CVD and CAD and higher on stroke. The locked 41 showed higher point AUROC than age/sex alone for all three outcomes. CVD/CAD point AUROC was higher for the legacy blend. The 3-feature arm had the highest of these stroke point AUROCs on that subset, with higher ECE than the 5-feature arm. [E04–E05]

The frozen stacker test was run once for that model. Earlier RETFound records explicitly report that the holdout had been viewed during prior experiments. Five known cross-split duplicate endpoints were removed for the 41-record analysis. A development duplicate carries discordant CAD labels, and unseen patient overlap is possible. These are internal retrospective results. Raw locked per-record predictions are unavailable here, so locked ROC curves and confusion matrices cannot be reconstructed. [E04, E05, E22]

#pagebreak()
= Numerical parity, compatibility and stability

#tab("8", [Historical verification by scope], (1.44fr, 2.9fr), ([Check], [Observed result and limits]), (
  ([Baseline golden parity], [3,532/3,532 fields across 11 cases; 28 matched YOLO boxes at IoU 1.0. Maximum probability delta EyeQ 0.001292, EyePACS 0.001499, RETFound 8.94 × 10⁻⁸. SegFormer lesion-area and probability delta 0 in the fixture result.]),
  ([Fusion parity], [4 cases × 3 targets covering full and fallback; maximum probability delta 1.388 × 10⁻¹⁷ and contribution delta 1.110 × 10⁻¹⁶, against a 10⁻⁵ gate.]),
  ([Optic-disc conversion], [Reported 06_dr disc Dice 1.000000 vs. ONNX, center delta 0.025 px, diameter delta 0.038 px. Mixed FP16 was 33.98 ms warm vs. 61.85 ms FP32 Core ML and 243.47 ms ONNX CPU. Reported mixed-weight file 69.69 MB.]),
  ([768 A/V conversion], [Reported 06_dr artery and vein Dice 0.999997 and 0.999988 vs. reference; maximum all-compute logit delta 9.09 × 10⁻⁵ and warm model time 9.88 ms.]),
  ([Baseline five-model latency], [15 timed sequential requests from 3 fixtures after 2 warm-up rounds. Core ML median/p95 359.8/377.2 ms; rollback Python MPS 550.9/595.1 ms. Post-Phase 1/2 native result 363.39/394.91 ms.]),
  ([Baseline concurrency and RSS], [234 requests (208 inference, 13 prepare, 13 health) with up to 16 clients. Zero panics or restarts; final-six-batch steady RSS 329.27–336.48 MiB. Inference queue plus runtime median/p95 3.17/5.90 s under this historical load.]),
  ([Historical installed integrations], [105/105 with local provider contract fixture. Configured provider 102/105 with HTTP 402 on chat. Synthetic LAN capture and byte-preserving intake were tested in the earlier release.]),
), evidence: [E06, E07, E09, E23. Baseline soak and golden checks predate the seventh-model runtime and MedGemma route.])

The research paper records warm seven-model native medians of 509.8 ms on RITE 565 × 584 and 1,258.9 ms on HRF 3504 × 2336. It reports 2,073.2 MiB peak RSS on Tauri and 2,259.8 MiB on Electron. A separate archival log associates 2,259.8 MiB with the earlier application. Those are historical conditions. The installed model manifest separately matched 26 files totaling 1,639,972,228 bytes on disk. The package signature verification and current native source tests passed. [E09, E17–E18, E23]

#pagebreak()
= Newly measured package and reporting path

Started 10 December 2026, on Apple M5 arm64, 16 GiB, macOS 27.3 (26C60). The signed Tauri 2.0.0 app ran a temporary profile. LAN and cloud credentials were disabled or absent. The local text-only 4-bit MedGemma 2 E4B model was configured with the existing local LoRA adapter. Tests uploaded unchanged bytes, with demographics omitted. A native warm-up per accepted fixture was excluded. Each of the nine reported trials had a separate direct native request and real report request through the installed frontend proxy. [E17]

#tab("9", [Three repetitions per accepted input, median and range in seconds], (1.46fr, 1.4fr, 1.38fr, 1.46fr), ([Input], [Native HTTP], [First analysis frame], [Report completion]), (
  ([NEI EDA06 • 900 × 630], [0.642 (0.495–0.987)], [0.485 (0.426–0.505)], [11.436 (10.961–18.669)]),
  ([NEI EDA01 • 1000 × 655], [0.613 (0.421–0.672)], [0.425 (0.424–0.434)], [10.443 (10.443–10.566)]),
  ([Regression JPEG • 640 × 640], [0.505 (0.407–0.542)], [0.416 (0.415–0.417)], [11.047 (10.952–11.244)]),
  ([Pooled • 9 requests per stage], [0.542 (0.407–0.987)], [0.425 (0.415–0.505)], [10.961 (10.443–18.669)]),
), evidence: [E17, E21. Stopwatch uses monotonic wall time. Package startup, user interaction, printing and separate token readback are outside the stopwatch. First frame and direct native timings are independent requests.])

#let elapsedbar(label, amount) = grid(columns: (1.55fr, 3fr, .7fr), gutter: 6pt, align: horizon,
  strong(label), box(width: 100%, height: 8pt, fill: pale,
    box(width: (amount / 12 * 100) * 1%, height: 8pt, fill: teal)),
  align(right)[#amount s])
#fig("3", [Pooled medians on a common linear 0–12 s scale.], [
  #elapsedbar([First analysis frame], 0.425)
  #v(7pt)
  #elapsedbar([Direct native HTTP], 0.542)
  #v(7pt)
  #elapsedbar([Claimed time target], 1.300)
  #v(7pt)
  #elapsedbar([Complete report], 10.961)
], [New audit measurements, E17. Codex with Typst, 2026.])

Native time stops after the response body is read. First-frame timing stops at the `local` NDJSON frame. Complete time stops at EOF after evidence synthesis, encrypted persistence attempt and the `done` frame. The audit independently confirmed all nine reports matched the stream on authenticated retrieval, returned 401 without a token and 403 with a wrong token, and used the expected encrypted-file format. All nine kept `risk_percent` null. None met 1.3 s through report completion. The hard-reject fixture returned 422 at both boundaries and is outside the accepted timing denominator. Its local API path stopped in about 3 ms. [E17]

*Supplemental HRF run.* On one separate 06_dr trial, native inference took 1.192 s, the first analysis frame took 1.235 s, and complete reporting took 12.049 s. The AVR was 0.63578 with 7 artery and 6 vein candidates. A short native-only burst of 8 requests with 4 clients returned HTTP 200 on every request, with unchanged service PID and 1.60–5.16 s per-request latency. This exercises the seven-model package with a measured AVR; it is a short stability check. [E17–E18, E21]

#pagebreak()
= MedGemma safety and readiness

#tab("10", [Reporting verification and observed limitations], (1.42fr, 2.88fr), ([Evidence], [Outcome]), (
  ([Installed path, real weights], [9/9 accepted trials emitted local report text without a fallback/error flag. All three distinct accepted images abstained from numeric AVR. The reports did not visibly supply a numeric AVR or a specific prospective risk percentage.]),
  ([Content review], [Outputs described vessel morphometry as being within expected limits or ranges on two fixtures without a validated normal range. Another report used ambiguous cardiovascular risk wording even though the structured risk field was null. The prose could imply diagnostic significance that the measurements cannot establish.]),
  ([Historical base model smoke], [An isolated fixture report used 6.714 s wall time and 4,965.94 MiB reported peak RSS. It failed the 3,300 MiB harness budget despite satisfying the output contract. The 6,144 MiB-budget run is archived separately; neither is a whole-stack memory measurement.]),
  ([Current Rust release source suite], [13 passed, covering fusion numerical parity, geometry math and abstention, the AVR background slot and vascular regressions.]),
  ([Current staging regression suites], [Node wiring-contract suite 2/2 passed. Python suite ran 10 tests and ended with 4 failures and 3 errors, including legacy report fixtures that mismatch the current content schema. Worker tests lacked a current namespace field; parser expectations also diverged.]),
  ([Focused English schema probes], [Rejected synthetic numeric prospective risk, numeric AVR during abstention, a conflicting grade and an unlisted citation. Accepted a baseline proposal and an unsupported normal-range assertion, confirming a semantic coverage gap.]),
), evidence: [E12, E15, E17–E18. Generated statements were treated as outputs for review, never as clinical findings.])

The package starts the main local inference service without requiring the report model. The MLX worker is a separately configured local asset. Its report route applies schema checks, citation allowlisting, prospective-risk and numeric-AVR checks, and timeouts, with a deterministic fallback on sidecar failure. Guardrail acceptance is a software event. This audit found unsupported semantic inferences in accepted prose, which rules out describing the tested pipeline as a clinically reliable report generator.

No new estimate of full-tree peak memory or seven-model saturation was inferred from the timing run. No model was retrained, no locked cohort was reopened, and no clinician agreement, diagnostic performance or optical compliance was established by these software checks.
