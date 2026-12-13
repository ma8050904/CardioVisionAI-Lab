"""Verify the released PDF set against selected authoritative values and evidence digests."""
import ast
import hashlib
import json
from pathlib import Path
import re
import statistics
import subprocess

from pypdf import PdfReader

PKG = Path(__file__).resolve().parents[1]
ROOT = PKG.parent
EVID = PKG / "supporting_evidence"
CURRENT = EVID / "current"


def digest(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def assert_record(record):
    path = ROOT / record["path"]
    assert path.stat().st_size == record["bytes"], path
    assert digest(path) == record["sha256"], path


def choose(source):
    return json.loads((CURRENT / source).read_text())


expected_pages = (3, 8, 3, 3, 3, 3, 5)
pdf_info = {}
full_text = {}
for idx, expected in enumerate(expected_pages, 1):
    path, = PKG.glob(f"{idx:02d}_*.pdf")
    pdf = PdfReader(path, strict=True)
    assert len(pdf.pages) == expected, path
    pages = [page.extract_text() for page in pdf.pages]
    fonts = {str(f.get_object().get("/BaseFont")) for page in pdf.pages
             for f in page["/Resources"]["/Font"].values()}
    assert all(len(page) > 740 and "CARDIOVISION AI" in page for page in pages), path
    assert all("\ufffd" not in page and not re.search(r"\[MISSING_IN_REPO|turn\d+search", page) for page in pages), path
    assert any("Avenir" in font for font in fonts)
    link_count = sum(len(page.get("/Annots", [])) for page in pdf.pages)
    pdf_info[path.name] = {"pages": len(pages), "linked_annotations": link_count,
                           "extractable_text": True, "sha256": digest(path)}
    full_text[idx] = " ".join(" ".join(page.split()) for page in pages)
assert pdf_info[next(name for name in pdf_info if name.startswith("07"))]["linked_annotations"] > 20

runtime = choose("installed_runtime_adapter.json")
runs = [r for r in runtime["results"] if r["complete"]["http"] == 200]
assert len(runs) == 9
assert runtime["readiness"]["runtime_ids_match"]
for row in runs:
    result = row["complete"]
    assert result["complete_ms"] > 1300 and row["native"]["inference_ms"] < 1300
    assert not result["report"]["llm_error"] and result["report"]["is_local_synthesis"] is False
    assert result["risk_field_present_and_null"]
    assert result["persistence"] == {
        "token_http": 200, "missing_token_http": 401, "wrong_token_http": 403,
        "encrypted_payload_format": True, "matches_stream": True, "persisted_risk_is_null": True,
    }
    assert result["avr"]["avr"] is None and result["fusion_mode"] == "no_demographics"
assert runtime["results"][-1]["native"]["http"] == runtime["results"][-1]["complete"]["http"] == 422
for metric in ("local_ms", "complete_ms"):
    med = statistics.median(row["complete"][metric] for row in runs) / 1000
    assert f"{med:.3f}" in full_text[2] and f"{med:.3f}" in full_text[7]
native_median = statistics.median(row["native"]["inference_ms"] for row in runs) / 1000
assert f"{native_median:.3f}" in full_text[2]
supplement = choose("supplemental_runtime.json")
trial, = supplement["results"]
assert trial["complete"]["avr"]["status"] == "measured"
assert f"{trial['complete']['avr']['avr']:.5f}" in full_text[2]
assert f"{trial['complete']['complete_ms']/1000:.3f}" in full_text[2]
burst = supplement["native_concurrency"]
assert burst["same_pid"] and burst["clients"] == 4 and len(burst["requests"]) == 8
assert all(r["http"] == 200 for r in burst["requests"])

report = full_text[2]
fgadr = json.loads((EVID / "historical/validation_threshold_audit.json").read_text())
assert all(f"{fgadr[k]:.4f}" in report
           for k in ("mean_dice_threshold_0_5", "mean_dice_class_specific_validation_thresholds"))
for lesion in fgadr["classes"].values():
    for metric in ("dice", "iou", "precision", "recall"):
        assert f"{lesion['best'][metric]:.4f}" in report
oof = choose("historical_oof_recalculation.json")
for target in oof["targets"].values():
    for scores in target.values():
        assert f"{scores['auroc']:.4f}" in report and f"{scores['auprc']:.4f}" in report
        matrix = scores["matrix_actual_rows_predicted_columns"]
        assert sum(sum(row) for row in matrix) == 184
        assert " / ".join(" ".join(map(str, row)) for row in matrix) in report

locked = json.loads((EVID / "historical/locked_test_aggregate.json").read_text())
for group in ("full_46", "duplicate_excluded_41"):
    for target in locked[group]["targets"].values():
        frozen = target["calibrated_stacker_full"]
        for metric in ("auroc", "ece"):
            assert f"{frozen[metric]:.4f}" in report

inventory = choose("package_integrity.json")
assert inventory["codesign_exit"] == 0
assert inventory["installed"]["manifest_sha256"] == runtime["manifest_sha256"]
for view in ("installed", "workspace"):
    assert inventory[view]["files_count"] == 26
    assert inventory[view]["total_bytes"] == 1639972228
    assert all(row["matches"] for row in inventory[view]["files"])
for origin, expected in inventory["papers_unchanged_baseline"].items():
    assert digest(ROOT / origin) == expected
source_manifest = json.loads((EVID / "source_manifest.json").read_text())
for entries in source_manifest["original_sources"].values():
    for entry in entries:
        assert_record(entry)
for entry in source_manifest["historical_copies"]:
    assert_record(entry["evidence_file"])
    assert_record(entry["origin"])
assert not subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=no"], cwd=ROOT).strip()
for src in (PKG / "sources").glob("*.py"):
    ast.parse(src.read_text(), filename=src.name)
print(json.dumps({
    "pdfs": pdf_info, "total_pdfs": len(pdf_info), "total_pages": sum(expected_pages),
    "spot_checks": ["PDF decoding, page counts, text and font checks",
                    "Report stages, clinical scope flags, token behavior and AVR fixtures",
                    "FGADR cutoffs and aggregate results, historical ROC and confusion counts, locked fusion",
                    "Package digest links and model manifest ties",
                    "Original paper checksums and unchanged tracked repository"],
    "new_audit_numeric_assertions_passed": True
}, indent=2))
