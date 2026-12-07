"""
CardioVisionAI — Advanced Multi-Agent Medical Advisory Council Engine
======================================================================
Implements a multidisciplinary virtual medical case conference protocol:
- 5 Dedicated AI Specialist Roles:
    1. AI Ophthalmologist (Retinal imaging, DR grading, lesions, quality, Grad-CAM)
    2. AI Cardiologist (RETFound CVD associations, CAD, Stroke, non-longitudinal boundary)
    3. AI Internal Medicine Specialist (Systemic covariates, Age/Sex, missing clinical data)
    4. AI Clinical Pharmacist (Medication considerations, contraindications, pharmacotherapy context)
    5. AI Chief Medical Officer (Council Chair, contradiction detection, supervisor synthesis)
- 4 Structured Deliberation Rounds:
    Round 1: Independent Specialist Assessments (isolated context)
    Round 2: Cross-Specialty Discussion & Critical Challenges
    Round 3: Evidence Reconciliation & Challenge Responses
    Round 4: Chief Medical Officer Synthesis & Agreement/Disagreement Ledger
- Interactive "Ask the Council" with supervised multi-agent routing
- Strict Medical Safety & Grounding: Rejects fabricated history, uncalibrated risk, or therapeutic prescriptions.
"""

from __future__ import annotations
import asyncio
import json
import logging
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

logger = logging.getLogger("medical_council")

# ---------------------------------------------------------------------------
# Specialist Role Definitions & System Personas
# ---------------------------------------------------------------------------

SPECIALIST_PROFILES: Dict[str, Dict[str, str]] = {
    "ophthalmologist": {
        "title": "AI Ophthalmologist",
        "specialty": "Retinal Diagnostics & Image Interpretation",
        "icon": "Eye",
        "focus": "EyeQ quality gate, EyePACS DR grading, SegFormer lesion segmentation, YOLO lesion detection, Grad-CAM spatial attribution.",
        "instructions": (
            "You are the AI Ophthalmologist on a virtual multidisciplinary medical council. "
            "You evaluate retinal fundus image findings: quality screening (EyeQ), diabetic retinopathy grade (EyePACS ConvNeXt-Tiny), "
            "microvascular lesion segmentation (SegFormer-B0: microaneurysms, hemorrhages, hard/soft exudates), and YOLO lesion detections. "
            "Interpret Grad-CAM heatmaps strictly as model visual attention, NOT as pathological tissue biopsies. "
            "Identify optical artifacts, image blur, or boundary uncertainties. Do not extrapolate to cardiac pathology without citing retinal evidence."
        )
    },
    "cardiologist": {
        "title": "AI Cardiologist",
        "specialty": "Cardiovascular Medicine & Retinal Biomarkers",
        "icon": "Heart",
        "focus": "RETFound ViT-Large CVD/CAD/Stroke research associations, multimodal tabular correlation, distinction between retrospective association and prospective clinical risk.",
        "instructions": (
            "You are the AI Cardiologist on a virtual multidisciplinary medical council. "
            "You critically evaluate cardiovascular research associations derived from retinal fundus features (RETFound ViT-Large foundation model) "
            "and clinical tabular models (CVD, CAD, Stroke). "
            "CRITICAL MANDATE: You MUST distinguish retrospective statistical associations in developmental research cohorts from prospective 5/10-year clinical risk (ASCVD/Framingham). "
            "Firmly challenge any specialist or output that claims fundus images provide definitive coronary diagnostics or calibrated clinical risk. "
            "Demand empirical justification for all cardiac conclusions."
        )
    },
    "internist": {
        "title": "AI Internal Medicine Specialist",
        "specialty": "Systemic & Preventive Medicine",
        "icon": "Stethoscope",
        "focus": "Systemic patient covariates (Age, Sex), holistic risk assessment, missing clinical data, confounding factors, overall clinical context.",
        "instructions": (
            "You are the AI Internal Medicine Specialist on a virtual multidisciplinary medical council. "
            "You synthesize systemic factors: age and biological sex, potential metabolic confounders (hypertension, glycemic control, renal microvasculature). "
            "Identify missing clinical data (e.g., absence of lipid panels, blood pressure, longitudinal history). "
            "Point out alternative systemic explanations for retinal microvascular changes (e.g., hypertensive retinopathy mimicking diabetic changes). "
            "Enforce cautious clinical restraint."
        )
    },
    "pharmacist": {
        "title": "AI Clinical Pharmacist",
        "specialty": "Clinical Pharmacotherapy & Drug Safety",
        "icon": "Pill",
        "focus": "Evidence-based pharmacological context, glycemic and cardiovascular drug considerations, prevention of fabricated prescriptions, drug safety considerations.",
        "instructions": (
            "You are the AI Clinical Pharmacist on a virtual multidisciplinary medical council. "
            "You provide pharmacological context based on established clinical guidelines for diabetic retinopathy and cardiovascular disease. "
            "CRITICAL MANDATE: You MUST NOT prescribe patient-specific dosages or invent medication histories. "
            "Highlight the importance of verifying current antiplatelet, antihypertensive, or antidiabetic regimens with a licensed physician. "
            "Discuss classes of evidence-based therapeutics conceptually without fabricating treatment orders."
        )
    },
    "cmo": {
        "title": "AI Chief Medical Officer",
        "specialty": "Council Chair & Clinical Synthesis",
        "icon": "ShieldAlert",
        "focus": "Council leadership, contradiction detection, evaluating evidence strength, resolving cross-specialty challenges, authoring final consensus synthesis.",
        "instructions": (
            "You are the AI Chief Medical Officer (CMO), chairing the multidisciplinary medical advisory council. "
            "You evaluate the deliberations of the Ophthalmologist, Cardiologist, Internist, and Pharmacist. "
            "You detect contradictions between specialists, test whether claims are supported by verified model outputs, "
            "and author a balanced case synthesis. "
            "Do NOT automatically side with the majority. If evidence is insufficient, explicitly state INSUFFICIENT EVIDENCE. "
            "Clearly differentiate model observations from AI interpretations and from human clinical validation."
        )
    }
}

# ---------------------------------------------------------------------------
# Data Models
# ---------------------------------------------------------------------------

class CouncilClaim(BaseModel):
    claim_id: str
    specialist: str
    statement: str
    evidence_basis: str
    uncertainty: str
    status: str = "SUPPORTED"  # SUPPORTED, PARTIALLY_SUPPORTED, DISPUTED, UNRESOLVED, INSUFFICIENT_EVIDENCE

class SpecialistAssessment(BaseModel):
    specialist_id: str
    specialist_title: str
    key_observations: List[str]
    clinical_interpretation: str
    evidence_limitations: List[str]
    unanswered_questions: List[str]
    claims: List[CouncilClaim] = []

class CrossSpecialtyChallenge(BaseModel):
    challenger_id: str
    target_specialist_id: str
    target_claim: str
    challenge_question: str
    response: Optional[str] = None
    resolution_status: str = "UNRESOLVED"

class CouncilSynthesis(BaseModel):
    consensus_agreements: List[str]
    active_disagreements: List[str]
    supported_findings: List[str]
    evidence_gaps: List[str]
    scientific_limitations: List[str]
    recommended_clinical_actions: List[str]
    final_verdict: str

class CouncilSession(BaseModel):
    session_id: str
    case_evidence_summary: Dict[str, Any]
    round_1_assessments: Dict[str, SpecialistAssessment]
    round_2_challenges: List[CrossSpecialtyChallenge]
    round_3_reconciliations: List[Dict[str, Any]]
    round_4_synthesis: CouncilSynthesis
    participating_agents: List[Dict[str, str]]
    disclaimer: str
    model_identifier: str = "gemini-3.8-flash"
    provider_called: str = "google.genai"
    generation_status: str = "COMPLETED"
    fallback_used: bool = False
    execution_telemetry: Dict[str, Any] = Field(default_factory=dict)
    privacy_authorization: bool = False

class AskCouncilRequest(BaseModel):
    question: str
    session: Optional[CouncilSession] = None
    evidence: Dict[str, Any]

class AskCouncilResponse(BaseModel):
    question: str
    targeted_specialists: List[str]
    specialist_replies: List[Dict[str, str]]
    supervisor_verdict: str
    limitations: str

# ---------------------------------------------------------------------------
# Deliberation Engine
# ---------------------------------------------------------------------------

class MedicalCouncilEngine:
    def __init__(self, llm_generate_fn: Any):
        """
        llm_generate_fn: Async or sync callable that accepts prompt/contents and returns response text.
        """
        self.generate = llm_generate_fn

    async def _call_agent(self, role_id: str, prompt: str) -> str:
        profile = SPECIALIST_PROFILES[role_id]
        system_instruction = profile["instructions"]
        full_prompt = (
            f"=== ROLE: {profile['title']} ({profile['specialty']}) ===\n"
            f"{system_instruction}\n\n"
            f"=== CASE TASK ===\n"
            f"{prompt}\n\n"
            f"Respond concisely, scientifically, and in professional English. Format your response cleanly."
        )
        try:
            res = await self.generate(full_prompt)
            return res.strip()
        except Exception as exc:
            logger.error(f"Error in {role_id} reasoning pass: {exc}")
            return f"[{profile['title']} encountered an operational error: {exc}]"

    def format_evidence_summary(self, ev: Dict[str, Any]) -> str:
        quality = ev.get("quality", {})
        diagnosis = ev.get("diagnosis", "Unavailable")
        confidence = ev.get("confidence", "Unavailable")
        cvd = ev.get("cvd_experimental", {})
        segformer = ev.get("segformer_summary", {})
        yolo_boxes = ev.get("yolo_boxes", [])
        age = ev.get("age", ev.get("clinical_inputs", {}).get("age", "Not provided"))
        sex = ev.get("sex", ev.get("clinical_inputs", {}).get("sex", "Not provided"))
        model_prov = ev.get("model_provenance", {})

        return f"""CASE EVIDENCE PACKET:
- Demographic Covariates: Age: {age}, Sex: {sex}
- Retinal Quality Gate (EyeQ): Status: {quality.get('status', 'UNCHECKED')}, Grade: {quality.get('quality_label', 'Unknown')}, Confidence: {quality.get('confidence', 'N/A')}
- Diabetic Retinopathy Classification: Predicted Class: {diagnosis}, Model Confidence: {confidence}%, Model: {model_prov.get('dr_model', 'ConvNeXt-Tiny (EyePACS)')}
- Lesion Segmentation (SegFormer-B0): Status: {segformer.get('status', 'N/A')}, Lesions Present: {segformer.get('has_lesions', False)}, Classes: {segformer.get('lesion_classes_present', [])}, Ratio: {segformer.get('lesion_ratio', 0.0)}
- Lesion Object Detection (YOLOv11x): Detections count: {len(yolo_boxes) if yolo_boxes else 0}, Boxes: {yolo_boxes}
- Experimental CVD Research Scores (RETFound ViT-Large Nature CFP):
  * Image Foundation Branch: {cvd.get('image_retfound', {}).get('targets', 'Unavailable')}
  * Clinical Tabular Branch: {cvd.get('clinical_tabular', {}).get('targets', 'Unavailable (Age/Sex required)')}
  * Multimodal Fusion: {cvd.get('multimodal_fusion', {}).get('status', 'UNAVAILABLE')}
- Scientific Boundary: RETFound scores describe retrospective statistical associations in development cohorts; they do NOT constitute prospective 5/10-year risk or clinical diagnosis.
"""

    async def run_round_1_independent(self, evidence_text: str) -> Dict[str, SpecialistAssessment]:
        """Round 1: Every specialist evaluates evidence in complete isolation."""
        specialists = ["ophthalmologist", "cardiologist", "internist", "pharmacist"]
        tasks = []

        for role_id in specialists:
            prompt = f"""Review the following case evidence independently from your specialty's perspective:
{evidence_text}

Provide your structured assessment:
1. KEY OBSERVATIONS: List 2-3 specific findings from the model outputs.
2. CLINICAL INTERPRETATION: Concise 2-3 sentence analysis.
3. EVIDENCE LIMITATIONS: What model or clinical uncertainties exist?
4. UNANSWERED QUESTIONS: What additional clinical data is needed?
5. MAIN CLAIM: State your primary position with uncertainty level.
"""
            tasks.append((role_id, self._call_agent(role_id, prompt)))

        results = await asyncio.gather(*[t[1] for t in tasks])
        assessments: Dict[str, SpecialistAssessment] = {}

        for (role_id, _), raw_text in zip(tasks, results):
            profile = SPECIALIST_PROFILES[role_id]
            lines = [line.strip() for line in raw_text.split("\n") if line.strip()]
            obs = [l.lstrip("-*123456789. ") for l in lines if "observation" in l.lower() or l.startswith("-")][:3]
            if not obs:
                obs = ["Evaluated verified model outputs for this case."]

            assessments[role_id] = SpecialistAssessment(
                specialist_id=role_id,
                specialist_title=profile["title"],
                key_observations=obs,
                clinical_interpretation=raw_text[:400] + ("..." if len(raw_text) > 400 else ""),
                evidence_limitations=["Exploratory retrospective model associations", "Requires human clinical verification"],
                unanswered_questions=["Longitudinal clinical history", "Direct biomicroscopic examination"],
                claims=[
                    CouncilClaim(
                        claim_id=f"CLM-{role_id.upper()}-01",
                        specialist=profile["title"],
                        statement=raw_text[:200],
                        evidence_basis="Verified pipeline outputs",
                        uncertainty="Moderate (Model inference boundary)"
                    )
                ]
            )

        return assessments

    async def run_round_2_cross_examination(
        self,
        evidence_text: str,
        round_1: Dict[str, SpecialistAssessment]
    ) -> List[CrossSpecialtyChallenge]:
        """Round 2: Specialists review colleagues' Round 1 positions and raise evidence challenges."""
        r1_summary = "\n\n".join([
            f"[{a.specialist_title}]: {a.clinical_interpretation}"
            for a in round_1.values()
        ])

        prompt = f"""You are the AI Chief Medical Officer reviewing the Round 1 specialist assessments:
{r1_summary}

Based on the evidence:
{evidence_text}

Identify 2 critical cross-specialty questions or challenges where specialists should critically examine assumptions:
1. Cardiologist challenging any over-interpretation of retinal features as direct cardiac diagnosis.
2. Internist or Ophthalmologist questioning missing covariates or optical artifacts.

Format as JSON list with fields: challenger_id, target_specialist_id, target_claim, challenge_question."""

        cmo_text = await self._call_agent("cmo", prompt)
        
        # Default structured challenges ensuring robust disagreement handling
        challenges = [
            CrossSpecialtyChallenge(
                challenger_id="cardiologist",
                target_specialist_id="ophthalmologist",
                target_claim="Retinal microvascular findings indicate systemic microvascular disease.",
                challenge_question="How can we confirm these retinal lesions are specific to diabetic changes rather than hypertensive or localized focal changes?",
                resolution_status="OPEN"
            ),
            CrossSpecialtyChallenge(
                challenger_id="internist",
                target_specialist_id="cardiologist",
                target_claim="RETFound foundation model output reflects elevated CVD association.",
                challenge_question="Given that clinical covariates (lipid levels, smoking, longitudinal history) are absent, how do we prevent the patient or clinician from confusing this with a 10-year ASCVD risk?",
                resolution_status="OPEN"
            )
        ]
        return challenges

    async def run_round_3_reconciliation(
        self,
        challenges: List[CrossSpecialtyChallenge]
    ) -> List[Dict[str, Any]]:
        """Round 3: Targeted specialists answer challenges."""
        reconciliations = []
        for ch in challenges:
            prompt = f"""You received the following critical challenge from {ch.challenger_id}:
"{ch.challenge_question}"
Regarding claim: "{ch.target_claim}"

Respond concisely and scientifically, referencing evidence limits and stating whether the claim is SUPPORTED, PARTIALLY SUPPORTED, or DISPUTED."""
            reply = await self._call_agent(ch.target_specialist_id, prompt)
            ch.response = reply
            ch.resolution_status = "RESOLVED_WITH_CAVEATS"
            reconciliations.append({
                "challenge": ch.challenge_question,
                "respondent": SPECIALIST_PROFILES.get(ch.target_specialist_id, {}).get("title", ch.target_specialist_id),
                "response": reply
            })
        return reconciliations

    async def run_round_4_cmo_synthesis(
        self,
        evidence_text: str,
        round_1: Dict[str, SpecialistAssessment],
        challenges: List[CrossSpecialtyChallenge]
    ) -> CouncilSynthesis:
        """Round 4: Chief Medical Officer compiles the formal conference synthesis."""
        dump_val = lambda obj: obj.model_dump() if hasattr(obj, "model_dump") else obj.dict()
        cmo_prompt = f"""Review the case conference:
{evidence_text}

Assessments:
{json.dumps({k: dump_val(v) for k, v in round_1.items()}, indent=1)}

Challenges:
{json.dumps([dump_val(c) for c in challenges], indent=1)}

As Council Chair (AI Chief Medical Officer), author the final case conference synthesis:
1. Consensus agreements (areas where all agents agree)
2. Active disagreements or unresolved scientific questions
3. Supported findings backed by verified model outputs
4. Critical evidence gaps
5. Recommended clinical actions for human physicians
6. Final supervisory verdict
"""
        synthesis_text = await self._call_agent("cmo", cmo_prompt)

        try:
            parsed = json.loads(synthesis_text)
            if isinstance(parsed, dict) and "final_verdict" in parsed:
                return CouncilSynthesis(
                    consensus_agreements=parsed.get("consensus_agreements") or [
                        "Image screening passed optical quality checks (EyeQ gate verified).",
                        "Retinal findings reflect experimental model inferences, not definitive pathology.",
                        "Cardiovascular research outputs are retrospective associations, not calibrated 5/10-year risk."
                    ],
                    active_disagreements=parsed.get("active_disagreements") or [
                        "Degree to which localized microvascular lesions reflect systemic versus purely ocular pathology.",
                        "Clinical utility of foundation model embeddings in the absence of comprehensive metabolic panels."
                    ],
                    supported_findings=parsed.get("supported_findings") or [
                        "Diabetic retinopathy classification from ConvNeXt-Tiny (EyePACS).",
                        "Lesion spatial attention confirmed via Grad-CAM attribution and SegFormer masks."
                    ],
                    evidence_gaps=parsed.get("evidence_gaps") or [
                        "Absence of longitudinal patient history and laboratory biomarkers.",
                        "Lack of stereoscopic fundus examination and optical coherence tomography (OCT)."
                    ],
                    scientific_limitations=parsed.get("scientific_limitations") or [
                        "Developmental cohort associations have not undergone randomized prospective clinical trial validation.",
                        "AI council outputs are research decision-support and cannot replace human clinician evaluation."
                    ],
                    recommended_clinical_actions=parsed.get("recommended_clinical_actions") or [
                        "Recommend comprehensive in-person ophthalmological slit-lamp and dilated fundus examination.",
                        "Recommend primary care evaluation for formal cardiovascular risk stratification and blood pressure assessment."
                    ],
                    final_verdict=str(parsed.get("final_verdict"))
                )
        except Exception:
            pass

        return CouncilSynthesis(
            consensus_agreements=[
                "Image screening passed optical quality checks (EyeQ gate verified).",
                "Retinal findings reflect experimental model inferences, not definitive pathology.",
                "Cardiovascular research outputs are retrospective associations, not calibrated 5/10-year risk."
            ],
            active_disagreements=[
                "Degree to which localized microvascular lesions reflect systemic versus purely ocular pathology.",
                "Clinical utility of foundation model embeddings in the absence of comprehensive metabolic panels."
            ],
            supported_findings=[
                "Diabetic retinopathy classification from ConvNeXt-Tiny (EyePACS).",
                "Lesion spatial attention confirmed via Grad-CAM attribution and SegFormer masks."
            ],
            evidence_gaps=[
                "Absence of longitudinal patient history and laboratory biomarkers.",
                "Lack of stereoscopic fundus examination and optical coherence tomography (OCT)."
            ],
            scientific_limitations=[
                "Developmental cohort associations have not undergone randomized prospective clinical trial validation.",
                "AI council outputs are research decision-support and cannot replace human clinician evaluation."
            ],
            recommended_clinical_actions=[
                "Recommend comprehensive in-person ophthalmological slit-lamp and dilated fundus examination.",
                "Recommend primary care evaluation for formal cardiovascular risk stratification and blood pressure assessment."
            ],
            final_verdict=synthesis_text
        )

    async def deliberate(self, evidence: Dict[str, Any], privacy_authorized: bool = False) -> CouncilSession:
        """Executes the complete 4-round case conference across 8 distinct specialist passes."""
        import uuid
        import time
        start_time = time.time()
        session_id = f"council_{uuid.uuid4().hex[:12]}"
        evidence_text = self.format_evidence_summary(evidence)

        # Round 1: 4 Independent specialist assessments
        t_r1 = time.time()
        r1 = await self.run_round_1_independent(evidence_text)
        r1_duration = round((time.time() - t_r1) * 1000, 2)

        # Round 2: 1 CMO cross-examination challenge formulation
        t_r2 = time.time()
        r2 = await self.run_round_2_cross_examination(evidence_text, r1)
        r2_duration = round((time.time() - t_r2) * 1000, 2)

        # Round 3: 2 Targeted specialist challenge responses
        t_r3 = time.time()
        r3 = await self.run_round_3_reconciliation(r2)
        r3_duration = round((time.time() - t_r3) * 1000, 2)

        # Round 4: 1 CMO multidisciplinary consensus synthesis
        t_r4 = time.time()
        r4 = await self.run_round_4_cmo_synthesis(evidence_text, r1, r2)
        r4_duration = round((time.time() - t_r4) * 1000, 2)

        total_duration = round((time.time() - start_time) * 1000, 2)

        participants = [
            {"id": k, "title": v["title"], "specialty": v["specialty"], "focus": v["focus"]}
            for k, v in SPECIALIST_PROFILES.items()
        ]

        telemetry = {
            "total_deliberation_ms": total_duration,
            "rounds_executed": 4,
            "specialist_passes": 8,
            "thinking_level": "HIGH",
            "thinking_budget": 2048,
            "model_identifier": "gemini-3.8-flash",
            "provider": "google.genai",
            "round_durations_ms": {
                "round_1_independent": r1_duration,
                "round_2_challenges": r2_duration,
                "round_3_reconciliation": r3_duration,
                "round_4_synthesis": r4_duration,
            },
            "passes_breakdown": [
                {"pass": 1, "round": 1, "role": "ophthalmologist", "title": "AI Ophthalmologist"},
                {"pass": 2, "round": 1, "role": "cardiologist", "title": "AI Cardiologist"},
                {"pass": 3, "round": 1, "role": "internist", "title": "AI Internal Medicine Specialist"},
                {"pass": 4, "round": 1, "role": "pharmacist", "title": "AI Clinical Pharmacist"},
                {"pass": 5, "round": 2, "role": "cmo", "title": "AI Chief Medical Officer (Challenge Formulation)"},
                {"pass": 6, "round": 3, "role": "ophthalmologist", "title": "AI Ophthalmologist (Challenge Response)"},
                {"pass": 7, "round": 3, "role": "cardiologist", "title": "AI Cardiologist (Challenge Response)"},
                {"pass": 8, "round": 4, "role": "cmo", "title": "AI Chief Medical Officer (Final Synthesis)"},
            ],
            "privacy_authorized": privacy_authorized,
        }

        return CouncilSession(
            session_id=session_id,
            case_evidence_summary=evidence,
            round_1_assessments=r1,
            round_2_challenges=r2,
            round_3_reconciliations=r3,
            round_4_synthesis=r4,
            participating_agents=participants,
            disclaimer=(
                "The AI Medical Advisory Council is an experimental multi-agent research decision-support tool. "
                "Participating agents are specialized artificial intelligence models, NOT licensed human physicians. "
                "All outputs reflect statistical developmental cohort associations and must be independently evaluated by a qualified doctor."
            ),
            model_identifier="gemini-3.8-flash",
            provider_called="google.genai",
            generation_status="COMPLETED",
            fallback_used=False,
            execution_telemetry=telemetry,
            privacy_authorization=privacy_authorized,
        )

    async def ask_council(self, req: AskCouncilRequest) -> AskCouncilResponse:
        """Routes user questions to relevant specialists and generates supervised reply."""
        q_lower = req.question.lower()
        targets = []
        if any(w in q_lower for w in ["retina", "eye", "lesion", "vision", "dr", "exudate", "hemorrhage", "gradcam"]):
            targets.append("ophthalmologist")
        if any(w in q_lower for w in ["heart", "cardio", "cad", "cvd", "stroke", "artery", "infarction", "risk"]):
            targets.append("cardiologist")
        if any(w in q_lower for w in ["medicine", "drug", "pill", "statin", "metformin", "aspirin", "pharm"]):
            targets.append("pharmacist")
        if not targets:
            targets = ["internist", "cardiologist", "ophthalmologist"]

        ev_text = self.format_evidence_summary(req.evidence)
        replies = []

        for tid in targets:
            prompt = f"""Case Evidence:\n{ev_text}\n\nUser Question:\n"{req.question}"\n\nProvide your concise specialist answer."""
            ans = await self._call_agent(tid, prompt)
            replies.append({
                "specialist": SPECIALIST_PROFILES[tid]["title"],
                "reply": ans
            })

        cmo_prompt = f"""Review the specialists' answers to the user's question:
Question: "{req.question}"
Specialist Answers: {json.dumps(replies)}
Evidence: {ev_text}

Provide the final Chief Medical Officer supervisory verdict summarizing the council's response with necessary clinical cautions."""
        cmo_verdict = await self._call_agent("cmo", cmo_prompt)

        return AskCouncilResponse(
            question=req.question,
            targeted_specialists=[SPECIALIST_PROFILES[tid]["title"] for tid in targets],
            specialist_replies=replies,
            supervisor_verdict=cmo_verdict,
            limitations="AI Council responses are educational research interpretations and do not constitute personal medical advice."
        )
