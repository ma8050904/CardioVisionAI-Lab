# CardioVisionAI current architecture

## Desktop and local services

| Component | Responsibility | Entry point |
| --- | --- | --- |
| Electron and React | Local desktop window, upload and results views, overlays, council interaction, feedback, and report presentation | `artifacts/cardio-vision/electron.cjs` and `artifacts/cardio-vision/src/App.tsx` |
| TypeScript gateway | Analysis stream, report persistence and authorization, RetinaScope sessions and events, and language and audio features | `artifacts/api-server/src/index.ts` |
| Rust and Core ML | Image acceptance and preparation, retinal and association inference, overlays, and model provenance | `artifacts/ml-service-rs/src/main.rs` |

The desktop app starts its local processes and validates readiness against the expected process and runtime identifiers. The source launcher uses port 8001 for native ML, 3000 for the API gateway, and 5173 for Vite.

## Request path

1. Electron serves the React interface and forwards API requests to the local gateway.
2. The gateway validates input and delegates local analysis to the Rust service. RetinaScope can send an original capture for preparation before analysis.
3. The Rust service applies image checks and preprocessing, runs model inference, and returns scores, visualizations, and provenance.
4. The gateway streams local results and report updates to the renderer. It persists encrypted reports for token-authorized retrieval.
5. The gateway also handles the Medical Council, translation and speech, and other provider-backed calls. Provider-backed features require a configured service. Local imaging and local report synthesis are available independently.

The native service exposes `POST /inference`, `POST /prepare-retinascope`, and `GET /health`. It verifies the [exported model manifest](artifacts/ml-service-rs/models/exported_manifest.json), warms the models before readiness, and bounds concurrent work.
