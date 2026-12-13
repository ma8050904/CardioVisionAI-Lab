#import "style.typ": *
#show: document.with("07", "Evidence Traceability Index", "Final audit summary and source register")

#banner[*Audit disposition.* The package documents the implemented workstation and available validation evidence. The under-1.3-second target for full reporting was not reproduced. The software evidence does not establish clinical efficacy, prospective cardiovascular risk, or safety of the optical assembly.]

= Final audit summary

#tab("1", [Delivered documents and evidence coverage], (.51fr, 1.42fr, 2.38fr), ([PDF], [Document], [Coverage and principal limitation]), (
  ([01], [Methods record], [Study question, materials, comparisons, endpoints and risks reconstructed. Original dated student plan unavailable.]),
  ([02], [Validation], [Ocular, vascular, fusion, parity, performance and report test results, plus new timed requests and recomputed archived ROC and confusion matrices. Raw ocular and locked-test predictions were unavailable.]),
  ([03], [Architecture], [Installed Tauri and routed Rust/Node/MLX components mapped to inputs and outputs. Optical workflow is a design record.]),
  ([04], [Logbook], [Dated artifacts and release evidence reconciled. Original student contributions, dates and full training histories require confirmation.]),
  ([05], [Safety and ethics], [Data provenance, report limitations, hard rejection, uncertainty, optics and fair guidance. Project approvals and compliance evidence unavailable.]),
  ([06], [Demonstration], [Native upload, explainability, association, vessel abstention, measured AVR and report UI rehearsed. No physical acquisition.]),
  ([07], [Traceability], [Source paths, evidence status, conflicts, coverage gaps and reproduction instructions.]),
))

*Installed runtime.* Tauri arm64 v2.0.0 served the local renderer and gateway route. Across the main nine repetitions, the first analysis frame had a 0.425 s median, whereas full local reporting had a 10.961 s median. Additional HRF verification showed a measured AVR and 12.049 s report completion on one trial. The current Rust suite passed 13 tests. Legacy Python report tests had four failures and three errors, and real reports showed semantic safety gaps. [E17–E18]

*Evidence status.* “New audit” denotes a run or calculation performed for this package. “Historical” denotes an earlier artifact and its own conditions. “Validation only” denotes evaluation on validation data, including threshold selection on those data. “Unverified” means the relevant source or qualifying test was unavailable. Association endpoints describe retrospective status. [E02–E09, E16–E18, E22]

#pagebreak()
= Source register • experiments and implementation

The paths below are relative to the original repository unless prefixed by `supporting_evidence/`. Copies and their digests are identified in the package source manifest. The detailed claims are in the corresponding tables in documents 01–06.

#tab("2", [Experiment and release evidence], (.42fr, 1.55fr, 2.9fr), ([ID], [Evidence], [Primary locator and role]), (
  ([E01], [Release inventory], [`MODEL_REGISTRY.json`; `artifacts/ml-service-rs/models/exported_manifest.json`; installed app `Info.plist` and binaries. E17 verifies identities.]),
  ([E02], [Historical ocular and cohort summaries], [`SCIENTIFIC_VALIDATION_REPORT.md` §§1–4. EyeQ and EyePACS metrics, YOLO provenance and gaps, exploratory cohort scope.]),
  ([E03], [Ocular thresholds and audit method], [`artifacts/ml-service/checkpoints/fgadr/validation_threshold_audit.json`; `scripts/validate_eyepacs_calibration.py`. FGADR direct threshold evidence.]),
  ([E04], [Historical association predictions and training summaries], [`experiments/cardio_fusion/raw_refs/`, October 9 and 31 reports, October 31 OOF and fusion v1 OOF CSVs. Prediction rows stay in original repository.]),
  ([E05], [Calibrated fusion], [`experiments/cardio_fusion/`: `PHASE2_FUSION_REPORT.md`, dev/locked JSON, parity fixture, training/evaluation scripts. Frozen model digest is in the locked JSON.]),
  ([E06], [Golden and performance scope], [`artifacts/ml-service-rs/benchmarks/`: `gate1.json`, `gate3.json`, `gate4.json`, `http-latency.json`; `PERFORMANCE_REPORT.md`; `artifacts/ml-service/golden_baseline.json`.]),
  ([E07], [Previous integration], [`TEST_RESULTS.md`; `artifacts/ml-service-rs/PROGRESS.md`; provider-fixture and configured-provider rows in `gate4.json`.]),
  ([E08], [Native wiring], [`artifacts/ml-service-rs/src/engine.rs`, `heads.rs`, `server.rs`, `manifest.rs`, `objc/coreml_bridge.m`.]),
  ([E09], [A/V comparison and AVR], [`output/paper_v2/raw_materials/experimental_log.md`; research paper §4.2 and retained Fig. 3 under `output/paper_v2/figures/`. The log cites original staging files absent here.]),
  ([E10], [Quality and visualization], [`artifacts/ml-service-rs/src/engine.rs` (quality and infer); `cv/usability.rs`; React `retinal-visualization-suite.tsx` and `cardio-assessment-card.tsx`.]),
  ([E11], [Vascular implementation], [`artifacts/ml-service-rs/src/cv/avr.rs`, `cv/vascular.rs`, `src/remediation_tests.rs`; source disc registration in E01.]),
), evidence: [Occurrence of a source file establishes a claimed interface only when the matching implementation is routed or observed.])

#pagebreak()
= Source register • runtime, safety and chronology

#tab("3", [System and custody evidence], (.42fr, 1.53fr, 2.93fr), ([ID], [Evidence], [Primary locator and role]), (
  ([E12], [Report route and sidecar], [`artifacts/api-server/src/routes/cardio.ts`; `artifacts/ml-service-rs/src/server.rs`; `isef-medgemma-staging/sidecar/` (worker, prompts, schemas). Historical `HANDOFF.md` predates current wiring.]),
  ([E13], [Desktop and storage], [`artifacts/cardio-vision/src-tauri/src/{lib,env,process_manager,proxy}.rs`; retained `electron.cjs`; gateway `cardio.ts` and `app.ts`; React `pages/report.tsx`.]),
  ([E14], [Optical design and LAN], [`docs/hardware/RETINASCOPE_HARDWARE_SPECIFICATION.md`; `artifacts/api-server/src/routes/retinascope-v2.ts`. See E07 for synthetic transfer and E27 for hardware sources.]),
  ([E15], [Reporting training and smoke], [`isef-medgemma-staging/training/lora_config.yaml`; template data and adapter files onsite; historical `.mlx-runtime/smoke-en*.json`. Selected non-image receipts copied.]),
  ([E16], [New OOF arithmetic], [`supporting_evidence/current/historical_oof_recalculation.json` and `historical_oof_roc.svg`; `sources/derive_evidence.py`.]),
  ([E17], [New runtime and bundle], [`supporting_evidence/current/installed_runtime_adapter.json`, `supplemental_runtime.json`, `desktop_rehearsal.txt` and `package_integrity.json`.]),
  ([E18], [New tests and guardrails], [`supporting_evidence/current/`: `native_release_tests.txt`, `medgemma_python_tests.txt`, `medgemma_gateway_tests.txt`, `current_report_invariants.json`; native burst in the supplemental runtime JSON.]),
  ([E19], [Historical audit and dates], [`FINAL_OVERNIGHT_REPORT.md`, `PRETRAINING_EXECUTION_AUDIT.md`, `FINAL_SMOKE_TEST_REPORT.md`, `FINAL_DELIVERY_ACCEPTANCE_REPORT.md`; `docs/FINAL_AUDIT_EVIDENCE_MANIFEST.json`.]),
  ([E20], [Git provenance], [`supporting_evidence/current/repository_timeline.txt`; repository Git log and reflog. Local artifact times corroborate, with lower evidentiary weight than original logs.]),
  ([E21], [Rehearsal input provenance], [`supporting_evidence/demo_inputs/PROVENANCE.md`; NEI originals, FAU archive path and SHA-256, and renderer observation excerpt.]),
  ([E22], [Split and independence], [`DATA_SPLIT_EXECUTION_TRACE.md`; frozen split CSV and heldout access fields in both E04 training summaries.]),
  ([E23], [Research paper and evidence archives], [`output/paper_v2/CardioVisionAI_Research_Paper.pdf` and `CardioVision_AI_ISEF2027.pdf`, their editable LaTeX and `evidence_bundle.json`. Originals retained; discrepancies below.]),
))

#pagebreak()
= External source locators

#tab("4", [Primary sources used for context, rights and fair review], (.52fr, 1.38fr, 2.88fr), ([ID], [Scope], [Locators]), (
  ([E24], [2027 rules and display], [
    #link("https://jisetf.org/assets/docs/JISETF-Rules-English.pdf")[JISETF rules in English] •
    #link("https://www.societyforscience.org/isef/international-rules/rules-for-all-projects/")[ISEF rules for all projects] •
    #link("https://www.societyforscience.org/isef/international-rules/human-participants/")[ISEF human participants] •
    #link("https://www.societyforscience.org/isef/international-rules/display-safety-rules/")[ISEF display and safety].
  ]),
  ([E25], [Scientific foundations], [
    #link("https://jamanetwork.com/journals/jama/fullarticle/2588763")[Gulshan et al., JAMA (2016)] •
    #link("https://www.nature.com/articles/s41551-018-0195-0")[Poplin et al., Nature Biomedical Engineering (2018)] •
    #link("https://www.nature.com/articles/s41586-023-06555-x")[Zhou et al., RETFound, Nature (2023)] •
    #link("https://pubmed.ncbi.nlm.nih.gov/14562179/")[Knudtson et al., revised vessel formula (2003)] •
    #link("https://arxiv.org/abs/1907.05345")[Fu et al., EyeQ (2019)] •
    #link("https://ieeexplore.ieee.org/abstract/document/9257400")[Yi Zhou et al., FGADR, IEEE TMI (2021)].
  ]),
  ([E26], [Dataset owners or distributors], [
    #link("https://github.com/HzFu/EyeQ")[EyeQ] •
    #link("https://www.kaggle.com/competitions/diabetic-retinopathy-detection/rules")[EyePACS/Kaggle rules] •
    #link("https://github.com/csyizhou/FGADR/blob/gh-pages/index.md")[FGADR distribution] •
    #link("https://ibdc.dbt.gov.in/ibia/study_details_print/OPTHS_1000000049/")[RET-Amrita, IBIA] •
    #link("https://www5.informatik.uni-erlangen.de/research/data/fundus-images/")[FAU HRF] •
    #link("https://rubenhx.github.io/av-segmentation/")[Hemelings HRF-AV] •
    #link("https://datasetcatalog.nlm.nih.gov/dataset?q=0002665331")[LES-AV catalog] •
    #link("https://eye.medicine.uiowa.edu/rite-dataset")[RITE, University of Iowa].
  ]),
  ([E27], [Model and optical sources], [
    #link("https://github.com/Eyened/vascx")[Eyened VascX] •
    #link("https://creativecommons.org/licenses/by-nc/4.0/")[CC BY-NC 4.0] •
    #link("https://huggingface.co/google/medgemma-2-E4B-it")[Google MedGemma 2 E4B model card] •
    #link("https://developers.google.com/health-ai-developer-foundations/terms")[HAI-DEF terms] •
    #link("https://odocseyecare.shop/products/visoscope-2-0")[oDocs VisoScope 2.0 source] •
    #link("https://www.iso.org/standard/79919.html")[ISO 15004-2:2024 summary].
  ]),
), evidence: [Web source locators checked on 10 December 2026. Follow original documentation for assessment and permitted uses.])

== Reconcile the source conflicts before citing the paper

- *Desktop:* top-level documentation describes Electron and a five-Core-ML phase; installed v2.0.0 runs Tauri and seven Core ML bundles. A separate Rust clinical head is auxiliary. Some model response labels retain historical descriptors, including a disc string referring to FP32. Use the installed precision from the manifest.
- *Timing:* 509.8–1,258.9 ms in the paper concerns historical warm native inference for particular images. Newly measured full reporting took 10.44–18.67 s in the primary run. The two clocks measure different boundaries.
- *Test cohort:* the evidence bundle’s older line says the holdout was untouched. Later frozen fusion code and metrics document a run on 46 records. Older RETFound logs disclose prior holdout exposure. The 41-record subset excludes known cross-split duplicates, with biological linkage still unknown.
- *Reporting and hardware:* the historical staging handoff predates the active routed integration. The installed local reporting feature requires external-to-bundle local assets. Documentation of optics and synthetic LAN transmission is separate from physical acquisition.

#pagebreak()
= Missing material and release of the package

#tab("5", [Open items by evidence type], (1.4fr, 2.85fr), ([Evidence gap], [Impact and student/sponsor confirmation]), (
  ([Dated plan and attribution], [Locate the original student-authored plan and contemporaneous notebook. Confirm team roles, sponsor or mentor input, project continuation status and permissions.]),
  ([Ocular predictions], [Provide archived EyeQ score/label rows and active 448 px EyePACS test results, FGADR held-out metrics and YOLO evaluation if they exist. Until then, keep all split labels and absent plots explicit.]),
  ([Vascular staging archive], [Locate the original 512/768 weights, controlled training configs, per-eye tables and reference calipers. The last item is unavailable in the paper; do not treat audited mask reference results as clinician agreement.]),
  ([Association provenance], [Find the exact upstream model training logs, earlier holdout access record, biological-patient linkage and permitted locked predictions. These affect the strength of inference and reproducibility.]),
  ([Safety and operation], [Supply any dated oversight documentation and optical safety evidence. Validate report semantics and resolve failing staging tests before relying on generated prose. Real-report memory and broader sustained load evidence remain unavailable.]),
), evidence: [E02–E07, E09, E12–E15, E18–E19, E22–E24])

== Reproduction and package custody

Use `sources/` for the editable Typst documents and test code. `supporting_evidence/current/` contains audit observations and aggregates. The archival subset in `supporting_evidence/historical/` supports previous results and preserves the original scope labels. The package manifest identifies origin and digest. Retained per-record cohort data and controlled validation imagery stay in their original locations.

To rebuild or rerun, see `README.md` at the package root. For numerical checking, start with tables 1–10 in document 02 and their references, inspect the raw JSON where available, and distinguish newly observed values from historical summaries. The original production files and research papers were preserved. A signer, publication status, ethics status or approval cannot be inferred from a package signature.

Use these documents as an audit and preparation resource. Competition-submitted student text, graphic credit and evidence of independently performed work follow the fair’s own rules. [E24]
