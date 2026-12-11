# MedGemma final comparative evaluation

Task 1244 completed all 39 configured comparisons and all 12 stability runs on December 11, 2026. It replayed frozen evidence from the same 13 retinal cases through a single MLX sidecar implementation. The report prompt, JSON grammar, claim verifier, one-correction allowance, and cases were shared. Only the adapter path changed. Each configuration started a new warm worker.

| Configuration | Accepted first pass | Accepted after correction | Rejected after correction | Mean wall time | Median wall time | Peak MLX memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Balanced V3 LoRA | 8/13 | 5 | 0 | 10.45 s | 8.26 s | 4,622.2 MiB |
| Existing LoRA | 4/13 | 3 | 6 | 11.97 s | 13.27 s | 4,622.1 MiB |
| Base MedGemma | 1/13 | 5 | 7 | 17.09 s | 16.98 s | 4,637.5 MiB |

All configurations used the native JSON grammar and prompt compaction level zero. Maximum observed prompt length was 1,016 tokens. The replay measured each request after worker readiness, and the mean includes the time spent on corrective retries. Rejections in the two comparison lanes are retained in the raw data.

Balanced V3 was selected for reports. It had the most accepted first passes and the highest overall acceptance, used fewer corrections, had the lowest mean and median latency, and had comparable peak tracked memory. Failures in the other configurations included wrong AVR states and missing required evidence or limitations. Council generation uses the same local base model with a separate role-specific JSON contract.

The retained training record covers 280 synthetic training examples, 40 synthetic validation examples, and 180 iterations. No further training was run during takeover. The 13 image-derived evaluation cases are disjoint from the synthetic training records and were used during development.

The four stability cases (C01, C03, C08 and C12) each passed on all three runs. Within each case, DR grade, confidence, AVR, canonical hash, selected retinal and cardiovascular claim lists, and all three rendered report text fields matched across runs. C01 and C12 used corrective retries on every run. This is observed factual and rendered stability on the tested inputs.

[Raw comparison](raw_evidence/def003_three_way_eval_13_images.json) · [Raw stability runs](raw_evidence/def011_repeated_run_factual_stability.json)
