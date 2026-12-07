import os
import sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import pytest
from fastapi.testclient import TestClient
from main import app, LLMInsightsRequest, generate_local_evidence_insights

client = TestClient(app)

def test_local_evidence_insights_generation_en():
    req = LLMInsightsRequest(
        diagnosis="Severe",
        confidence=42.8,
        risk_label="Severe Non-Proliferative DR",
        lang="en",
        cvd_experimental={
            "targets": {
                "CVD": {"score_pct": 49.0},
                "CAD": {"score_pct": 47.7},
                "Stroke": {"score_pct": 43.4}
            }
        },
        quality={"quality_label": "Good"},
        gradcam_status="ok",
        yolo_boxes=[{"label": "microaneurysm"}],
        segformer_summary={"lesion_ratio": 0.042}
    )
    res = generate_local_evidence_insights(req, "Simulated upstream LLM outage")
    assert res["is_local_synthesis"] is True
    assert "[Model-Generated Evidence Summary" in res["clinical_insight"]
    assert "Severe" in res["clinical_insight"]
    assert "42.8%" in res["clinical_insight"]
    assert "EyeQ" in res["clinical_insight"]
    assert "proof of clinical correctness" in res["clinical_insight"]
    assert "49.0%" in res["cardio_link"]
    assert "47.7%" in res["cardio_link"]
    assert "43.4%" in res["cardio_link"]
    assert "Unable to generate" not in res["clinical_insight"]
    assert "Unable to generate" not in res["cardio_link"]

def test_local_evidence_insights_generation_ar():
    req = LLMInsightsRequest(
        diagnosis="Proliferative",
        confidence=88.5,
        risk_label="Proliferative DR",
        lang="ar",
        cvd_experimental={
            "targets": {
                "CVD": {"score_pct": 62.1},
                "CAD": {"score_pct": 58.4},
                "Stroke": {"score_pct": 51.0}
            }
        },
        quality={"quality_label": "Usable"},
        gradcam_status="ok"
    )
    res = generate_local_evidence_insights(req)
    assert res["is_local_synthesis"] is True
    assert "Proliferative" in res["clinical_insight"]
    assert "88.5%" in res["clinical_insight"]
    assert "62.1%" in res["cardio_link"]
    assert "58.4%" in res["cardio_link"]
    assert "تعذر توليد" not in res["clinical_insight"]

def test_llm_insights_endpoint_resilience(monkeypatch):
    # Verify deterministic local synthesis when Gemini client is unconfigured (zero paid API calls)
    import main as ml_main
    monkeypatch.setattr(ml_main, "gemini_client", None)
    payload = {
        "diagnosis": "Moderate",
        "confidence": 76.4,
        "risk_label": "Moderate Non-Proliferative DR",
        "lang": "en",
        "cvd_experimental": {
            "targets": {
                "CVD": {"score_pct": 35.2},
                "CAD": {"score_pct": 31.0},
                "Stroke": {"score_pct": 28.5}
            }
        },
        "quality": {"quality_label": "Good"},
        "gradcam_status": "ok"
    }
    response = client.post("/llm-insights", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert "Moderate" in data["clinical_insight"]
    assert "76.4%" in data["clinical_insight"]
    assert "35.2%" in data["cardio_link"]
    assert "Unable to generate clinical analysis at this time." not in data["clinical_insight"]
    assert "Unable to generate cardiac link at this time." not in data["cardio_link"]
