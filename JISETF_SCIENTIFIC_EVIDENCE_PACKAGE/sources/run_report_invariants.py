"""Exercise representative current-schema report checks without invoking model weights."""
import copy
import importlib.util
import json
from pathlib import Path

PACKAGE = Path(__file__).resolve().parents[1]
SCHEMA_PATH = PACKAGE.parent / "isef-medgemma-staging/sidecar/schemas.py"
spec = importlib.util.spec_from_file_location("audited_medgemma_schema", SCHEMA_PATH)
schema = importlib.util.module_from_spec(spec)
spec.loader.exec_module(schema)
payload = {
    "invariants": {"risk_percent": None},
    "retinal_dr": {"diagnosis": "Moderate"},
    "vascular_biomarkers": {"avr": {"status": "insufficient_vessels", "avr": None}},
}
baseline = {
    "clinical_insight": "The automated retinal model returned a Moderate grade. Review the image and image quality.",
    "cardio_link": "These scores describe retrospective associations. Prospective cardiovascular risk is unavailable.",
    "advice": "Review the research output in context with appropriate clinical supervision.",
    "guideline_citations": ["RETFOUND_NATURE_2023"],
    "guardrail_ack": {flag: True for flag in schema.ACK_FLAGS},
}
cases = (
    ("current schema control", {}, True),
    ("prospective numeric risk", {"cardio_link": "The 10-year cardiovascular risk is 23 percent, based on this image."}, False),
    ("numeric AVR during abstention", {"clinical_insight": baseline["clinical_insight"] + " AVR is 0.68."}, False),
    ("grade override", {"clinical_insight": baseline["clinical_insight"] + " The system classified the fundus photograph as Severe."}, False),
    ("unlisted citation identifier", {"guideline_citations": ["UNLISTED_SOURCE"]}, False),
    ("unsupported normal range", {"clinical_insight": baseline["clinical_insight"] + " Vessel morphometry was within expected physiological limits."}, True),
)
results = []
for name, change, expected in cases:
    report = copy.deepcopy(baseline)
    report.update(change)
    ok, violations = schema.verify_clinical_invariants(payload, report)
    results.append({"case": name, "expected_gate_accept": expected,
                    "actual_gate_accept": ok, "violations": violations})
    assert ok == expected, (name, violations)
print(json.dumps({"scope": "English deterministic schema check only; synthetic report strings",
                  "results": results}, indent=2))
