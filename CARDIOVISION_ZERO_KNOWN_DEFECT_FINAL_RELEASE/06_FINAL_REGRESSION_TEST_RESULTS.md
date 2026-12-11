# Final regression test results

| Suite | Result | Scope |
| --- | --- | --- |
| Gateway Node | 7 passed | Report streaming and encrypted storage, Council evidence and authorization, real macOS WAV synthesis, RetinaScope V2 receipt and connection lifecycle |
| Gateway TypeScript | Passed | API server build and type checking |
| Sidecar Python | 36 passed | V3 structural selection and rendering, exact C05 phrase and paraphrases, semantic and numerical probes, prompt budget, mock worker lifecycle, quantized weight conversion |
| Native Rust release | 13 passed | Core ML evidence math, AVR gates, lesion coverage, and association parity |
| Frontend Node | 13 passed | Audio concurrency and teardown, successive playback, email removal contract |
| Frontend TypeScript and Vite | Passed | Type checking and packaged frontend build |
| Legacy Python service, non-checkpoint lane | 26 passed, 14 deselected | The surviving Python compatibility and fixture checks |

The legacy PyTorch tests were separated with the explicit `legacy_pytorch_checkpoint` marker. The change retains their source and assertions. This lane refers to archived training checkpoints and does not exercise active Tauri/Rust production inference. A local search of project checkpoint paths, experiments, and available backups did not find the obsolete required `.pt` assets. The active Rust release tests ran against the production architecture.

The Node mocks now use claim IDs and English responses. They still verify seven genuine-provider fixture calls spanning four rounds and five roles and require zero deterministic fallback for the valid fixture. The negative flow tests an exact rejected phrase, a 100-fold percentage error, wrong report credentials, injected client evidence, and preserved canonical AVR for authorized follow-up. The underlying medical preconditions, numerical checks and real model runs supply the release evidence.

Full regression outputs are retained with the release evidence.
