# Medical claim grounding verification

MedGemma report mode proposes claim selections. The sidecar verifies the IDs, evidence references, and predicates for the current case before deterministic rendering. It checks the DR grade, confidence, AVR state and value, required retinal and cardiovascular claims, and minimum limitation and follow-up coverage. Rendered report facts are anchored in canonical evidence. Production report mode requires the exact V3 fields on both attempts, so the historical prose verifier is available for audit replay only. A structurally invalid model proposal receives one corrective retry. Any deterministic summary is labeled and tracked separately.

The original C05 error was “Automated screening observations indicate the absence of acute ocular pathology requiring dilated ophthalmic confirmation.” There is no authority to render that conclusion from a Normal screening category. The exact sentence and adversarial paraphrases were rejected in the semantic tests. The structural contract only authorizes declared claim IDs and case-specific predicates, so unrestricted conclusions have no rendering path in V3. Separate negative tests exercise legacy prose checks and false structured preconditions.

The task 1237 transcript shows the retinal claim maximum changing from 8 to 10, the limitation maximum from 6 to the 10-item ontology, and the follow-up maximum from 4 to the 5-item ontology. The cardiovascular maximum stayed at 6. The edit preserved minimum counts, enumerated IDs, uniqueness, claim prerequisites, and required DR, AVR and cardiovascular coverage. Current-verifier tests continued to reject numerical, grading, disease-exclusion and branch-attribution changes.

The Council uses role-specific claim banks, eligibility predicates, and templates for accepted assertions. Deliberation and follow-up load the authorized persisted report rather than using case evidence supplied by the renderer. Request and response session identifiers remain tied to that report. Wrong case credentials cannot generate a Council response.

[Recorded schema-cap edit](raw_evidence/v3-cap-change-transcript-excerpt.json) · [Regression results](06_FINAL_REGRESSION_TEST_RESULTS.md)

[Strict replay of the original accepted proposals](raw_evidence/strict-contract-replay.json)
