#!/usr/bin/env python3
"""
Generate Figure 3 (fig3_av_avr_validation.pdf/.png) from:
  - isef-av-vessel-staging/outputs/768/resolution_metrics.json
  - isef-av-vessel-staging/outputs/768/avr_validation.json
  - isef-av-vessel-staging/outputs/768/auto_avr_metrics.json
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
RES_PATH = ROOT / "isef-av-vessel-staging/outputs/768/resolution_metrics.json"
AVR_PATH = ROOT / "isef-av-vessel-staging/outputs/768/avr_validation.json"
AUTO_PATH = ROOT / "isef-av-vessel-staging/outputs/768/auto_avr_metrics.json"

CANONICAL_DIRS = [
    ROOT / "output/paper_v2/figures",
    ROOT / "output/paper_v2/raw_materials/figures",
    ROOT / "output/paper_v2",
]
TYPST_PNG = ROOT / "output/pdf/fig3_av_avr_validation.png"


def main() -> None:
    with RES_PATH.open("r", encoding="utf-8") as f:
        res_data = json.load(f)
    with AVR_PATH.open("r", encoding="utf-8") as f:
        avr_data = json.load(f)
    with AUTO_PATH.open("r", encoding="utf-8") as f:
        auto_data = json.load(f)

    s512 = res_data["summary"]["512"]
    s768 = res_data["summary"]["768"]

    labels_a = [
        "Artery\nDice",
        "Vein\nDice",
        "Mean\nDice",
        "Mean\nIoU",
        "Thin\nCorrect",
        "Thin\nMissed (\u2193)",
    ]
    vals_512 = [
        float(s512["common_grid"]["artery_dice"]),
        float(s512["common_grid"]["vein_dice"]),
        float(s512["common_grid"]["mean_dice"]),
        float(s512["common_grid"]["mean_iou"]),
        float(s512["thin_centerline"]["correct_only"]),
        float(s512["thin_centerline"]["missed"]),
    ]
    vals_768 = [
        float(s768["common_grid"]["artery_dice"]),
        float(s768["common_grid"]["vein_dice"]),
        float(s768["common_grid"]["mean_dice"]),
        float(s768["common_grid"]["mean_iou"]),
        float(s768["thin_centerline"]["correct_only"]),
        float(s768["thin_centerline"]["missed"]),
    ]

    hrf_rows = avr_data["hrf_validation"]
    eye_ids = [r["id"] for r in hrf_rows]
    ref_avr = [float(r["reference"]["avr"]) for r in hrf_rows]
    exp768_avr = [float(r["768"]["avr"]) for r in hrf_rows]
    exp512_avr = [
        float(r["512"]["avr"]) if r["512"]["avr"] is not None else np.nan
        for r in hrf_rows
    ]

    auto_hrf_map = {
        x["id"]: float(x["result"]["avr"])
        for x in auto_data["validation"]
        if x["source"] == "HRF-AV"
    }
    auto768_avr = [auto_hrf_map[eid] for eid in eye_ids]

    mae_768_exp = float(avr_data["paired_mae"]["768"])
    mae_512_exp = float(avr_data["paired_mae"]["512"])
    mae_768_auto = float(auto_data["hrf_agreement"]["auto_vs_expert_mask"])
    n_ref = int(avr_data["coverage"]["reference"])
    n_768 = int(avr_data["coverage"]["768"])
    n_512 = int(avr_data["coverage"]["512"])
    n_auto = int(auto_data["hrf_agreement"]["count"])

    abstained_512 = next(r["512"] for r in hrf_rows if r["512"]["avr"] is None)
    abstain_a = int(abstained_512["artery_candidates"])
    abstain_v = int(abstained_512["vein_candidates"])

    plt.rcParams.update({
        "font.family": "DejaVu Sans",
        "font.size": 8.5,
        "axes.edgecolor": "#222222",
        "axes.linewidth": 0.9,
    })

    fig, (ax1, ax2) = plt.subplots(
        1,
        2,
        figsize=(11.5, 4.45),
        gridspec_kw={"width_ratios": [1.02, 1.08], "wspace": 0.25},
    )
    fig.patch.set_facecolor("white")

    # ------------------------------------------------------------------
    # Panel A: Matched 512 vs. 768 Ablation (21 Val)
    # ------------------------------------------------------------------
    x_a = np.arange(len(labels_a))
    bar_w = 0.33
    x_512 = x_a - 0.185
    x_768 = x_a + 0.185

    bars_512 = ax1.bar(
        x_512,
        vals_512,
        width=bar_w,
        color="#8998AB",
        edgecolor="#5D6B7D",
        linewidth=0.7,
        label="512\u00d7512 Baseline",
        zorder=3,
    )
    bars_768 = ax1.bar(
        x_768,
        vals_768,
        width=bar_w,
        color="#1A58D8",
        edgecolor="#0E3B99",
        linewidth=0.7,
        label="768\u00d7768 Production",
        zorder=3,
    )

    for rect, v in zip(bars_512, vals_512):
        ax1.text(
            rect.get_x() + rect.get_width() / 2.0,
            v + 0.014,
            f"{v:.3f}",
            ha="center",
            va="bottom",
            fontsize=7.0,
            color="#333333",
            zorder=5,
        )
    for rect, v in zip(bars_768, vals_768):
        ax1.text(
            rect.get_x() + rect.get_width() / 2.0,
            v + 0.014,
            f"{v:.3f}",
            ha="center",
            va="bottom",
            fontsize=7.0,
            fontweight="bold",
            color="#0E3B99",
            zorder=5,
        )

    ax1.set_title("A. Matched 512 vs. 768 Ablation (21 Val)", fontsize=10.4, fontweight="bold", pad=8)
    ax1.set_ylabel("Score / Proportion", fontsize=9.2, fontweight="bold")
    ax1.set_xticks(x_a)
    ax1.set_xticklabels(labels_a, fontsize=8.3)
    ax1.set_ylim(0.0, 0.90)
    ax1.set_yticks(np.arange(0.0, 0.81, 0.1))
    ax1.tick_params(axis="y", labelsize=8.3)
    ax1.grid(axis="y", linestyle="--", color="#CCCCCC", alpha=0.75, zorder=0)
    ax1.spines["top"].set_visible(False)
    ax1.spines["right"].set_visible(False)
    ax1.legend(
        loc="upper right",
        frameon=True,
        facecolor="#FAFAFA",
        edgecolor="#DDDDDD",
        fontsize=8.2,
    )

    # ------------------------------------------------------------------
    # Panel B: HRF Validation Zone B AVR Agreement (9 Eyes)
    # ------------------------------------------------------------------
    x_b = np.arange(len(eye_ids))

    ax2.plot(
        x_b,
        ref_avr,
        color="#0D1B2A",
        linestyle="-",
        linewidth=1.8,
        marker="o",
        markersize=6.2,
        label=f"Mask-Derived Reference ({n_ref}/{n_ref})",
        zorder=4,
    )
    ax2.plot(
        x_b,
        exp768_avr,
        color="#1A58D8",
        linestyle="--",
        linewidth=1.6,
        marker="s",
        markersize=5.4,
        label=f"768 + Expert Disc ({n_768}/{n_ref}, MAE {mae_768_exp:.3f})",
        zorder=3,
    )
    ax2.plot(
        x_b,
        auto768_avr,
        color="#118C5B",
        linestyle=":",
        linewidth=1.7,
        marker="^",
        markersize=6.0,
        label=f"768 + Auto VascX ({n_auto}/{n_ref}, MAE {mae_768_auto:.3f})",
        zorder=3,
    )
    ax2.plot(
        x_b,
        exp512_avr,
        color="#94A3B8",
        linestyle="None",
        marker="x",
        markersize=6.4,
        markeredgewidth=1.8,
        label=f"512 + Expert Disc ({n_512}/{n_ref}, MAE {mae_512_exp:.3f})",
        zorder=3,
    )

    ax2.annotate(
        f"512 abstained\n({abstain_a}A/{abstain_v}V)",
        xy=(0.06, ref_avr[0] - 0.004),
        xytext=(1.15, 0.495),
        ha="center",
        va="center",
        fontsize=8.1,
        color="#C62828",
        arrowprops=dict(arrowstyle="->", color="#C62828", lw=1.2),
        zorder=5,
    )

    ax2.set_title("B. HRF Validation Zone B AVR Agreement (9 Eyes)", fontsize=10.4, fontweight="bold", pad=8)
    ax2.set_ylabel("Knudtson Zone B AVR (CRAE / CRVE)", fontsize=9.2, fontweight="bold")
    ax2.set_xticks(x_b)
    ax2.set_xticklabels(eye_ids, fontsize=8.3)
    ax2.set_ylim(0.45, 0.87)
    ax2.set_yticks(np.arange(0.45, 0.86, 0.05))
    ax2.tick_params(axis="y", labelsize=8.3)
    ax2.grid(axis="y", linestyle="--", color="#CCCCCC", alpha=0.75, zorder=0)
    ax2.spines["top"].set_visible(False)
    ax2.spines["right"].set_visible(False)

    ax2.legend(
        loc="upper center",
        bbox_to_anchor=(0.5, -0.15),
        ncol=2,
        frameon=True,
        facecolor="#FAFAFA",
        edgecolor="#DDDDDD",
        fontsize=7.9,
        columnspacing=1.1,
        handletextpad=0.45,
    )

    fig.subplots_adjust(left=0.065, right=0.985, top=0.90, bottom=0.25, wspace=0.25)

    CANONICAL_DIRS[0].mkdir(parents=True, exist_ok=True)
    primary_pdf = CANONICAL_DIRS[0] / "fig3_av_avr_validation.pdf"
    primary_png = CANONICAL_DIRS[0] / "fig3_av_avr_validation.png"
    fig.savefig(primary_pdf, dpi=300, bbox_inches="tight", pad_inches=0.04)
    fig.savefig(primary_png, dpi=300, bbox_inches="tight", pad_inches=0.04)
    plt.close(fig)

    for d in CANONICAL_DIRS[1:]:
        d.mkdir(parents=True, exist_ok=True)
        shutil.copy2(primary_pdf, d / "fig3_av_avr_validation.pdf")
        shutil.copy2(primary_png, d / "fig3_av_avr_validation.png")

    TYPST_PNG.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(primary_png, TYPST_PNG)
    print(f"Generated and synced fig3_av_avr_validation from {primary_pdf} & {primary_png}")


if __name__ == "__main__":
    main()
