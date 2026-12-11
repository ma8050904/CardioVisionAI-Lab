"""Contract regressions; stubs are explicitly not clinical or model acceptance evidence."""
import base64
import io
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import torch
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from inference_engine import CardioVisionEngine, ModelUnavailableError, QualityRejectionError


@pytest.fixture
def engine():
    result = CardioVisionEngine()
    result.device = torch.device("cpu")
    return result


class Logits(torch.nn.Module):
    def __init__(self, values):
        super().__init__()
        self.values = torch.tensor([values], dtype=torch.float32)

    def forward(self, tensor):
        return self.values


def test_quality_confidence_uses_selected_class(engine):
    engine.eyeq_model = Logits([-1.0, 2.0, 0.0])
    image = Image.open(Path(__file__).resolve().parents[3] / "test_imgs/retina.jpg")
    result = engine.assess_quality(image)
    assert result["quality_label"] == "Usable"
    assert result["confidence"] == pytest.approx(result["probabilities"]["Usable"])
    assert sum(result["probabilities"].values()) == pytest.approx(1.0)
    assert result["is_acceptable"] is True


def test_missing_quality_model_blocks_analysis_without_placeholder(engine):
    result = engine.assess_quality(Image.new("RGB", (32, 32)))
    assert result["confidence"] is None
    assert result["is_acceptable"] is False
    with pytest.raises(ModelUnavailableError):
        engine.run_full_pipeline(Image.new("RGB", (32, 32)))


def test_missing_dr_checkpoint_is_not_random_model(engine, tmp_path):
    engine.training_runs_dir = tmp_path
    with pytest.raises(ModelUnavailableError):
        engine._load_eyepacs()
    assert engine.eyepacs_model is None
    assert engine.model_status["eyepacs"] == "MISSING_CHECKPOINT"
    engine.assess_quality = lambda _: {"is_acceptable": True}
    with pytest.raises(ModelUnavailableError):
        engine.run_full_pipeline(Image.new("RGB", (32, 32)))


def test_rejected_quality_blocks_before_dr(engine):
    engine.assess_quality = lambda _: {"is_acceptable": False, "status": "CHECKED", "quality_label": "Reject", "probabilities": {"Reject": 1.0}}
    with pytest.raises(QualityRejectionError):
        engine.run_full_pipeline(Image.new("RGB", (32, 32)))


def test_segmentation_overlapping_masks_share_one_union(engine):
    logits = torch.full((1, 4, 4, 4), -10.0)
    logits[0, 0, 0, 0] = 10
    logits[0, 1, 0, 0] = 10
    logits[0, 1, 1, 1] = 10
    engine.segformer_model = lambda _: SimpleNamespace(logits=logits)
    engine.segformer_thresholds = dict.fromkeys(engine.SEGFORMER_CLASSES, .8)
    overlay, findings = engine.run_segformer_lesions(Image.new("RGB", (4, 4)))
    assert [(item["class"], item["pixels"]) for item in findings] == [("EX", 1), ("SE", 2)]
    assert engine.last_segformer_summary["lesion_pixels"] == 2
    assert engine.last_segformer_summary["lesion_ratio"] == 2/16
    assert Image.open(io.BytesIO(base64.b64decode(overlay))).size == (4, 4)


def test_missing_optional_models_are_unavailable_without_scores(engine):
    assert engine.run_retfound_cvd(Image.new("RGB", (32, 32)))["status"] == "UNAVAILABLE"
    assert "targets" not in engine.run_retfound_cvd(Image.new("RGB", (32, 32)))
    assert engine.run_clinical_cvd(58, "female")["status"] == "UNAVAILABLE"
    assert engine.run_clinical_cvd(None, None)["status"] == "NOT_PROVIDED"
    overlay, findings = engine.run_segformer_lesions(Image.new("RGB", (32, 32)))
    assert overlay is None and findings == []
    assert engine.last_segformer_summary["status"] == "UNAVAILABLE"


@pytest.mark.legacy_pytorch_checkpoint
def test_clinical_gelu_matches_independent_checkpoint_reference(engine):
    engine._load_clinical_cvd()
    training_ckpt = engine.training_runs_dir / "cvd_fusion_v1/20261010_003448_383776/fold_0/clinical_head.pt"
    path = training_ckpt if training_ckpt.exists() else (engine.checkpoints_dir / "cvd_fusion/clinical_head.pt")
    state = torch.load(path, map_location="cpu")["state_dict"]
    x = torch.tensor([[(58-engine.clinical_mean)/engine.clinical_std, 1., 0.]])
    x = torch.nn.functional.gelu(torch.nn.functional.linear(x, state["clinical.0.weight"], state["clinical.0.bias"]))
    x = torch.nn.functional.gelu(torch.nn.functional.linear(x, state["head.0.weight"], state["head.0.bias"]))
    expected = torch.sigmoid(torch.nn.functional.linear(x, state["head.3.weight"], state["head.3.bias"]))[0]
    actual = engine.run_clinical_cvd(58, "female")
    assert actual["status"] == "CALCULATED"
    for i, label in enumerate(["CVD", "CAD", "Stroke"]):
        assert actual["targets"][label]["score"] == pytest.approx(float(expected[i]), abs=5e-5)
    assert engine.run_clinical_cvd(500, "female")["status"] == "ERROR"
    assert engine.run_clinical_cvd(58, "invalid")["status"] == "ERROR"


def test_gradcam_failure_removes_hooks(engine):
    class Broken(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.features = torch.nn.Sequential(torch.nn.Identity())
        def forward(self, x):
            raise RuntimeError("intentional forward failure")
    engine.eyepacs_model = Broken()
    engine.dr_input = lambda _: (torch.zeros(1, 3, 4, 4), (0, 0, 4, 4))
    with pytest.raises(RuntimeError):
        engine.generate_convnext_gradcam(Image.new("RGB", (4, 4)), 0)
    layer = engine.eyepacs_model.features[-1]
    assert not layer._forward_hooks and not layer._backward_hooks
