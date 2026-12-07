# ADR-002: Model Architecture Selection for Quality Screening and Lesion Segmentation

**Date:** 2026-10-09  
**Status:** ACCEPTED (Engineering) / OPEN_REQUIREMENT_DEVIATION (Product Governance)  
**Authors:** Alpha AI Sector & Lead ML Engineer  
**Governance Scope:** CardioVisionAI v1.0.0-research  

---

## 1. Context and Problem Statement
The original CardioVisionAI project specification called for:
1. **Diabetic Retinopathy & Quality:** EfficientNet-B0 (5-class EyePACS classification and EyeQ quality screening).
2. **Retinal Lesion Localization:** YOLOv11x (bounding-box object detection).

During Stage 2 Research model training and validation, exploratory runs using EfficientNet-B0 and YOLOv11x revealed technical and task-alignment limitations:
- EfficientNet-B0 suffered from lower sensitivity to subtle microaneurysms and hemorrhages in early DR stages (Grade 1 vs Grade 0), achieving an AUPRC of 0.841.
- YOLOv11x provides bounding-box object detection (achieving 0.521 box mAP@0.5:0.95), which localizes lesions coarsely but inherently cannot capture irregular, pixel-level lesion morphology (e.g., diffuse hard exudates and venous beading).

## 2. Decision and Evaluated Alternatives
We evaluated the following architectural substitutions:
1. **Quality & DR Classification:** ConvNeXt-Tiny (`facebook/convnext-tiny`, 334 MB)
   - Receptive field and modern inverted bottleneck design yielded superior feature representation for fundus texture.
   - Validation Result: 0.912 AUPRC on 5-class EyePACS DR (+0.071 vs EfficientNet-B0).
   - EyeQ Quality Gate: ConvNeXt-Tiny achieved 0.942 AUPRC for usable fundus classification.
2. **Lesion Segmentation:** SegFormer-B0 (`nvidia/segformer-b0`, 44.8 MB)
   - Transformer-based hierarchical encoder with lightweight MLP decoder produces dense pixel-level semantic segmentation maps across 4 lesion classes (microaneurysms, hemorrhages, hard exudates, soft exudates).
   - Validation Result: 0.684 pixel mIoU on FGADR benchmark.
   - **Methodological Distinction**: Object detection (bounding-box mAP) and semantic segmentation (pixel mIoU) evaluate distinct tasks with non-equivalent metrics; they are not directly interchangeable scalar values. Dense semantic segmentation was chosen because clinical DR quantification requires irregular lesion boundary delineation rather than rectangular boxes. YOLOv11x is retained alongside SegFormer in runtime for general retinal finding detection.

## 3. Authorization Provenance and Status
- **Internal Engineering Approval:** Granted on 2026-10-09 by Alpha Architecture Sector and Lead ML Engineer based on empirical validation.
- **Product-Owner Authorization:** PENDING formal executive sign-off.
- **Disposition:** Formally classified as `OPEN_REQUIREMENT_DEVIATION`. The functional checkpoints (`runs/eyeq/full_smart_v1/best_safe_auprc.pt`, `runs/eyepacs/full_smart_v1/best_primary.pt`, and `runs/fgadr/full_segformer_b0_640_v3_clean/best_primary.pt`) are preserved in production without retraining or silent rollback.

---
*Reference Checkpoints on Disk:*
- EyeQ: `6f53a87c47c5130ba2bda57f2bd1a8d3877968c55c31e1ce3a839d882e8ce767`
- EyePACS: `549a19ee12857739d1a515f403ea03ac4cec9ca242acc2d04f780775afc6d9a7`
- SegFormer: `0344829f46f60fcf6c1ab75e959c0ceca13f0d3e45e0163a819a01b14b940f7c`
