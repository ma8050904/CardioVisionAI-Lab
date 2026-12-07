# CardioVisionAI operator guide

## Desktop workflow

1. Open Cardio Vision AI from Applications on an Apple Silicon Mac running macOS 15 or later.
2. Upload a supported fundus image or use the paired RetinaScope flow.
3. Add age and sex if you want the optional cardiovascular association research scores.
4. Start the analysis and review the retinal grade, quality assessment, available overlays, and structured evidence summary.
5. Use the Medical Council or voice features when the corresponding provider is configured.

Analysis supports research review. The association output is exploratory and uncalibrated.

## Source workspace

Run `./start-cardiovision.sh` from the project root to start the native service, local API, and frontend. The usual source endpoints are `http://127.0.0.1:8001/health`, `http://127.0.0.1:3000/api/health/ping`, and `http://127.0.0.1:5173`.

The installed desktop app starts and supervises its own local processes. It uses the macOS application data directory for reports, capture state, settings, and logs. For current behavior and checked measurements, use the [project report](PROJECT_REPORT.md) and [performance report](PERFORMANCE_REPORT.md).
