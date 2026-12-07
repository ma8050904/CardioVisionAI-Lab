#!/usr/bin/env python3
"""
Regenerate Figure 2 (fig2_diagnostic_benchmarks.pdf/.png) with Phase 2 Calibrated Stacker
results (Dev Nested 5-Fold CV N=184 and Locked Duplicate-Excluded Test N=41) matching
experiments/cardio_fusion/PHASE2_FUSION_REPORT.md verbatim.
"""

from pathlib import Path
import shutil
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
CANONICAL_DIRS = [
    ROOT / "output/paper_v2/figures",
    ROOT / "output/paper_v2/raw_materials/figures",
    ROOT / "output/paper_v2",
]
TYPST_PNG = ROOT / "output/pdf/fig2_diagnostic_benchmarks.png"

plt.rcParams.update({
    "font.family": "DejaVu Sans",
    "font.size": 7.5,
    "axes.edgecolor": "#333333",
    "axes.linewidth": 0.75,
})

fig, (ax1, ax2) = plt.subplots(
    1, 2, figsize=(7.85, 3.05), gridspec_kw={"width_ratios": [0.92, 1.28], "wspace": 0.23}
)
fig.patch.set_facecolor("white")

# ------------------------------------------------------------------
# Panel A: Ophthalmic Quality, DR Grading & Lesion Benchmarks
# ------------------------------------------------------------------
labels_a = [
    "EyeQ\nMacro\nAUROC",
    "EyeQ\nMacro\nAUPRC",
    "Ref. DR\nAUROC",
    "Macro\nAUROC",
    "DR\nQWK",
    "Default\nDice",
    "Calib.\nDice",
]
vals_a = [0.9779, 0.9227, 0.9474, 0.8933, 0.7847, 0.3797, 0.4440]
colors_a = [
    "#235A8C", "#235A8C",
    "#3B948B", "#3B948B", "#3B948B",
    "#7A6BA1", "#7A6BA1",
]
x_a = np.arange(len(labels_a))
bars_a = ax1.bar(x_a, vals_a, width=0.58, color=colors_a, edgecolor="none", zorder=3)
bars_a[5].set_hatch("//")
bars_a[5].set_edgecolor("white")
bars_a[5].set_linewidth(0.8)

for rect, v in zip(bars_a, vals_a):
    ax1.text(
        rect.get_x() + rect.get_width() / 2.0,
        v + 0.022,
        f"{v:.4f}",
        ha="center",
        va="bottom",
        fontsize=6.1,
        fontweight="bold",
        color="#222222",
    )

ax1.axvline(1.5, color="#CCCCCC", linestyle="--", linewidth=0.8, zorder=1)
ax1.axvline(4.5, color="#CCCCCC", linestyle="--", linewidth=0.8, zorder=1)

ax1.text(0.5, 1.10, "EyeQ\nHeld-Out\n(N=1,226)", ha="center", va="bottom", fontsize=6.5, fontweight="bold", color="#235A8C")
ax1.text(3.0, 1.10, "EyePACS 448px\nVal Only\n(N=3,514)*", ha="center", va="bottom", fontsize=6.5, fontweight="bold", color="#2E7D75")
ax1.text(5.5, 1.10, "FGADR\nVal Only\n(N=260)*", ha="center", va="bottom", fontsize=6.5, fontweight="bold", color="#64558A")

ax1.set_title("A. Ocular Quality, DR & Lesion Benchmarks", fontsize=8.3, fontweight="bold", pad=7)
ax1.set_ylabel("Score (AUROC / AUPRC / QWK / Dice)", fontsize=7.4, fontweight="bold")
ax1.set_xticks(x_a)
ax1.set_xticklabels(labels_a, fontsize=5.9)
ax1.tick_params(axis="y", labelsize=6.8)
ax1.set_ylim(0.0, 1.35)
ax1.set_yticks([0.0, 0.2, 0.4, 0.6, 0.8, 1.0])
ax1.grid(axis="y", linestyle=":", alpha=0.6, zorder=0)
ax1.spines["top"].set_visible(False)
ax1.spines["right"].set_visible(False)

# ------------------------------------------------------------------
# Panel B: RET-Amrita Calibrated Fusion (Dev N=184 & Locked Test N=41)
# ------------------------------------------------------------------
targets = ["CVD\n(Dev 57/184;\nTest 14/41)", "CAD\n(Dev 39/184;\nTest 10/41)", "Stroke\n(Dev 26/184;\nTest 6/41)"]
hist_fusion = [0.6397, 0.6030, 0.6760]
clin_dev = [0.7699, 0.8094, 0.6092]
stacker_dev = [0.7694, 0.8046, 0.6665]
stacker_test = [0.8333, 0.9065, 0.7429]

x_b = np.arange(len(targets))
w = 0.185

b1 = ax2.bar(x_b - 1.56 * w, hist_fusion, width=w, color="#C76D6D", hatch="//", edgecolor="white", linewidth=0.7, label="Hist. Neural Fusion (Dev OOF, N=184)", zorder=3)
b2 = ax2.bar(x_b - 0.52 * w, clin_dev, width=w, color="#5C6773", label="Clinical Only — Age+Sex (Dev CV, N=184)", zorder=3)
b3 = ax2.bar(x_b + 0.52 * w, stacker_dev, width=w, color="#2D6BE4", label="Calibrated 5f Stacker (Dev CV, N=184)", zorder=3)
b4 = ax2.bar(x_b + 1.56 * w, stacker_test, width=w, color="#139A6C", label="Calibrated 5f Stacker (Locked Test, N=41)*", zorder=3)

bar_groups = [
    (b1, hist_fusion, "#9E3B3B", 0.015),
    (b2, clin_dev, "#3F4852", 0.015),
    (b3, stacker_dev, "#1D4FA8", 0.015),
    (b4, stacker_test, "#0D704D", 0.015),
]
for idx_g, (bars, vals, col, dy) in enumerate(bar_groups):
    for idx_b, (rect, v) in enumerate(zip(bars, vals)):
        extra_y = 0.052 if (idx_g == 1 and idx_b in (0, 1)) else 0.0
        ax2.text(
            rect.get_x() + rect.get_width() / 2.0,
            v + dy + extra_y,
            f"{v:.3f}",
            ha="center",
            va="bottom",
            fontsize=5.2,
            fontweight="bold",
            color=col,
            rotation=0,
        )

ax2.axhline(0.50, color="#888888", linestyle=":", linewidth=0.9, zorder=1)

# Clean callout badges well clear of bar labels
callouts = [
    (0, 1.00, "Collapse Resolved\n+0.130 vs. Hist.", "#E8F5F0", "#139A6C", "#0D704D"),
    (1, 1.08, "Collapse Resolved\n+0.202 vs. Hist.", "#E8F5F0", "#139A6C", "#0D704D"),
    (2.14, 0.94, "Stroke Gain\n+0.057 Dev / +0.083 Test", "#E8F5F0", "#139A6C", "#0D704D"),
]
for xi, yi, txt, bg, ec, fg in callouts:
    ax2.text(
        xi + 0.05,
        yi,
        txt,
        ha="center",
        va="bottom",
        fontsize=6.1,
        fontweight="bold",
        color=fg,
        bbox=dict(boxstyle="round,pad=0.22", facecolor=bg, edgecolor=ec, linewidth=0.8),
    )

ax2.set_title("B. RET-Amrita Fusion (Dev N=184 & Test N=41)*", fontsize=8.3, fontweight="bold", pad=7)
ax2.set_ylabel("AUROC (Retrospective Assoc.)", fontsize=7.4, fontweight="bold")
ax2.set_xticks(x_b)
ax2.set_xticklabels(targets, fontsize=6.5)
ax2.tick_params(axis="y", labelsize=6.8)
ax2.set_ylim(0.0, 1.32)
ax2.set_yticks([0.0, 0.2, 0.4, 0.6, 0.8, 1.0])
ax2.grid(axis="y", linestyle=":", alpha=0.6, zorder=0)
ax2.spines["top"].set_visible(False)
ax2.spines["right"].set_visible(False)
ax2.legend(
    loc="upper center",
    bbox_to_anchor=(0.46, -0.27),
    ncol=2,
    frameon=True,
    facecolor="#FAFAFA",
    edgecolor="#DDDDDD",
    fontsize=6.0,
    columnspacing=1.0,
    handletextpad=0.4,
)

# Bottom split disclosure placed cleanly below the legend
fig.text(
    0.5,
    0.008,
    "*Split disclosure: EyePACS 448px & FGADR metrics are validation-only (held-out test unverified); YOLO11x lacks local mAP.\n"
    "RET-Amrita locked test evaluated one-shot after model freeze (N=46 full; N=41 duplicate-excluded); prospective clinical risk_percent = null.",
    ha="center",
    va="bottom",
    fontsize=5.8,
    style="italic",
    color="#444444",
    linespacing=1.18,
)

fig.subplots_adjust(left=0.072, right=0.985, top=0.91, bottom=0.39, wspace=0.24)

CANONICAL_DIRS[0].mkdir(parents=True, exist_ok=True)
primary_pdf = CANONICAL_DIRS[0] / "fig2_diagnostic_benchmarks.pdf"
primary_png = CANONICAL_DIRS[0] / "fig2_diagnostic_benchmarks.png"
fig.savefig(primary_pdf, dpi=300, bbox_inches="tight", pad_inches=0.04)
fig.savefig(primary_png, dpi=300, bbox_inches="tight", pad_inches=0.04)
plt.close(fig)

for d in CANONICAL_DIRS[1:]:
    d.mkdir(parents=True, exist_ok=True)
    shutil.copy2(primary_pdf, d / "fig2_diagnostic_benchmarks.pdf")
    shutil.copy2(primary_png, d / "fig2_diagnostic_benchmarks.png")

TYPST_PNG.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(primary_png, TYPST_PNG)
print(f"Saved and byte-synced {primary_pdf}, {primary_png}, and {TYPST_PNG}")
