---
description: Clinical Product UI Standards for Cardio Vision AI (typography, jargon-free clinical copy, and offline-only branding)
---

# Cardio Vision AI — Clinical Product UI Standards

Apply these rules to all user-facing frontend components and styles under `artifacts/cardio-vision/`:

1. **Unified Native Typography:** Use `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif` globally with `tracking-normal`, clean weights (`400`/`500`/`600`), and `tabular-nums` for percentages and numeric metrics. Never use condensed display fonts (such as `Rajdhani`) or `font-mono` in clinical views, badges, cards, or reports.
2. **Zero Internal Model or Debug Jargon:** Never surface architecture names, training cohorts, or pipeline debug strings in clinician-facing UI copy — including `ConvNeXt`, `EyeQ`, `EyePACS`, `Grad-CAM`, `YOLOv11x`, `SegFormer`, `FGADR`, `Frangi`, `trained_vessel_model`, `RETFound`, `RET-Amrita`, `L2 Stacker`, `Softmax posterior`, `ISO 10940`, or raw JSON keys. Use concise, plain clinical English (e.g., *Model confidence*, *Image Quality*, *Focal Lesion Detection*, *Retinal Attention Map*, *Lesion Area Mapping*, *Clinical Profile*, *Combined Retinal & Clinical*, *Retinal Signal*).
3. **Self-Contained Offline Product Branding:** Present Cardio Vision AI as an independent, 100% offline clinical product. Never reference cloud providers (`Gemini`), external model names (`MedGemma`), or non-functional widgets (`Doctor Feedback`, `Live Voice`, or unlinked `References` cards) in the UI.
4. **English-Only Clinical Interface:** Keep all user-facing text, narration, and reports strictly in English without language toggle controls.
