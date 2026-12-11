import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import numpy as np
import pytest
import torch
from fastapi.testclient import TestClient
from PIL import Image

# We import the FastAPI app and functions
# Before importing, we must ensure the models are available or mocked?
# If the app loads models on import, it will use the attached_assets.
from main import app, generate_gradcam, overlay_gradcam
from inference_engine import get_engine

client = TestClient(app)

def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"

@pytest.mark.legacy_pytorch_checkpoint
def test_gradcam_logic():
    engine = get_engine()
    model = engine.eyepacs_model
    assert model is not None, "EyePACS ConvNeXt model must be loaded"

    dummy_tensor = torch.randn(1, 3, 448, 448, device=engine.device)
    try:
        cam = generate_gradcam(model, dummy_tensor)
        assert isinstance(cam, np.ndarray)
        assert cam.shape == (224, 224)
        assert np.isfinite(cam).all()
        assert 0.0 <= float(cam.min()) <= float(cam.max()) <= 1.0
        assert len(model.features[-1]._forward_hooks) == 0
        assert len(model.features[-1]._backward_hooks) == 0
    finally:
        model.zero_grad(set_to_none=True)

def test_overlay_gradcam():
    pil_image = Image.new("RGB", (224, 224), (255, 128, 0))
    dummy_cam = np.random.rand(224, 224).astype(np.float32)
    overlay = overlay_gradcam(pil_image, dummy_cam)
    assert isinstance(overlay, np.ndarray)
    assert overlay.shape == (224, 224, 3)

def test_stream_dummy():
    # Test that the streaming endpoint rejects bad requests or works with a mock
    # Wait, the stream endpoint is an async generator, TestClient handles GET/POST.
    payload = {
        "diagnosis": "Normal",
        "risk_percent": 12.0,
        "lang": "en"
    }
    # But the /analyze endpoint streams NDJSON
    # We can test /analyze with a dummy image
    # We need a valid base64 image
    dummy_img = Image.new("RGB", (224, 224), (255, 255, 255))
    import base64
    import io
    buf = io.BytesIO()
    dummy_img.save(buf, format="JPEG")
    b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
    
    response = client.get("/llm-insights-stream?diagnosis=Normal&risk_percent=12.0&lang=en")
    # Actually wait, maybe it doesn't need base64 for the stream. Let's just check the response status.
    assert response.status_code == 200
