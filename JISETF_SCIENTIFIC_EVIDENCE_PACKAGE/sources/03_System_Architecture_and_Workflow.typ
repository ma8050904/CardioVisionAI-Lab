#import "style.typ": *
#show: document.with("03", "System Architecture and Workflow", "Installed arm64 Tauri package • retained Electron entrypoint")

#fig("1", [Acquisition, local trust boundaries and user-facing flow.], [
  #grid(columns: (1fr, 1fr), gutter: 7pt,
    card([Smartphone optics • documented design], [Samsung Galaxy M53 rear camera + oDocs VisoScope 2.0 mount + 20D condensing lens → fundus JPEG. Hardware unavailable during this audit.], fill: review),
    card([Desktop file intake • audited path], [Existing color fundus image JPEG/PNG → renderer upload with optional age and sex.]),
  )
  #flow[↓ RetinaScope V2 on paired LAN #h(17mm) ↓ file picker / drop zone]
  #card([Receiver and desktop gateway], [Authenticated capture intake, durable original and SHA-256 receipt; optional Rust JPEG preparation. Tauri serves the React UI and proxies local gateway requests.])
  #flow[↓ image bytes + optional demographics]
  #card([Native Rust / Core ML], [Hard fundus integrity and interpretability checks → quality warning, retinal grade, lesion/attention overlays, vessel geometry, AVR status and retinal association scores.])
  #flow[↓ first analysis frame #h(21mm) ↓ stripped evidence for local reporting]
  #grid(columns: (1fr, 1fr), gutter: 7pt,
    card([React results and report], [Retinal grade, image quality, overlay selector, vascular measures, AVR status, association scores and structured text.]),
    card([Local synthesis and storage], [Python/Apple MLX report sidecar when configured; local template fallback. AES-256-GCM report files and token-gated readback.]),
  )
], [Audit diagram (Codex with Typst, 2026), derived from E01, E07–E08, E10–E14 and E17. Public images and results were used for the new runtime tests.])

The installed 2.0.0 bundle launches a Tauri host with WKWebView, a local proxy, Node/Express, and the native Rust service. The retained Electron launcher defines an earlier or alternative desktop path. Current status checks identified the packaged runtime through actual boot, native health, gateway health and renderer HTTP responses. [E01, E17]

#pagebreak()
= Native model contracts

#tab("1", [Seven Core ML bundles and auxiliary components], (1.14fr, 1.23fr, 1.65fr), ([Component], [Native input], [Output and route]), (
  ([EyeQ / ConvNeXt-Tiny (FP16)], [256 × 256 RGB after EyeQ preprocessing], [3 quality logits, status and warnings. The independent interpretability check can hard-reject.]),
  ([EyePACS / ConvNeXt-Tiny (FP16)], [448 × 448 RGB fundus crop], [5 grade logits and 768 × 14 × 14 feature map for analytical Grad-CAM.]),
  ([SegFormer-B0 (FP32)], [640 × 640 RGB], [4 × 160 × 160 logits mapped to EX/SE/MA/HE masks; MA/HE mask informs Frangi exclusion.]),
  ([YOLO11x (FP32)], [Flexible RGB letterbox; nominal 1024 × 1024], [3 detection heads at strides 8, 16, 32; box labels, source-coordinate geometry and confidence.]),
  ([RETFound (FP32)], [224 × 224 padded RGB], [3 image logits for CVD, CAD and stroke. Their scalar values also feed fusion.]),
  ([MobileNetV2 U-Net A/V (FP32)], [768 × 768 cropped and padded RGB], [2 full-grid logit planes, thresholded separately into artery and vein masks.]),
  ([VascX disc detector (mixed FP16)], [512 × 512 normalized crop], [2-class disc prediction; accepted geometry maps to source and A/V coordinates.]),
  ([Auxiliary Rust computation], [Optional age + sex; image logits; masks + geometry], [Separate clinical MLP; calibrated stacker; Frangi measurements; Knudtson AVR.]),
), evidence: [E01, E05, E08, E10–E12])

Rust verifies manifest-listed files and warms the main model set before declaring health. The A/V and optic-disc model pair loads and warms in a background slot. Native inference uses bounded service concurrency. Native responses contain scores, availability flags, overlays, and provenance. The local report job takes scalar or structured evidence; it does not consume the retinal JPEG or base64 overlays in the instrumented report route. [E10, E12, E17]

#pagebreak()
= Branch dependencies and abstention

#fig("2", [Fusion and vessel analysis sit on distinct data paths.], [
  #grid(columns: (1fr, 1fr), gutter: 8pt,
    card([Association branch], [Fundus → RETFound → three logits. Optional age and sex also flow to a separate Rust ClinicalHead.]),
    card([Vessel branch], [Fundus → A/V masks and VascX disc geometry. SegFormer MA/HE exclusion is applied to separate classical Frangi morphometry.]),
  )
  #flow[↓ 3 logits + optional age and sex #h(12mm) ↓ masks + geometry / field of view]
  #grid(columns: (1fr, 1fr), gutter: 8pt,
    card([L2 stacker + temperature scale], [Age + sex indicator + 3 image logits, or only 3 logits. Output: retrospective scores and top feature contributions. Prospective risk field is null.]),
    card([Zone B and width reduction], [Annulus 0.5–1 disc diameter from the disc margin. Require supported geometry, at least 90% Zone B coverage and ≥6 qualifying vessels of each class.]),
  )
  #flow[↓ research association outputs #h(17mm) ↓ measured AVR or explicit abstention]
  #card([Gateway display and report evidence], [A shared output payload can describe both branches. AVR, lesion results and ClinicalHead scores do not enter the frozen calibrated stacker.])
], [Audit diagram (Codex with Typst, 2026), derived from E05, E08 and E10–E13.])

Where eligible, the implementation selects the six widest qualified arteries and veins, reduces their measured widths to CRAE and CRVE with the revised Knudtson formulas, and divides the two equivalents. Geometry and width estimates depend on field coverage and mask quality. Grad-CAM visualizes image regions associated with the selected predicted class. It is separate from YOLO boxes, SegFormer masks and stacker feature contributions. [E08, E10, E11, E25]

RetinaScope V2 accepts original JPEG bytes from a paired device, uses authenticated intake and records a digest. Canonical uncropped prepared JPEGs can be passed through unchanged. Reports and retained captures have separate storage paths. The optional cloud-provider and LAN routes require their own configuration and privacy review. [E12–E14]
