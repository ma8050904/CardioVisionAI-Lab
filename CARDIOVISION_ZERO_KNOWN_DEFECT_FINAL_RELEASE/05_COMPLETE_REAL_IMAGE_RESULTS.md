# Complete real-image results

The signed Tauri candidate ran the 13 original retinal examples through its native Core ML service and loopback report gateway under outbound network restrictions. C13 used the synthetic profile specified by the original audit. The reports retained the same canonical grade and AVR status as the original evidence. The raw campaign compared full-precision historical AVR with the published three-place canonical value. The summary reapplied the intended three-place precision, and all eight measured values and five abstentions matched.

| Case | Automated screening grade | Confidence | Canonical AVR | Report generation |
| --- | --- | ---: | --- | --- |
| C01 | Normal | 95.8% | 0.639 | Corrective retry |
| C02 | Severe | 32.6% | 0.556 | First pass |
| C03 | Proliferative | 93.7% | insufficient vessels | First pass |
| C04 | Normal | 93.0% | insufficient vessels | Corrective retry |
| C05 | Normal | 92.0% | 0.899 | First pass |
| C06 | Normal | 87.1% | 0.737 | First pass |
| C07 | Moderate | 76.3% | insufficient vessels | Deterministic fallback |
| C08 | Severe | 33.5% | 0.636 | First pass |
| C09 | Normal | 92.3% | 0.781 | First pass |
| C10 | Normal | 65.2% | 0.873 | Corrective retry |
| C11 | Moderate | 68.2% | insufficient vessels | First pass |
| C12 | Normal | 73.4% | insufficient zone b coverage | Corrective retry |
| C13 | Normal | 92.6% | 0.694 | First pass |

Twelve user-facing reports came from accepted local model proposals, eight on the first attempt and four after correction. C07 produced a labeled evidence-only fallback after the verifier rejected a proposed DR grade. C05 rendered the measured AVR and did not expose the prior disease-exclusion statement. All complete results kept prospective clinical risk null. Cross-session, persistence and Council checks are recorded in the accompanying acceptance evidence.

[Complete report bodies and canonical evidence](raw_evidence/installed-acceptance.json) · [Normalized summary](raw_evidence/campaign-summary.json) · [Council results](04_MEDICAL_COUNCIL_FINAL_VERIFICATION.md)
