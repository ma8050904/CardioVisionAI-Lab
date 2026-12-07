# CardioVisionAI project guidance

For questions about CardioVisionAI as it exists today, start with [PROJECT_REPORT.md](PROJECT_REPORT.md). Use the [architecture map](ARCHITECTURE_MAP.md), [model registry](MODEL_REGISTRY.json), and [performance report](PERFORMANCE_REPORT.md) for detail relevant to the question.

Verify current features against the packaged app, active entrypoints, and routed services. The desktop entrypoint is `artifacts/cardio-vision/electron.cjs`, the native inference service is `artifacts/ml-service-rs`, and the gateway is `artifacts/api-server`. A component or endpoint's presence in the tree alone does not establish that the current interface exposes it.

Use only current measurements matching the reported backend and test conditions. Research results, dated audits, snapshots, and compatibility or rollback code describe a different scope. Consult those sources when the request explicitly calls for that scope. Keep research association scores separate from clinical risk predictions.
