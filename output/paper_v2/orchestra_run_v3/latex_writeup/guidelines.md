# JISETF / Regeneron ISEF 2027 Paper Writing Guidelines (Health & Medicine)

## Authors, Typography & Visual DNA
- Keep the exact 2-line title and upright 2-line author block from `template.tex`:
  - Line 1: `Mohammad Alshourati`, `Qais Alhadeed`, `Yara Barjawi`
  - Line 2: `JISETF / Regeneron ISEF 2027 \cdot Health \& Medicine` (upright; NO italicized third subtitle tagline).
- Keep the Abstract as ONE cohesive academic paragraph (NO bold `Background:`, `Methods:`, `Results:`, `Conclusion:` inline labels).
- Preserve the classic Latin Modern / Computer Modern LaTeX typography of `isef2027.sty` (do NOT override `TU` font families with `Times New Roman` or `Courier New`).
- Keep length tightly balanced at **8–9 pages** (`8 <= pages <= 9`, zero 1-line widows or orphan section headings).
- Avoid `\sqrt{...}` (use `(...)^{1/2}`), avoid math inside `\textbf{}` at `\footnotesize`, and avoid math superscripts inside `\scriptsize` so offline Tectonic compiles with 0 errors and 0 warnings.

## Framing & Editorial Rules
- Position strictly as an investigational **Clinical Decision Support System (CDSS)** and local retinal fundus research workstation (non-SaMD).
- Strictly write **CardioVision AI** (two words with space) and **LoRA** (Low-Rank Adaptation).
- Define all technical acronyms on first body appearance (`CDSS`, `SaMD`, `SIO`, `FOV`, `LAN`, `HTTP/SSE`, `UMA`, `RSS`, `MPS`, `GRN`, `AVR`, `CRAE`, `CRVE`, `ECE`, `QWK`, `AUROC`, `AUPRC`, `OOF`, `CV`, `IRB`).
- State explicitly that prospective clinical risk (`risk_percent`) is `null` (`is_calibrated_clinical_risk: false`) and disclose all 5 Limitations, Ethics, Clinical Scope, and `CC BY-NC 4.0` licensing items.

## Required Tables & Figures
- **Table 1 (`tab:parity`):** End-to-end numerical parity across all 7 neural models + native Rust modules (3,532/3,532 golden, 11/11 Rust tests, 0 failures).
- **Table 2 (`tab:av_avr`):** Matched `512×512` vs `768×768` MobileNetV2 U-Net ablation (21 val eyes) and HRF Zone B AVR agreement (9 eyes).
- **Table 3 (`tab:diagnostic`):** Unified 6-component benchmark summary with explicit `[a]`–`[e]` evaluation & licensing disclosures separated cleanly below `\bottomrule`.
- **Table 4 (`tab:ret_amrita`):** Complete `RET-Amrita` nested 5-fold Dev CV (`N=184`) and Locked Duplicate-Excluded Test (`N=41`) AUROC & 10-bin ECE table.
- **Figure 1 (`figures/fig1_latency.pdf`):** Paired 5-model loopback latency chart (359.8 ms vs 550.9 ms; 1.53x speedup).
- **Figure 2 (`figures/fig3_av_avr_validation.pdf`):** Matched 512 vs 768 ablation + HRF Zone B AVR agreement chart.
- **Figure 3 (`figures/fig4_qualitative_avr.pdf`):** Qualitative VascX + Zone B AVR overlays (`06_dr`, `13_h`, `28_training` abstention).
- **Figure 4 (`figures/fig2_diagnostic_benchmarks.pdf`):** Ocular & RET-Amrita calibrated fusion benchmark chart.

## Zero-Hallucination & Integrity Constraints
- Every number, split size, SHA-256 digest, hardware spec, latency, and citation MUST come strictly from `experimental_log.md` and `references.bib` (19 citations `[1]`–`[19]`). Never fabricate held-out test metrics or `< 100 ms` verify / `0.36 s` startup claims.
