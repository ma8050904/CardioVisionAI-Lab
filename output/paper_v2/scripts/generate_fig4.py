#!/usr/bin/env python3
"""
Generate Figure 4 (fig4_qualitative_avr.pdf/.png) from
isef-av-vessel-staging/outputs/768/auto_avr_visual_checks/ and auto_avr_metrics.json,
and sync byte-identically across all 4 canonical figure directories.
"""

from pathlib import Path
import json
import shutil
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
METRICS_PATH = ROOT / "isef-av-vessel-staging/outputs/768/auto_avr_metrics.json"
CHECKS_DIR = ROOT / "isef-av-vessel-staging/outputs/768/auto_avr_visual_checks"

CANONICAL_DIRS = [
    ROOT / "output/paper_v2/figures",
    ROOT / "output/paper_v2/raw_materials/figures",
    ROOT / "output/paper_v2",
]
TYPST_PNG = ROOT / "output/pdf/fig4_qualitative_avr.png"


def main() -> None:
    with METRICS_PATH.open("r", encoding="utf-8") as f:
        data = json.load(f)

    by_key = {(x["source"], x["id"]): x["result"] for x in data["validation"]}

    r_06dr = by_key[("HRF-AV", "06_dr")]
    r_13h = by_key[("HRF-AV", "13_h")]
    r_rite28 = by_key[("RITE", "28_training")]

    panels = [
        (
            CHECKS_DIR / "HRF-AV_06_dr.png",
            f"(a) HRF-AV 06_dr (DR, Measured)\n"
            f"Auto AVR {r_06dr['avr']:.3f} ({r_06dr['artery_candidates']}A/{r_06dr['vein_candidates']}V, "
            f"{round(r_06dr['zone_b_fov_fraction'] * 100):.0f}% Zone B)",
        ),
        (
            CHECKS_DIR / "HRF-AV_13_h.png",
            f"(b) HRF-AV 13_h (Healthy, Measured)\n"
            f"Auto AVR {r_13h['avr']:.3f} ({r_13h['artery_candidates']}A/{r_13h['vein_candidates']}V, "
            f"{round(r_13h['zone_b_fov_fraction'] * 100):.0f}% Zone B)",
        ),
        (
            CHECKS_DIR / "RITE_28_training.png",
            f"(c) RITE 28_training (Clipped Zone B)\n"
            f"Abstained: {r_rite28['zone_b_fov_fraction'] * 100:.1f}% FOV < 90% (AVR=null)",
        ),
    ]

    plt.rcParams.update({
        "font.family": "DejaVu Sans",
    })

    fig, axes = plt.subplots(
        1,
        3,
        figsize=(12.2, 4.15),
        gridspec_kw={"wspace": 0.06},
    )
    fig.patch.set_facecolor("white")

    for ax, (img_path, title) in zip(axes, panels):
        img = Image.open(img_path).convert("RGB")
        ax.imshow(img)
        ax.set_aspect("equal")
        ax.axis("off")
        ax.set_title(
            title,
            fontsize=10.6,
            fontweight="bold",
            pad=7,
            linespacing=1.22,
            color="#111111",
        )

    fig.subplots_adjust(left=0.01, right=0.99, top=0.86, bottom=0.01, wspace=0.06)

    CANONICAL_DIRS[0].mkdir(parents=True, exist_ok=True)
    primary_pdf = CANONICAL_DIRS[0] / "fig4_qualitative_avr.pdf"
    primary_png = CANONICAL_DIRS[0] / "fig4_qualitative_avr.png"
    fig.savefig(primary_pdf, dpi=300, bbox_inches="tight", pad_inches=0.04)
    fig.savefig(primary_png, dpi=300, bbox_inches="tight", pad_inches=0.04)
    plt.close(fig)

    for d in CANONICAL_DIRS[1:]:
        d.mkdir(parents=True, exist_ok=True)
        shutil.copy2(primary_pdf, d / "fig4_qualitative_avr.pdf")
        shutil.copy2(primary_png, d / "fig4_qualitative_avr.png")

    TYPST_PNG.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(primary_png, TYPST_PNG)
    print(f"Generated and synced fig4_qualitative_avr from {primary_pdf} & {primary_png}")


if __name__ == "__main__":
    main()
