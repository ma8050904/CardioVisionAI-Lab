#!/usr/bin/env python3
"""
Generate Figure 1 (fig1_latency.pdf/.png) from artifacts/ml-service-rs/benchmarks/http-latency.json
and sync byte-identically across all 4 canonical figure directories.
"""

from pathlib import Path
import json
import shutil
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

ROOT = Path(__file__).resolve().parents[3]
DATA_PATH = ROOT / "artifacts/ml-service-rs/benchmarks/http-latency.json"

CANONICAL_DIRS = [
    ROOT / "output/paper_v2/figures",
    ROOT / "output/paper_v2/raw_materials/figures",
    ROOT / "output/paper_v2",
]
TYPST_PNG = ROOT / "output/pdf/fig1_latency.png"


def main() -> None:
    with DATA_PATH.open("r", encoding="utf-8") as f:
        data = json.load(f)

    cases = ["001_male_65", "moderate_male_65", "rect_moderate_832x512"]
    x_labels = [
        "001_male_65\n(Square)",
        "moderate_male_65\n(Square)",
        "rect_moderate\n(832x512)",
    ]

    py_cases = data["python"]["cases_ms"]
    rs_cases = data["rust"]["cases_ms"]

    py_medians = [float(np.median(py_cases[c])) for c in cases]
    rs_medians = [float(np.median(rs_cases[c])) for c in cases]

    py_overall_med = float(data["python"]["median_ms"])
    py_overall_p95 = float(data["python"]["p95_ms"])
    rs_overall_med = float(data["rust"]["median_ms"])
    rs_overall_p95 = float(data["rust"]["p95_ms"])
    speedup = py_overall_med / rs_overall_med

    n_req = sum(len(rs_cases[c]) for c in cases)

    plt.rcParams.update({
        "font.family": "DejaVu Sans",
        "font.size": 10.0,
        "axes.edgecolor": "#222222",
        "axes.linewidth": 1.1,
    })

    fig, ax = plt.subplots(figsize=(6.3, 4.05))
    fig.patch.set_facecolor("white")

    x = np.arange(len(cases))
    w = 0.34
    py_x = x - 0.19
    rs_x = x + 0.19

    py_color = "#687684"
    py_dot_color = "#28323D"
    py_text_color = "#3A4552"

    rs_color = "#1B5BE0"
    rs_dot_color = "#0D2F7A"
    rs_text_color = "#1043A8"

    ax.axhline(py_overall_med, color=py_color, linestyle="--", linewidth=1.4, zorder=1)
    ax.axhline(rs_overall_med, color=rs_color, linestyle="--", linewidth=1.4, zorder=1)

    ax.bar(
        py_x,
        py_medians,
        width=w,
        color=py_color,
        edgecolor="none",
        label=f"Python / MPS (Median: {py_overall_med:.1f} ms, p95: {py_overall_p95:.1f} ms)",
        zorder=2,
    )
    ax.bar(
        rs_x,
        rs_medians,
        width=w,
        color=rs_color,
        edgecolor="none",
        label=f"Native Rust / Core ML (Median: {rs_overall_med:.1f} ms, p95: {rs_overall_p95:.1f} ms)",
        zorder=2,
    )

    # Deterministic spread offsets so all 5 dots per bar are distinct and centered
    dot_offsets = np.array([-0.085, -0.042, 0.0, 0.042, 0.085])

    for i, c in enumerate(cases):
        py_pts = py_cases[c]
        rs_pts = rs_cases[c]

        ax.scatter(
            py_x[i] + dot_offsets[:len(py_pts)],
            py_pts,
            s=28,
            color=py_dot_color,
            zorder=4,
        )
        ax.scatter(
            rs_x[i] + dot_offsets[:len(rs_pts)],
            rs_pts,
            s=28,
            color=rs_dot_color,
            zorder=4,
        )

        py_label_y = max(max(py_pts), py_medians[i]) + 18.0
        rs_label_y = max(max(rs_pts), rs_medians[i]) + 18.0

        # Zero bbox patches behind any bar value label
        ax.text(
            py_x[i],
            py_label_y,
            f"{py_medians[i]:.1f} ms",
            ha="center",
            va="bottom",
            fontsize=8.6,
            fontweight="bold",
            color=py_text_color,
            zorder=5,
        )
        ax.text(
            rs_x[i],
            rs_label_y,
            f"{rs_medians[i]:.1f} ms",
            ha="center",
            va="bottom",
            fontsize=8.6,
            fontweight="bold",
            color=rs_text_color,
            zorder=5,
        )

    ax.set_title(
        f"Native Rust / Core ML vs. Python / MPS Latency\n"
        f"({speedup:.2f}\u00d7 Median Speedup, {n_req} Sequential Requests)",
        fontsize=11.5,
        fontweight="bold",
        pad=10,
        color="#111111",
    )
    ax.set_ylabel("Loopback Latency (ms)", fontsize=10.5, fontweight="bold", color="#111111")
    ax.set_xticks(x)
    ax.set_xticklabels(x_labels, fontsize=9.8, color="#111111")
    ax.set_ylim(0, 840)
    ax.set_yticks(np.arange(0, 801, 100))
    ax.tick_params(axis="y", labelsize=9.5, length=4.5, width=1.0)
    ax.tick_params(axis="x", length=4.5, width=1.0)

    ax.grid(axis="y", linestyle=":", color="#CCCCCC", alpha=0.85, zorder=0)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)

    ax.legend(
        loc="upper center",
        bbox_to_anchor=(0.5, 0.99),
        frameon=True,
        facecolor="white",
        edgecolor="#D0D5DD",
        framealpha=0.96,
        fontsize=8.3,
        handlelength=1.8,
        handletextpad=0.6,
        borderpad=0.45,
    )

    fig.tight_layout()

    CANONICAL_DIRS[0].mkdir(parents=True, exist_ok=True)
    primary_pdf = CANONICAL_DIRS[0] / "fig1_latency.pdf"
    primary_png = CANONICAL_DIRS[0] / "fig1_latency.png"
    fig.savefig(primary_pdf, dpi=300, bbox_inches="tight", pad_inches=0.04)
    fig.savefig(primary_png, dpi=300, bbox_inches="tight", pad_inches=0.04)
    plt.close(fig)

    for d in CANONICAL_DIRS[1:]:
        d.mkdir(parents=True, exist_ok=True)
        shutil.copy2(primary_pdf, d / "fig1_latency.pdf")
        shutil.copy2(primary_png, d / "fig1_latency.png")

    TYPST_PNG.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(primary_png, TYPST_PNG)
    print(f"Generated and synced fig1_latency from {primary_pdf} & {primary_png}")


if __name__ == "__main__":
    main()
