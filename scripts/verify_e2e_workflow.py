#!/usr/bin/env python3
"""
CardioVisionAI: End-to-End Application Workflow Demonstration & Benchmark
Canonical Script: scripts/verify_e2e_workflow.py

Runs complete pipeline on real test image using genuine loaded checkpoints:
1. EyeQ Quality Assessment (ConvNeXt-Tiny)
2. EyePACS 5-Class DR Grading (ConvNeXt-Tiny)
3. FGADR Lesion Segmentation (SegFormer B0)
4. Offline YOLOv11x Finding Detections
5. Multitask Clinical CVD Association (MLP)
6. Multitask RETFound ViT-Large Image Inference (Nature CFP + LoRA Fold 0)
7. Grad-CAM Interpretability Overlay

Measures runtime latency on Apple Silicon MPS and validates 100% English outputs.
"""

import os
import sys
import json
import time
from pathlib import Path
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "artifacts" / "ml-service"))

from inference_engine import get_engine, CardioVisionEngine


def main():
    print("=" * 70)
    print("CARDIOVISIONAI END-TO-END APPLICATION WORKFLOW VERIFICATION")
    print("=" * 70)

    # 1. Discover authorized test image
    test_img_path = Path("/Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy/test_imgs/retina.jpg")
    if not test_img_path.exists():
        # Fallback to test_imgs in workspace
        for p in Path("test_imgs").glob("*.jpg"):
            test_img_path = p
            break

    print(f"Loading test fundus image: {test_img_path}")
    assert test_img_path.exists(), f"Test image missing at {test_img_path}"
    img = Image.open(test_img_path).convert("RGB")
    print(f"Image dimensions: {img.size[0]}x{img.size[1]} RGB")

    # 2. Initialize engine and load models
    print("\n[Stage 1] Initializing CardioVisionEngine and loading checkpoints...")
    t0 = time.time()
    engine = get_engine()
    init_time = time.time() - t0
    print(f"Engine initialized on {engine.device} in {init_time:.2f}s")
    print("Model Status Register:")
    for k, v in engine.model_status.items():
        print(f"  - {k:<15}: {v}")

    # 3. Benchmark standalone RETFound ViT-Large forward latency
    print("\n[Stage 2] Benchmarking RETFound ViT-Large LoRA forward latency...")
    if engine.retfound_model is not None:
        # Warmup
        _ = engine.run_retfound_cvd(img)
        latencies = []
        for _ in range(5):
            t_start = time.perf_counter()
            _ = engine.run_retfound_cvd(img)
            latencies.append((time.perf_counter() - t_start) * 1000)
        avg_lat = sum(latencies) / len(latencies)
        print(f"RETFound ViT-Large Average Forward Latency: {avg_lat:.2f} ms ({engine.device})")

    # 4. Execute full pipeline with clinical covariates (Age 58, Female)
    print("\n[Stage 3] Executing complete inference pipeline with clinical covariates...")
    t_full_start = time.perf_counter()
    result = engine.run_full_pipeline(
        pil_image=img,
        lang="en",
        age=58.0,
        sex="female",
    )
    total_pipeline_time_ms = (time.perf_counter() - t_full_start) * 1000
    print(f"Total Full Pipeline Execution Time: {total_pipeline_time_ms:.2f} ms")

    # 5. Scientific Validation of Output Attributes
    print("\n[Stage 4] Validating scientific output contracts...")
    print(f"  EyePACS DR Diagnosis:    {result['diagnosis']} ({result['confidence']:.1f}% confidence)")
    print(f"  EyeQ Quality Class:      {result['quality']['quality_label']} (Acceptable: {result['is_valid_retina']})")
    print(f"  Grad-CAM Heatmap Status: {result['gradcam_status']}")

    cvd_data = result.get("cvd_experimental", {})
    print(f"  CVD Association Status:  {cvd_data.get('status')}")
    print(f"  Target Predictions (Multitask):")
    targets = cvd_data.get("target_predictions", {})
    for t_name, score in targets.items():
        print(f"    - {t_name.upper():<8}: {score*100:.1f}%")

    # Check that scientific caveats and non-calibrated risk flags are present
    assert result["is_calibrated_clinical_risk"] is False, "Violation: is_calibrated_clinical_risk must be False"
    assert "retrospective" in cvd_data.get("disclaimer", "").lower(), "Missing retrospective caveat in disclaimer"
    print("  Scientific Caveat Verified: Confirmed retrospective classification, NOT longitudinal 10-year risk.")

    # 6. Check for 0 Arabic characters in result payload
    import re
    res_str = json.dumps(result, ensure_ascii=False)
    arabic_matches = re.findall(r'[\u0600-\u06FF]', res_str)
    assert len(arabic_matches) == 0, f"Found {len(arabic_matches)} Arabic characters in result payload!"
    print(f"  Language Verification: Verified 0 Arabic characters in output payload.")

    # 7. Write verification artifact
    out_path = Path("/Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy/artifacts/e2e_verification_result.json")
    # Exclude heavy base64 strings from summary JSON
    summary_to_save = {k: v for k, v in result.items() if not k.endswith("_base64")}
    summary_to_save["benchmarks"] = {
        "device": str(engine.device),
        "engine_init_seconds": round(init_time, 2),
        "total_pipeline_ms": round(total_pipeline_time_ms, 2),
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(summary_to_save, f, indent=2)

    print(f"\n[Done] Successfully saved verification summary to: {out_path}")
    print("=" * 70)


if __name__ == "__main__":
    main()
