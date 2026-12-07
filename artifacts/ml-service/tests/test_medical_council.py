import os
import sys
import json
import asyncio
import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from medical_council import (
    MedicalCouncilEngine,
    SPECIALIST_PROFILES,
    CouncilSession,
    AskCouncilRequest,
    AskCouncilResponse,
)

def test_medical_council_specialist_roster():
    """Verify the council is composed of 5 distinct multidisciplinary specialists."""
    assert len(SPECIALIST_PROFILES) == 5
    assert "ophthalmologist" in SPECIALIST_PROFILES
    assert "cardiologist" in SPECIALIST_PROFILES
    assert "internist" in SPECIALIST_PROFILES
    assert "pharmacist" in SPECIALIST_PROFILES
    assert "cmo" in SPECIALIST_PROFILES

    # Check key medical roles and titles
    assert SPECIALIST_PROFILES["ophthalmologist"]["title"] == "AI Ophthalmologist"
    assert SPECIALIST_PROFILES["cardiologist"]["title"] == "AI Cardiologist"
    assert SPECIALIST_PROFILES["internist"]["title"] == "AI Internal Medicine Specialist"
    assert SPECIALIST_PROFILES["pharmacist"]["title"] == "AI Clinical Pharmacist"
    assert SPECIALIST_PROFILES["cmo"]["title"] == "AI Chief Medical Officer"

def test_evidence_formatting():
    """Verify evidence text formatter accurately includes DR classification, RETFound targets, and quality."""
    engine = MedicalCouncilEngine(llm_generate_fn=None)
    evidence = {
        "diagnosis": "Moderate NPDR",
        "confidence": 88.5,
        "quality": {
            "status": "CHECKED",
            "quality_label": "Good",
            "confidence": 0.94,
        },
        "segformer_summary": {
            "has_lesions": True,
            "lesion_classes_present": ["Microaneurysms", "Haemorrhages"],
            "lesion_ratio": 0.012,
        },
        "cvd_experimental": {
            "status": "CALCULATED",
            "targets": {
                "CVD": {"score": 0.467, "score_pct": 46.7},
                "CAD": {"score": 0.411, "score_pct": 41.1},
                "Stroke": {"score": 0.474, "score_pct": 47.4},
            },
        },
    }

    summary = engine.format_evidence_summary(evidence)
    assert "Moderate NPDR" in summary
    assert "88.5%" in summary
    assert "Good" in summary
    assert "Microaneurysms" in summary
    assert "Haemorrhages" in summary
    assert "Scientific Boundary" in summary

def test_council_deliberation_workflow():
    """Verify council deliberation executes 4 structured rounds and CMO synthesis."""
    async def run_test():
        async def mock_llm(prompt: str) -> str:
            if "Chief Medical Officer" in prompt:
                return json.dumps({
                    "consensus_agreements": ["Evidence demonstrates moderate NPDR microaneurysms"],
                    "active_disagreements": ["Degree to which retinal microaneurysms imply systemic CAD"],
                    "supported_findings": ["Good image quality", "SegFormer lesions verified"],
                    "evidence_gaps": ["No blood pressure or lipid values provided"],
                    "scientific_limitations": ["RETFound association is retrospective, not prospective 10-year risk"],
                    "recommended_clinical_actions": ["Comprehensive dilated eye exam with retina specialist within 3-6 months"],
                    "final_verdict": "Multidisciplinary consensus: Confirmed NPDR requiring retinal referral; cardiovascular correlation is experimental."
                })
            return "Specialist assessment: Observed moderate microvascular changes; requires rigorous clinical follow-up."

        engine = MedicalCouncilEngine(llm_generate_fn=mock_llm)
        evidence = {
            "diagnosis": "Moderate NPDR",
            "confidence": 88.5,
            "cvd_experimental": {
                "status": "CALCULATED",
                "targets": {"CVD": {"score": 0.467, "score_pct": 46.7}},
            },
        }

        session = await engine.deliberate(evidence, privacy_authorized=True)
        assert isinstance(session, CouncilSession)
        assert len(session.participating_agents) == 5
        assert session.round_4_synthesis is not None
        assert "Multidisciplinary consensus" in session.round_4_synthesis.final_verdict
        assert len(session.round_4_synthesis.recommended_clinical_actions) > 0
        assert session.model_identifier == "gemini-3.8-flash"
        assert session.provider_called == "google.genai"
        assert session.generation_status == "COMPLETED"
        assert session.fallback_used is False
        assert session.privacy_authorization is True
        assert session.execution_telemetry["specialist_passes"] == 8
        assert session.execution_telemetry["rounds_executed"] == 4
        assert len(session.execution_telemetry["passes_breakdown"]) == 8
        assert session.execution_telemetry["thinking_level"] == "HIGH"

    asyncio.run(run_test())

def test_ask_council_query():
    """Verify asking the council routes query to target specialist or full panel."""
    async def run_test():
        async def mock_llm(prompt: str) -> str:
            return "Specialist response: RETFound provides exploratory retrospective biomarker association only."

        engine = MedicalCouncilEngine(llm_generate_fn=mock_llm)
        req = AskCouncilRequest(
            question="What is the significance of the RETFound score for coronary disease?",
            evidence={"diagnosis": "Mild NPDR", "confidence": 85.0},
        )

        response = await engine.ask_council(req)
        assert isinstance(response, AskCouncilResponse)
        assert "AI Cardiologist" in response.targeted_specialists
        assert len(response.specialist_replies) > 0
        assert "AI Council responses are educational" in response.limitations

    asyncio.run(run_test())
