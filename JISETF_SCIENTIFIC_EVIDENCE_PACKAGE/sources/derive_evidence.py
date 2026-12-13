"""Create aggregate OOF evidence and verify both Core ML manifests without copying model weights."""
import csv
import hashlib
import itertools
import json
from pathlib import Path
import subprocess

PACKAGE = Path(__file__).resolve().parents[1]
REPO = PACKAGE.parent
OUT = PACKAGE / "supporting_evidence/current"
TARGETS = ("CVD", "CAD", "Stroke")
RAW = REPO / "experiments/cardio_fusion/raw_refs"
PALETTE = ("#126a78", "#9a451d", "#5951a0")


def digest(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def load_csv(path):
    with path.open(newline="") as handle:
        return list(csv.DictReader(handle))


def evaluate(rows, target, score_column, threshold=0.5):
    true_key = f"{target}_actual"
    rank = sorted(((float(row[score_column]), int(row[true_key])) for row in rows), reverse=True)
    assert all(0.0 <= score <= 1.0 and label in (0, 1) for score, label in rank)
    p = sum(label for _, label in rank)
    n = len(rank) - p
    tp = fp = 0
    points = [[0.0, 0.0]]
    ap = 0.0
    for _, group in itertools.groupby(rank, key=lambda pair: pair[0]):
        group = list(group)
        labels = sum(item[1] for item in group)
        tp += labels
        fp += len(group) - labels
        points.append([fp / n, tp / p])
        ap += (labels / p) * (tp / (tp + fp))
    auc = sum((x1 - x0) * (y0 + y1) / 2 for (x0, y0), (x1, y1) in zip(points, points[1:]))
    tp_cut = sum(label for score, label in rank if score >= threshold)
    fp_cut = sum(1 - label for score, label in rank if score >= threshold)
    return {"n": len(rank), "positives": p, "auroc": auc, "auprc": ap,
            "threshold": threshold, "matrix_actual_rows_predicted_columns":
                [[n - fp_cut, fp_cut], [p - tp_cut, tp_cut]], "roc_fpr_tpr": points}


def plot(data):
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 248">',
           '<g fill="#182d41" font-family="Arial, sans-serif" font-size="13">']
    series = ("RETFound", "Clinical MLP", "Neural fusion")
    for index, target in enumerate(TARGETS):
        x, y, w, h = 57 + 224 * index, 35, 181, 143
        out.append(f'<text x="{x}" y="19" font-size="17" font-weight="bold">{target}</text>')
        out.append(f'<path d="M{x},{y+h}V{y}M{x},{y+h}H{x+w}" fill="none" stroke="#435769"/>')
        out.append(f'<path d="M{x},{y+h}L{x+w},{y}" stroke="#78909a" stroke-dasharray="4 4"/>')
        for value in (0, .5, 1):
            label = f"{value:g}"
            out.append(f'<text x="{x+value*w}" y="{y+h+17}" text-anchor="middle">{label}</text>')
            if index == 0:
                out.append(f'<text x="{x-8}" y="{y+(1-value)*h+4}" text-anchor="end">{label}</text>')
        for key, color in zip(series, PALETTE):
            points = " ".join(f"{x+fpr*w:.2f},{y+(1-tpr)*h:.2f}"
                              for fpr, tpr in data[target][key]["roc_fpr_tpr"])
            out.append(f'<polyline points="{points}" fill="none" stroke="{color}" stroke-width="2.2"/>')
    out.extend(['<text x="371" y="216" text-anchor="middle">False-positive rate</text>',
                '<text x="15" y="110" text-anchor="middle" transform="rotate(-90 15 110)">True-positive rate</text>'])
    for i, (series_name, color) in enumerate(zip(series, PALETTE)):
        start = 123 + 172 * i
        out.append(f'<path d="M{start},237h24" stroke="{color}" stroke-width="3"/>')
        out.append(f'<text x="{start+31}" y="242">{series_name}</text>')
    out.append("</g></svg>")
    (OUT / "historical_oof_roc.svg").write_text("\n".join(out) + "\n")


def model_inventory(root):
    manifest_path = root / "exported_manifest.json"
    manifest = json.loads(manifest_path.read_text())
    files = []
    for relative, reference in sorted(manifest["files"].items()):
        path = root / relative
        actual_bytes = path.stat().st_size
        actual_sha = digest(path)
        files.append({"relative_path": relative, "bytes": actual_bytes, "sha256": actual_sha,
                      "expected_bytes": reference["size_bytes"], "expected_sha256": reference["sha256"],
                      "matches": actual_bytes == reference["size_bytes"] and actual_sha == reference["sha256"]})
    return {"manifest_sha256": digest(manifest_path), "files_count": len(files),
            "total_bytes": sum(row["bytes"] for row in files), "files": files}


def main():
    ret = load_csv(RAW / "retfound_v3_20261031_oof.csv")
    fusion = load_csv(RAW / "fusion_v1_oof.csv")
    assert len(ret) == len(fusion) == 184
    assert len({row["record_id"] for row in ret}) == 184
    assert {tuple(row[k] for k in ("record_id", "fold", *(f"{t}_actual" for t in TARGETS))) for row in ret} == {
        tuple(row[k] for k in ("record_id", "fold", *(f"{t}_actual" for t in TARGETS))) for row in fusion}
    results = {target: {
        "RETFound": evaluate(ret, target, f"{target}_score"),
        "Clinical MLP": evaluate(fusion, target, f"clinical_{target}_score"),
        "Neural fusion": evaluate(fusion, target, f"fusion_{target}_score"),
    } for target in TARGETS}
    refs = json.loads((RAW / "retfound_20261031_report.json").read_text())["pooled_oof"]
    for target in TARGETS:
        for metric in ("auroc", "auprc"):
            assert abs(results[target]["RETFound"][metric] - refs[target][metric]) < 1e-7
    (OUT / "historical_oof_recalculation.json").write_text(json.dumps({
        "scope": "Historical RET-Amrita dev OOF, verified from archived scores only",
        "input_hashes": {name: digest(RAW / name) for name in
                         ("retfound_v3_20261031_oof.csv", "fusion_v1_oof.csv", "frozen_patient_splits.csv")},
        "targets": results,
    }, indent=2) + "\n")
    plot(results)
    app = Path("/Applications/Cardio Vision AI.app")
    checked = subprocess.run(["codesign", "--verify", "--deep", "--strict", app], capture_output=True, text=True)
    installed = app / "Contents/Resources/artifacts/ml-service-rs/models"
    workspace = REPO / "artifacts/ml-service-rs/models"
    inventory = {
        "codesign_exit": checked.returncode,
        "codesign_message": checked.stderr,
        "installed": model_inventory(installed), "workspace": model_inventory(workspace),
        "app_components": {str(path.relative_to(app)): digest(path) for path in (
            app / "Contents/MacOS/cardio-vision-tauri", app / "Contents/MacOS/cardiovision-server",
            app / "Contents/MacOS/cardio-node", app / "Contents/Resources/artifacts/api-server/dist/index.mjs")},
        "papers_unchanged_baseline": {str(path.relative_to(REPO)): digest(path) for path in (
            REPO / "output/paper_v2/CardioVisionAI_Research_Paper.pdf",
            REPO / "output/paper_v2/CardioVision_AI_ISEF2027.pdf")},
    }
    for scope in ("installed", "workspace"):
        assert all(row["matches"] for row in inventory[scope]["files"])
    (OUT / "package_integrity.json").write_text(json.dumps(inventory, indent=2) + "\n")


if __name__ == "__main__":
    main()
