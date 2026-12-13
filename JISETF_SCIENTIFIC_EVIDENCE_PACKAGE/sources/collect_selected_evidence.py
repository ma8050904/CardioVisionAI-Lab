"""Copy selected checkable artifacts and map claim identifiers to original sources."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess

PKG = Path(__file__).resolve().parents[1]
ROOT = PKG.parent
EVID = PKG / "supporting_evidence"

REFERENCES = {
    "E01": ["PROJECT_REPORT.md", "ARCHITECTURE_MAP.md", "MODEL_REGISTRY.json",
            "artifacts/ml-service-rs/models/exported_manifest.json"],
    "E02": ["SCIENTIFIC_VALIDATION_REPORT.md"],
    "E03": ["artifacts/ml-service/checkpoints/fgadr/validation_threshold_audit.json",
            "scripts/validate_eyepacs_calibration.py"],
    "E04": ["experiments/cardio_fusion/raw_refs/" + name for name in (
        "retfound_20261009_report.json", "retfound_20261031_report.json",
        "retfound_v3_20261009_oof.csv", "retfound_v3_20261031_oof.csv", "fusion_v1_oof.csv")],
    "E05": ["experiments/cardio_fusion/" + name for name in (
        "PHASE2_FUSION_REPORT.md", "dev_cv_results.json", "locked_test_results.json",
        "parity_fixture.json", "train_and_ablate.py", "evaluate_locked_test.py", "extract_dev_features.py")]
        + ["artifacts/ml-service-rs/models/fusion_calibrator.json"],
    "E06": ["artifacts/ml-service-rs/benchmarks/" + name for name in (
        "gate1.json", "gate3.json", "gate4.json", "http-latency.json")]
        + ["PERFORMANCE_REPORT.md", "artifacts/ml-service/golden_baseline.json"],
    "E07": ["TEST_RESULTS.md", "artifacts/ml-service-rs/PROGRESS.md"],
    "E08": ["artifacts/ml-service-rs/src/" + name for name in ("engine.rs", "heads.rs", "server.rs", "manifest.rs")]
        + ["artifacts/ml-service-rs/objc/coreml_bridge.m"],
    "E09": ["output/paper_v2/raw_materials/experimental_log.md",
            "output/paper_v2/figures/fig3_av_avr_validation.pdf"],
    "E10": ["artifacts/ml-service-rs/src/engine.rs", "artifacts/ml-service-rs/src/cv/usability.rs"]
        + ["artifacts/cardio-vision/src/components/cardio/" + name for name in (
            "retinal-visualization-suite.tsx", "cardio-assessment-card.tsx")],
    "E11": ["artifacts/ml-service-rs/src/cv/avr.rs", "artifacts/ml-service-rs/src/cv/vascular.rs",
            "artifacts/ml-service-rs/src/remediation_tests.rs"],
    "E12": ["artifacts/api-server/src/routes/cardio.ts", "artifacts/ml-service-rs/src/server.rs",
            "isef-medgemma-staging/HANDOFF.md"] + ["isef-medgemma-staging/sidecar/" + name for name in (
        "medgemma_sidecar.py", "schemas.py", "prompts.py")],
    "E13": ["artifacts/api-server/src/routes/cardio.ts", "artifacts/api-server/src/app.ts",
            "artifacts/cardio-vision/electron.cjs", "artifacts/cardio-vision/src/pages/report.tsx"]
        + ["artifacts/cardio-vision/src-tauri/src/" + name for name in (
            "lib.rs", "env.rs", "process_manager.rs", "proxy.rs")],
    "E14": ["docs/hardware/RETINASCOPE_HARDWARE_SPECIFICATION.md",
            "artifacts/api-server/src/routes/retinascope-v2.ts"],
    "E15": ["isef-medgemma-staging/training/lora_config.yaml",
            "isef-medgemma-staging/adapters/medgemma2-oculomics-lora/adapter_config.json",
            "isef-medgemma-staging/.mlx-runtime/smoke-en.json",
            "isef-medgemma-staging/.mlx-runtime/smoke-en-6gib.json"],
    "E19": ["FINAL_OVERNIGHT_REPORT.md", "PRETRAINING_EXECUTION_AUDIT.md", "FINAL_SMOKE_TEST_REPORT.md",
            "FINAL_DELIVERY_ACCEPTANCE_REPORT.md", "docs/FINAL_AUDIT_EVIDENCE_MANIFEST.json"],
    "E22": ["DATA_SPLIT_EXECUTION_TRACE.md", "experiments/cardio_fusion/raw_refs/frozen_patient_splits.csv"],
    "E23": ["output/paper_v2/" + name for name in (
        "CardioVisionAI_Research_Paper.pdf", "CardioVision_AI_ISEF2027.pdf",
        "CardioVisionAI_Research_Paper.tex", "CardioVision_AI_ISEF2027.tex", "evidence_bundle.json")],
}
COPIES = {
    "validation_threshold_audit.json": "artifacts/ml-service/checkpoints/fgadr/validation_threshold_audit.json",
    "retfound_20261009_report.json": "experiments/cardio_fusion/raw_refs/retfound_20261009_report.json",
    "retfound_20261031_report.json": "experiments/cardio_fusion/raw_refs/retfound_20261031_report.json",
    "dev_cv_results.json": "experiments/cardio_fusion/dev_cv_results.json",
    "locked_test_aggregate.json": "experiments/cardio_fusion/locked_test_results.json",
    "gate1.json": "artifacts/ml-service-rs/benchmarks/gate1.json",
    "gate3.json": "artifacts/ml-service-rs/benchmarks/gate3.json",
    "gate4.json": "artifacts/ml-service-rs/benchmarks/gate4.json",
    "http-latency.json": "artifacts/ml-service-rs/benchmarks/http-latency.json",
    "av_avr_validation_plot.pdf": "output/paper_v2/figures/fig3_av_avr_validation.pdf",
    "smoke_en_3300mib.json": "isef-medgemma-staging/.mlx-runtime/smoke-en.json",
    "smoke_en_6144mib.json": "isef-medgemma-staging/.mlx-runtime/smoke-en-6gib.json",
}


def digest(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def record(path):
    return {"path": str(path.relative_to(ROOT)), "bytes": path.stat().st_size, "sha256": digest(path)}


def main():
    copies = []
    for name, rel in COPIES.items():
        src = ROOT / rel
        dst = EVID / "historical" / name
        note = "Byte-identical archival copy"
        if name == "locked_test_aggregate.json":
            data = json.loads(src.read_text())
            data.pop("excluded_duplicate_test_ids")
            dst.write_text(json.dumps(data, indent=2) + "\n")
            note = "Aggregate copy omits excluded record identifiers"
        else:
            shutil.copyfile(src, dst)
        copies.append({"evidence_file": record(dst), "origin": record(src), "scope": note})
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    (EVID / "source_manifest.json").write_text(json.dumps({
        "repository_head": head, "original_sources": {
            evidence_id: [record(ROOT / p) for p in paths] for evidence_id, paths in REFERENCES.items()
        },
        "historical_copies": copies,
        "package_scope": "New audit files are in current/. External links are in PDF 07 and demo_inputs/PROVENANCE.md."
    }, indent=2) + "\n")


if __name__ == "__main__":
    main()
