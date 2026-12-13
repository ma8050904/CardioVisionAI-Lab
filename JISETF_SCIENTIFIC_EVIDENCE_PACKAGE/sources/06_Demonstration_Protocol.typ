#import "style.typ": *
#show: document.with("06", "Demonstration Protocol", "File-based rehearsal on the installed Tauri application")

#banner[Use existing retinal images in a loopback-only session. The optical adapter is unavailable. Describe the phone, 20D lens and RetinaScope transfer using document 03. In the rehearsal the presenter opens existing files with the app’s file picker.]

= Prepare the session

1. On the Apple Silicon workstation, close other Cardio Vision AI windows. Keep the installed 2.0.0 package, local MLX environment, quantized model and adapter available from the workspace. Check the source attributions and the applicable fair display rules before using these images in an exhibit. [E12, E21, E24]

2. From the repository root, launch the enclosed demo script. It sets a temporary profile, uses loopback, selects local MedGemma and supplies no external provider credentials. Wait for the app window and upload control. Keep Terminal open until you quit the app.

#block(width: 100%, fill: pale, inset: 8pt)[#text(size: 8.7pt)[`python3 -B JISETF_SCIENTIFIC_EVIDENCE_PACKAGE/sources/launch_demo.py`]]

3. Prepare EDA01 and EDA06 from `supporting_evidence/demo_inputs/`. For a numeric AVR demonstration, obtain `06_dr.JPG` from the FAU HRF diabetic-retinopathy archive using the source below. The package includes its hash and audit receipt. Obtain and store it locally before the fair. [E21, E26]

#fig("1", [Existing retinal inputs used for the rehearsal.], grid(
  columns: (1fr, 1fr), gutter: 10pt,
  align(center)[#image("../supporting_evidence/demo_inputs/NEI_EDA01_proliferative.jpg", height: 36mm) #linebreak() EDA01 • proliferative retinopathy],
  align(center)[#image("../supporting_evidence/demo_inputs/NEI_EDA06_normal.jpg", height: 36mm) #linebreak() EDA06 • normal retina],
), [National Eye Institute, NIH, via Wikimedia Commons. Public-domain source descriptions and original image hashes appear in E21. Publisher descriptions are separate from the app predictions.])

#pagebreak()
= Live presentation sequence

#tab("1", [Stage, operator action and observed behavior], (1.06fr, 2.08fr, 1.32fr), ([Stage], [Operator action], [Observed in rehearsal]), (
  ([Image evaluation], [Choose EDA01, leave Optional Clinical Data blank, then select Start Retinal Research Analysis. Identify the image-quality warning and predicted DR class.], [Suboptimal warning. Proliferative grade 4; 93.7% model confidence.]),
  ([Visual evidence], [Open Original Fundus, YOLOv11x Lesions, Grad-CAM Saliency and SegFormer Masks in the Retinal Visualization Suite.], [EDA01 showed four detector candidates. Attention and masks open as separate views.]),
  ([Vascular abstention], [Select Vascular Morphometry. Show the quantitative panel and the AVR status. Explain why three qualified arterial candidates cannot satisfy the protocol.], [EDA01 returned no numeric AVR, with 3 arteries and 7 veins.]),
  ([Association analysis], [Show Exploratory Cardiovascular Associations and the Retinal-Only fusion result. Use the contribution rows to explain model inputs.], [No demographics branch. The display explicitly labels scores as exploratory.]),
  ([Local reporting], [Wait for Retinal Screening Report. Use its findings and association sections to explain how the report refers to the evidence. Identify any unsupported diagnostic or normal-range wording if it appears.], [Native UI showed report sections. Separate proxy test confirmed actual local MedGemma output and authenticated readback.]),
  ([Measured AVR], [Select New Scan, load HRF 06_dr and open Vascular Morphometry. Compare the measured ratio to the first case’s abstention.], [0.636 displayed; 7 arteries and 6 veins, with approximately 100% Zone B coverage.]),
), evidence: [E17, E21. These observations apply to the two rehearsed examples.])

The full text route took roughly 10–19 seconds on the timed test inputs. A progress view may appear while reporting completes. If the local model is unavailable or the report job fails, identify the application’s fallback as deterministic local synthesis if it is shown. If HRF 06_dr is unavailable for exhibition, demonstrate the abstention with EDA01 and use the separately labeled prior measured result in document 02.

#pagebreak()
= Data sources, comparison and close-out

#tab("2", [Example identifiers and use], (1.14fr, 2.86fr), ([Example], [Use and source]), (
  ([NEI EDA01], [Public teaching photograph, 1000 × 655. Primary software demo, lesion view and AVR abstention. #link("https://commons.wikimedia.org/wiki/File:Fundus_Proliferative_retinopathy_EDA01.JPG")[NEI EDA01 source and credit]]),
  ([NEI EDA06], [Public teaching photograph, 900 × 630. Optional second NEI example. The package returned Normal and AVR abstained in the route test. #link("https://commons.wikimedia.org/wiki/File:Fundus_photograph-normal_retina_EDA06.JPG")[NEI EDA06 source and credit]]),
  ([FAU HRF 06_dr], [3504 × 2336, high-resolution research photograph. Select the diabetic-retinopathy image archive on the FAU source page. Compare SHA-256 with the receipt in E21. #link("https://www5.informatik.uni-erlangen.de/research/data/fundus-images/")[FAU HRF source and references]]),
))

== Judge questions the student can answer using the live example

- Which image check stopped non-retinal input, and why can EyeQ Reject still display an analysis? Show the warning and refer to the independent gate.
- What do the attention map, segmentation overlay and detector boxes represent? Describe their separate roles, then explain how the masked vessel grid and optic-disc geometry produce AVR.
- Which inputs produce the cardiovascular stacker scores and why is prospective risk unavailable? The unfilled demographics form exercises the retinal-only fallback. Source and deployment evidence for the age/sex path are in documents 02 and 03.
- What took less than 1.3 seconds on these runs? Point to the native and first-frame measurements and then to the separately timed report completion.

Keep a PDF or print reference of the evidence for settings where a live device or network is restricted. Quit the application when finished. The isolated demo launcher removes its temporary profile after exit. No software-generated report should be used as an instruction for patient care. [E17, E21, E24]
