# CardioVision AI scientific evidence package

Start with document 07 for the audit disposition, evidence register and unresolved items. Document 02 gives the measured runtime results and the experimental evidence by cohort. The seven PDFs are individual documents with editable Typst sources.

The package was prepared as a technical evidence audit with OpenAI Codex on 10 December 2026. Document 01 reconstructs the methods from available records. The official ISEF research plan must be independently authored by the student. Project history and existing publications remain at their original repository locations.

## Layout

- `sources/` contains the seven editable documents, shared styles, compact evidence tools, and the isolated demo launcher.
- `supporting_evidence/current/` holds new measurements, test outputs, curated UI observations, and aggregates recomputed from archived score rows.
- `supporting_evidence/historical/` holds selected archived artifacts. The aggregate locked-test copy omits record IDs.
- `supporting_evidence/demo_inputs/` holds two existing public-domain NEI files and source receipts. Obtain the optional HRF image directly from the publisher.
- `supporting_evidence/source_manifest.json` maps evidence identifiers and file digests to the source checkout. `SHA256SUMS.txt` covers the delivered package files.

Audit receipts omit local account path prefixes, access tokens, report IDs from the UI excerpt, and actual images from inference response frames. Raw model weights, raw RET-Amrita predictions and cohort labels remain outside the package.

## Rebuild

From the repository root, with Typst available:

```sh
cd JISETF_SCIENTIFIC_EVIDENCE_PACKAGE
for source in sources/0[1-7]_*.typ; do
  name="${source##*/}"
  typst compile --root . "$source" "${name%.typ}.pdf"
done
```

The shared style uses Avenir Next on macOS. You can substitute an installed font in `sources/style.typ` and inspect pagination after rebuilding.

## Reproduce the new checks

Run the following from the repository root with Python 3.11 or later and the existing installed version of Cardio Vision AI. Read the evidence receipts for exact conditions. Benchmark reruns overwrite the corresponding new-audit files, so retain a copy of the delivered receipts for comparison.

```sh
python3 -B JISETF_SCIENTIFIC_EVIDENCE_PACKAGE/sources/derive_evidence.py
python3 -B JISETF_SCIENTIFIC_EVIDENCE_PACKAGE/sources/run_installed_audit.py --adapter
python3 -B JISETF_SCIENTIFIC_EVIDENCE_PACKAGE/sources/run_report_invariants.py
```

The runtime harness uses independent native and full-workflow requests. It needs the existing detached 4-bit text-only MLX resources under `isef-medgemma-staging/.mlx-runtime` and a local adapter when `--adapter` is set. Use `--supplemental-input /path/to/06_dr.JPG --adapter --rounds 1` for the separate single-image measurement and eight-request native burst. The raw clinical dataset and locked split are outside the new run.

For the native release suite, run `cargo test --locked --release --manifest-path artifacts/ml-service-rs/Cargo.toml` with `CARGO_TARGET_DIR` set to a scratch directory. The reporting regression checks are `node --test isef-medgemma-staging/tests/test_wiring.cjs` and `isef-medgemma-staging/.mlx-runtime/venv/bin/python -B isef-medgemma-staging/tests/test_staging.py -v`. The latter had outstanding failures during the audit. The focused script exercises the current deterministic schema independently.

Launch the public-image live demonstration with `python3 -B JISETF_SCIENTIFIC_EVIDENCE_PACKAGE/sources/launch_demo.py`. The script isolates report files and disables LAN intake for the rehearsal. Document 06 describes the exact operator sequence and what appeared on screen.
