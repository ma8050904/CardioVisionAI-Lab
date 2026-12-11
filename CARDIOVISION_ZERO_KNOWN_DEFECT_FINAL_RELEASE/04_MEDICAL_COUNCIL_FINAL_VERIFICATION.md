# Medical Council final verification

The signed Tauri gateway completed all 13 case conferences using the local MLX base model and the case-bound Council claim contract. Each conference executed four rounds and seven generative stages representing five simulated roles. The signed-app graphical session also displayed the verdict, clinical overview, specialist reviews, debate, and an English follow-up grounded in the same case.

| Case | First-pass stages | Accepted after retry | Deterministic fallback | Wall time |
| --- | ---: | ---: | ---: | ---: |
| C01 | 7 | 0 | 0 | 27.10 s |
| C02 | 5 | 1 | 1 | 37.84 s |
| C03 | 6 | 0 | 1 | 33.03 s |
| C04 | 6 | 0 | 1 | 35.80 s |
| C05 | 7 | 0 | 0 | 23.76 s |
| C06 | 7 | 0 | 0 | 21.90 s |
| C07 | 6 | 0 | 1 | 32.64 s |
| C08 | 6 | 0 | 1 | 28.74 s |
| C09 | 7 | 0 | 0 | 24.10 s |
| C10 | 7 | 0 | 0 | 23.28 s |
| C11 | 5 | 0 | 2 | 36.79 s |
| C12 | 6 | 0 | 1 | 33.48 s |
| C13 | 5 | 0 | 2 | 35.19 s |

Of 91 stages, 80 accepted the initial response and one accepted a corrective retry. Ten reached a labeled evidence-only fallback. Eleven corrective calls ran. No rejected draft was shown as an accepted clinical assertion. The raw audit includes stage-specific rejection reasons, accepted output, and fallback status. Cross-case credentials were rejected for both Council routes.

English was checked on rendered clinician-facing text. The internal evidence envelope retains historical alternate-language metadata for lesion labels.

[Full Council session evidence](raw_evidence/installed-acceptance.json) · [Per-case summary](raw_evidence/campaign-summary.json)
