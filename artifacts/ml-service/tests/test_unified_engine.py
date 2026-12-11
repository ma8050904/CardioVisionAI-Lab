"""
Unit tests for CardioVisionAI Unified Inference Engine.
Empirically verifies:
- P0: Removal of arbitrary DR-to-CVD risk mapping.
- P0: Fail-closed model loading (no untrained random model fallbacks).
- P1: EyeQ quality screening gate.
- P1: EyePACS 5-class DR classification.
- P1: FGADR SegFormer lesion segmentation.
- P1: YOLOv11x finding detection.
- P1: Clinical CVD multimodal association scores and scientific disclaimers.
"""

import os
import sys
import pytest
import numpy as np
import torch
from PIL import Image

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from inference_engine import (
    CardioVisionEngine,
    get_engine,
    ModelUnavailableError,
    ModelCompatibilityError,
    QualityRejectionError,
)
import main


def test_p0_no_risk_values_constant():
    """Verify RISK_VALUES constant is completely removed from main and engine."""
    assert not hasattr(main, "RISK_VALUES"), "CRITICAL DEFECT: RISK_VALUES constant still exists in main.py!"
    assert not hasattr(CardioVisionEngine, "RISK_VALUES"), "CRITICAL DEFECT: RISK_VALUES constant found in engine!"


def test_p0_fail_closed_missing_checkpoint(tmp_path):
    """Verify system strictly raises ModelUnavailableError when a required checkpoint is missing."""
    engine = CardioVisionEngine()
    engine.training_runs_dir = tmp_path / "non_existent_runs"
    
    with pytest.raises(ModelUnavailableError):
        engine._load_eyepacs()
    
    assert engine.model_status["eyepacs"] == "MISSING_CHECKPOINT"
    assert engine.eyepacs_model is None, "Untrained model was silently created! Must fail-closed!"


@pytest.mark.legacy_pytorch_checkpoint
def test_p1_eyeq_quality_gate():
    """Verify EyeQ detects and flags non-fundus / degraded images as Reject."""
    engine = get_engine()
    assert engine.eyeq_model is not None, "EyeQ model must be loaded"

    # Solid noise/blank image
    bad_img = Image.new("RGB", (256, 256), (10, 10, 10))
    res = engine.assess_quality(bad_img)
    
    assert res["status"] == "CHECKED"
    assert res["quality_label"] in ["Good", "Usable", "Reject"]
    assert "probabilities" in res
    assert len(res["probabilities"]) == 3
    # Solid dark square should be rejected
    assert res["quality_label"] == "Reject"
    assert res["is_acceptable"] is False


@pytest.mark.legacy_pytorch_checkpoint
def test_p1_eyepacs_five_class_classification():
    """Verify EyePACS outputs genuine 5-class probability distribution."""
    engine = get_engine()
    assert engine.eyepacs_model is not None, "EyePACS model must be loaded"

    test_fundus = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../test_imgs/001.jpg"))
    if os.path.exists(test_fundus):
        img = Image.open(test_fundus)
        pipeline_res = engine.run_full_pipeline(img, lang="en")
    else:
        img = Image.new("RGB", (256, 256), (180, 80, 50))
        pipeline_res = engine.run_full_pipeline(img, lang="en", skip_quality_gate=True)

    assert pipeline_res["diagnosis"] in engine.DR_CLASSES
    assert 0 <= pipeline_res["dr_grade_index"] <= 4
    assert 0.0 <= pipeline_res["confidence"] <= 100.0
    assert len(pipeline_res["all_probs"]) == 5
    assert np.isclose(sum(pipeline_res["all_probs"].values()), 1.0, atol=1e-3)


@pytest.mark.legacy_pytorch_checkpoint
def test_p1_clinical_cvd_experimental_scores():
    """Verify Clinical CVD calculates genuine experimental association scores."""
    engine = get_engine()
    assert engine.clinical_cvd_model is not None, "Clinical CVD model must be loaded"

    # Age 60, Male
    res = engine.run_clinical_cvd(age=60.0, sex="male")
    assert res["status"] == "CALCULATED"
    assert res["is_experimental"] is True
    assert res["calibrated_clinical_risk"] is False
    assert "CVD" in res["targets"]
    assert "CAD" in res["targets"]
    assert "Stroke" in res["targets"]
    
    cvd_score = res["targets"]["CVD"]["score"]
    assert 0.0 <= cvd_score <= 1.0
    assert "experimental research" in res["disclaimer"].lower()


@pytest.mark.legacy_pytorch_checkpoint
def test_p1_clinical_cvd_missing_covariates():
    """Verify that omitting Age/Sex does not invent a cardiovascular risk score."""
    engine = get_engine()
    res = engine.run_clinical_cvd(age=None, sex=None)
    assert res["status"] == "NOT_PROVIDED"
    assert res["is_experimental"] is True


@pytest.mark.legacy_pytorch_checkpoint
def test_p1_segformer_inference():
    """Verify SegFormer outputs segmentation overlay and finding list."""
    engine = get_engine()
    if engine.segformer_model is not None:
        img = Image.new("RGB", (640, 640), (120, 60, 40))
        b64, findings = engine.run_segformer_lesions(img)
        assert b64 is not None
        assert isinstance(findings, list)


@pytest.mark.legacy_pytorch_checkpoint
def test_p1_yolo_inference():
    """Verify YOLOv11x inference returns formatted boxes and image."""
    engine = get_engine()
    if engine.yolo_model is not None:
        img = Image.new("RGB", (640, 640), (120, 60, 40))
        b64, boxes = engine.run_yolo_findings(img)
        assert b64 is not None
        assert isinstance(boxes, list)


@pytest.mark.legacy_pytorch_checkpoint
def test_p1_retfound_image_inference():
    """Verify RETFound ViT-Large runs real image inference and produces multitask targets."""
    engine = get_engine()
    assert engine.retfound_model is not None, "RETFound model must be loaded"
    img = Image.new("RGB", (224, 224), (130, 65, 45))
    res = engine.run_retfound_cvd(img)
    assert res["status"] == "CALCULATED"
    assert res["is_experimental"] is True
    assert "targets" in res
    assert "CVD" in res["targets"]
    assert "CAD" in res["targets"]
    assert "Stroke" in res["targets"]
    assert 0.0 <= res["targets"]["CVD"]["score"] <= 1.0
    assert 0.0 <= res["targets"]["CAD"]["score"] <= 1.0
    assert 0.0 <= res["targets"]["Stroke"]["score"] <= 1.0


@pytest.mark.legacy_pytorch_checkpoint
def test_p1_full_pipeline_contract():
    """Verify complete response schema alignment with frontend and API expectations."""
    engine = get_engine()
    test_fundus = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../test_imgs/001.jpg"))
    if os.path.exists(test_fundus):
        img = Image.open(test_fundus)
        res = engine.run_full_pipeline(img, lang="en", age=55.0, sex="female")
    else:
        img = Image.new("RGB", (256, 256), (150, 70, 50))
        res = engine.run_full_pipeline(img, lang="en", age=55.0, sex="female", skip_quality_gate=True)

    # Contract checks
    assert "diagnosis" in res
    assert "confidence" in res
    assert "dr_grade_index" in res
    assert "all_probs" in res
    assert "quality" in res
    assert "cvd_experimental" in res
    assert "target_predictions" in res["cvd_experimental"]
    assert "cvd" in res["cvd_experimental"]["target_predictions"]
    assert "cad" in res["cvd_experimental"]["target_predictions"]
    assert "stroke" in res["cvd_experimental"]["target_predictions"]
    assert res["cvd_experimental"]["image_retfound"]["status"] == "CALCULATED"
    assert "gradcam_base64" in res
    assert "yolo_boxes" in res
    assert "model_provenance" in res
    assert res["cvd_experimental"]["multimodal_fusion"]["status"] == "CALCULATED"
    assert "late probability blend calculated" in res["model_provenance"]["cvd_association"]
    assert res["model_provenance"]["cvd_clinical_head"] == "Clinical-only MLP (GELU, fold 0)"
    assert "research_disclaimer" in res
    assert res["is_calibrated_clinical_risk"] is False

    res_no_cov = engine.run_full_pipeline(
        img, lang="en", skip_quality_gate=not os.path.exists(test_fundus)
    )
    assert res_no_cov["cvd_experimental"]["multimodal_fusion"]["status"] == "UNAVAILABLE"
    assert "multimodal fusion unavailable" in res_no_cov["model_provenance"]["cvd_association"]


@pytest.mark.legacy_pytorch_checkpoint
def test_p1_eyeq_shadow_mode_accepts_interpretable_retina():
    """Verify an interpretable retinal image proceeds automatically even when EyeQ predicts Reject."""
    engine = get_engine()
    test_fundus = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../test_imgs/retina.jpg"))
    img = Image.open(test_fundus).convert("RGB")
    # Darken/warm-shift the retinal image or use tight center crop so EyeQ predicts Reject while retina remains interpretable
    w, h = img.size
    tight_crop = img.crop((int(w * 0.25), int(h * 0.25), int(w * 0.75), int(h * 0.75))).resize((184, 187))
    q_res = engine.assess_quality(tight_crop)
    assert q_res["status"] == "CHECKED"
    assert q_res["mode"] == "shadow_monitoring"
    assert q_res["usability"]["is_interpretable"] is True
    assert q_res["is_acceptable"] is True
    # Full pipeline runs automatically without skip_quality_gate
    full_res = engine.run_full_pipeline(tight_crop, lang="en")
    assert full_res["is_valid_retina"] is True
    assert full_res["diagnosis"] in engine.DR_CLASSES


@pytest.mark.legacy_pytorch_checkpoint
def test_p1_uninterpretable_images_rejected_by_safeguard():
    """Verify genuinely uninterpretable images (blank, pure noise, non-retinal blue/gray) are rejected."""
    engine = get_engine()
    # 1. Pure uncorrelated random noise
    rng = np.random.default_rng(42)
    noise_arr = rng.integers(0, 255, size=(256, 256, 3), dtype=np.uint8)
    noise_img = Image.fromarray(noise_arr)
    assert engine.assess_quality(noise_img)["is_acceptable"] is False
    with pytest.raises(QualityRejectionError):
        engine.run_full_pipeline(noise_img)

    # 2. Non-retinal blue/cyan gradient image
    xx, yy = np.meshgrid(np.linspace(20, 200, 256), np.linspace(20, 200, 256))
    non_retinal = np.stack([xx * 0.2, yy * 0.8, xx], axis=-1).astype(np.uint8)
    non_retinal_img = Image.fromarray(non_retinal)
    assert engine.assess_quality(non_retinal_img)["is_acceptable"] is False
    with pytest.raises(QualityRejectionError):
        engine.run_full_pipeline(non_retinal_img)


@pytest.mark.legacy_pytorch_checkpoint
def test_p1_rgba_png_segformer_and_pipeline():
    """Verify RGBA PNG images do not fail with 4-channel broadcast errors in SegFormer."""
    engine = get_engine()
    test_fundus = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../test_imgs/retina.jpg"))
    rgba_img = Image.open(test_fundus).convert("RGBA")
    b64, findings = engine.run_segformer_lesions(rgba_img)
    assert b64 is not None
    assert isinstance(findings, list)


@pytest.mark.legacy_pytorch_checkpoint
def test_p1_preprocessing_error_never_masquerades_as_reject(monkeypatch):
    """Verify EyeQ preprocessing exceptions return PREPROCESSING_ERROR and never fabricate a 100% Reject prediction."""
    import inference_engine
    engine = get_engine()
    test_fundus = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../test_imgs/retina.jpg"))
    img = Image.open(test_fundus).convert("RGB")

    def broken_preprocess(_):
        raise ValueError("simulated_preprocess_crash")

    monkeypatch.setattr(inference_engine, "process_without_gb", broken_preprocess)
    res = engine.assess_quality(img)
    assert res["status"] == "PREPROCESSING_ERROR"
    assert res["quality_label"] == "Unknown"
    assert res["confidence"] is None
    assert res["probabilities"] == {}
    assert "simulated_preprocess_crash" in res["preprocessing_error"]
    assert res["is_acceptable"] is True
    assert res["gradability_tier"] in ("Interpretable", "Partially Interpretable")
