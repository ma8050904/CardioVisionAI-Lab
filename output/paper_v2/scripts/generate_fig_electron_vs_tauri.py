#!/usr/bin/env python3
"""
Generate Electron (Chromium) vs. Tauri v2 (Rust / WKWebView) footprint & memory
comparison figure (fig_electron_vs_tauri.pdf/.png at 300 DPI) matching the exact
palette, typography, and styling of fig1_latency.
"""

from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
import numpy as np

ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = ROOT / "output/paper_v2/figures"


def style_axes(ax: plt.Axes) -> None:
    ax.grid(axis="y", linestyle=":", color="#CCCCCC", alpha=0.85, zorder=0)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.tick_params(axis="y", labelsize=9.2, length=4.0, width=1.0)
    ax.tick_params(axis="x", length=4.0, width=1.0)


def main() -> None:
    plt.rcParams.update({
        "font.family": "DejaVu Sans",
        "font.size": 9.8,
        "axes.edgecolor": "#222222",
        "axes.linewidth": 1.05,
    })

    el_color = "#687684"
    el_text = "#3A4552"
    ta_color = "#1B5BE0"
    ta_text = "#1043A8"
    badge_bg = "#E8F5F0"
    badge_edge = "#139A6C"
    badge_fg = "#0D704D"

    fig, (ax1, ax2) = plt.subplots(
        1,
        2,
        figsize=(6.35, 3.55),
        gridspec_kw={"width_ratios": [1.0, 1.85], "wspace": 0.36},
    )
    fig.patch.set_facecolor("white")

    # Panel A: Non-Model Shell Overhead (MiB)
    w = 0.34
    x1 = np.array([0.0])
    el1 = [325.9]
    ta1 = [138.7]

    ax1.bar(x1 - 0.19, el1, width=w, color=el_color, edgecolor="none", zorder=2)
    ax1.bar(x1 + 0.19, ta1, width=w, color=ta_color, edgecolor="none", zorder=2)

    ax1.text(
        x1[0] - 0.19,
        el1[0] + 10.0,
        "325.9",
        ha="center",
        va="bottom",
        fontsize=9.2,
        fontweight="bold",
        color=el_text,
        zorder=5,
    )
    ax1.text(
        x1[0] + 0.19,
        ta1[0] + 10.0,
        "138.7",
        ha="center",
        va="bottom",
        fontsize=9.2,
        fontweight="bold",
        color=ta_text,
        zorder=5,
    )
    ax1.text(
        x1[0],
        422.0,
        "-57.4%\n(-187.2 MiB)",
        ha="center",
        va="center",
        fontsize=8.3,
        fontweight="bold",
        color=badge_fg,
        bbox=dict(
            boxstyle="round,pad=0.28",
            facecolor=badge_bg,
            edgecolor=badge_edge,
            linewidth=0.9,
        ),
        zorder=6,
    )

    ax1.set_xticks(x1)
    ax1.set_xticklabels(["Non-Model Shell\nOverhead"], fontsize=9.4, color="#111111")
    ax1.set_xlim(-0.55, 0.55)
    ax1.set_ylim(0, 485)
    ax1.set_yticks(np.arange(0, 401, 100))
    ax1.set_ylabel("Overhead (MiB)", fontsize=9.8, fontweight="bold", color="#111111")
    style_axes(ax1)

    # Panel B: Total Signed .app Size & Peak 7-Model RSS (MiB)
    x2 = np.array([0.0, 1.0])
    el2 = [1890.0, 2259.8]
    ta2 = [1702.8, 2073.2]
    deltas2 = [("-9.9%\n(-187.2 MiB)", 2500.0), ("-8.3%\n(-186.6 MiB)", 2910.0)]

    ax2.bar(x2 - 0.19, el2, width=w, color=el_color, edgecolor="none", zorder=2)
    ax2.bar(x2 + 0.19, ta2, width=w, color=ta_color, edgecolor="none", zorder=2)

    for i in range(2):
        ax2.text(
            x2[i] - 0.19,
            el2[i] + 48.0,
            f"{el2[i]:,.1f}",
            ha="center",
            va="bottom",
            fontsize=8.8,
            fontweight="bold",
            color=el_text,
            zorder=5,
        )
        ax2.text(
            x2[i] + 0.19,
            ta2[i] + 48.0,
            f"{ta2[i]:,.1f}",
            ha="center",
            va="bottom",
            fontsize=8.8,
            fontweight="bold",
            color=ta_text,
            zorder=5,
        )
        txt, y_badge = deltas2[i]
        ax2.text(
            x2[i],
            y_badge,
            txt,
            ha="center",
            va="center",
            fontsize=8.3,
            fontweight="bold",
            color=badge_fg,
            bbox=dict(
                boxstyle="round,pad=0.28",
                facecolor=badge_bg,
                edgecolor=badge_edge,
                linewidth=0.9,
            ),
            zorder=6,
        )

    ax2.set_xticks(x2)
    ax2.set_xticklabels(
        ["Total Signed\n.app Bundle", "Peak 7-Model\nInference RSS"],
        fontsize=9.4,
        color="#111111",
    )
    ax2.set_xlim(-0.55, 1.55)
    ax2.set_ylim(0, 3280)
    ax2.set_yticks(np.arange(0, 3001, 500))
    ax2.set_ylabel("Size / Memory (MiB)", fontsize=9.8, fontweight="bold", color="#111111")
    style_axes(ax2)

    fig.suptitle(
        "Desktop Shell Migration: Electron (Chromium) vs. Tauri v2 (WKWebView)",
        fontsize=10.6,
        fontweight="bold",
        color="#111111",
        y=0.975,
    )

    handles = [
        mpatches.Patch(color=el_color, label="Electron (Chromium)"),
        mpatches.Patch(color=ta_color, label="Tauri v2 (Rust / WKWebView)"),
    ]
    fig.legend(
        handles=handles,
        loc="upper center",
        bbox_to_anchor=(0.52, 0.905),
        ncol=2,
        frameon=True,
        facecolor="white",
        edgecolor="#D0D5DD",
        framealpha=0.96,
        fontsize=8.8,
        handlelength=1.6,
        handletextpad=0.5,
        columnspacing=1.4,
        borderpad=0.4,
    )

    fig.subplots_adjust(left=0.11, right=0.985, top=0.77, bottom=0.16, wspace=0.36)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pdf_path = OUT_DIR / "fig_electron_vs_tauri.pdf"
    png_path = OUT_DIR / "fig_electron_vs_tauri.png"
    fig.savefig(pdf_path, dpi=300, bbox_inches="tight", pad_inches=0.04)
    fig.savefig(png_path, dpi=300, bbox_inches="tight", pad_inches=0.04)
    plt.close(fig)
    print(f"Generated {pdf_path} and {png_path}")


if __name__ == "__main__":
    main()
