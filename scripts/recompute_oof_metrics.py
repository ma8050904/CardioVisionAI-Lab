"""
CardioVisionAI: Empirical OOF Metrics Recomputation
Directuates out-of-fold (OOF) cross-validation predictions for:
1. Comparator A: Frozen EfficientNet-B0 image baseline with logistic heads (RET-Amrita fundus images)
2. Standalone RETFound ViT-Large LoRA image model (RETFound outer-fold evaluation via final_adapter.pt)
3. Clinical Head MLP baseline (Age + Sex demographics alone)
4. Multimodal Fusion model (Clinical covariates + RETFound image features)

Calculates AUROC, AUPRC, Brier score, Sensitivity, Specificity,
and 95% bootstrap confidence intervals for CVD, CAD, and Stroke.
"""

import os
import json
from pathlib import Path
from typing import Dict, Any, Tuple
import numpy as np
import pandas as pd
from sklearn.metrics import (
    roc_auc_score,
    average_precision_score,
    brier_score_loss,
    roc_curve,
    confusion_matrix,
)

TARGETS = ["CVD", "CAD", "Stroke"]
TARGET_NAMES = {
    "CVD": "Cardiovascular Disease Indicator",
    "CAD": "Coronary Artery Disease",
    "Stroke": "Stroke"
}

BASE_RUNS_DIR = Path("/Users/mohammedalshourati/CardioVisionAI-Training/runs")
# NOTE: Comparator A is Frozen EfficientNet-B0 + logistic heads (image baseline), NOT demographic tabular alone.
EFFICIENTNET_B0_IMAGE_OOF_PATH = BASE_RUNS_DIR / "cvd/ret_amrita_20261009_162254/development_oof_predictions.csv"
RETFOUND_OOF_PATH = BASE_RUNS_DIR / "cvd_retfound_v3/20261009_204641_948678/oof_predictions.csv"
FUSION_OOF_PATH = BASE_RUNS_DIR / "cvd_fusion_v1/20261010_003448_383776/fusion_oof_predictions.csv"


def bootstrap_ci(
    y_true: np.ndarray,
    y_score: np.ndarray,
    n_bootstraps: int = 1000,
    seed: int = 42
) -> Dict[str, Tuple[float, float]]:
    """Computes 95% percentile bootstrap confidence intervals for AUROC, AUPRC, Brier."""
    rng = np.random.RandomState(seed)
    n = len(y_true)
    aucs, aps, briers = [], [], []

    for _ in range(n_bootstraps):
        idx = rng.randint(0, n, n)
        y_t = y_true[idx]
        y_s = y_score[idx]
        if len(np.unique(y_t)) < 2:
            continue
        try:
            aucs.append(roc_auc_score(y_t, y_s))
            aps.append(average_precision_score(y_t, y_s))
            briers.append(brier_score_loss(y_t, y_s))
        except Exception:
            continue

    def get_ci(arr):
        if not arr:
            return (0.0, 0.0)
        return (float(np.percentile(arr, 2.5)), float(np.percentile(arr, 97.5)))

    return {
        "auroc_95ci": get_ci(aucs),
        "auprc_95ci": get_ci(aps),
        "brier_95ci": get_ci(briers),
    }


def compute_metrics_for_series(y_true_s: pd.Series, y_score_s: pd.Series) -> Dict[str, Any]:
    y_true = np.array(y_true_s, dtype=int)
    y_score = np.array(y_score_s, dtype=float)

    n_total = len(y_true)
    n_pos = int(np.sum(y_true))
    prevalence = float(n_pos / n_total) if n_total > 0 else 0.0

    auroc = float(roc_auc_score(y_true, y_score))
    auprc = float(average_precision_score(y_true, y_score))
    brier = float(brier_score_loss(y_true, y_score))

    # Standard cutoff 0.5
    y_pred_05 = (y_score >= 0.5).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred_05, labels=[0, 1]).ravel()
    sens_05 = float(tp / (tp + fn)) if (tp + fn) > 0 else 0.0
    spec_05 = float(tn / (tn + fp)) if (tn + fp) > 0 else 0.0

    # Optimal Youden's J statistic threshold
    fpr, tpr, thresholds = roc_curve(y_true, y_score)
    j_scores = tpr - fpr
    best_idx = int(np.argmax(j_scores))
    best_thresh = float(thresholds[best_idx])
    y_pred_opt = (y_score >= best_thresh).astype(int)
    tn_o, fp_o, fn_o, tp_o = confusion_matrix(y_true, y_pred_opt, labels=[0, 1]).ravel()
    sens_opt = float(tp_o / (tp_o + fn_o)) if (tp_o + fn_o) > 0 else 0.0
    spec_opt = float(tn_o / (tn_o + fp_o)) if (tn_o + fp_o) > 0 else 0.0

    ci = bootstrap_ci(y_true, y_score)

    return {
        "n_samples": n_total,
        "n_positives": n_pos,
        "prevalence": round(prevalence, 4),
        "auroc": round(auroc, 4),
        "auroc_95ci": [round(ci["auroc_95ci"][0], 4), round(ci["auroc_95ci"][1], 4)],
        "auprc": round(auprc, 4),
        "auprc_95ci": [round(ci["auprc_95ci"][0], 4), round(ci["auprc_95ci"][1], 4)],
        "brier_score": round(brier, 4),
        "brier_95ci": [round(ci["brier_95ci"][0], 4), round(ci["brier_95ci"][1], 4)],
        "threshold_0_5": {
            "sensitivity": round(sens_05, 4),
            "specificity": round(spec_05, 4),
        },
        "optimal_youden": {
            "threshold": round(best_thresh, 4),
            "sensitivity": round(sens_opt, 4),
            "specificity": round(spec_opt, 4),
        }
    }


def main():
    print("=" * 70)
    print("RECOMPUTING EMPIRICAL OOF METRICS DIRECTLY FROM EXPERIMENTAL RUNS")
    print("=" * 70)

    # 1. Load data
    df_eff = pd.read_csv(EFFICIENTNET_B0_IMAGE_OOF_PATH)
    df_img = pd.read_csv(RETFOUND_OOF_PATH)
    df_fus = pd.read_csv(FUSION_OOF_PATH)

    print(f"Loaded EfficientNet-B0 Image OOF: {len(df_eff)} records from {EFFICIENTNET_B0_IMAGE_OOF_PATH.name}")
    print(f"Loaded RETFound OOF: {len(df_img)} records from {RETFOUND_OOF_PATH.name}")
    print(f"Loaded Fusion OOF:   {len(df_fus)} records from {FUSION_OOF_PATH.name}")

    results: Dict[str, Any] = {
        "metadata": {
            "dataset": "RET-Amrita Retrospective Cohort",
            "cross_validation": "5-Fold Stratified OOF",
            "n_records": len(df_fus),
            "clinical_covariates_used": ["Age", "Sex"],
            "excluded_variables": ["Smoking status (not available)", "CIMT (excluded by study design)"],
            "prediction_type": "Retrospective disease classification, NOT longitudinal 5/10-year risk",
            "comparator_provenance_note": (
                "Comparator A (cvd/ret_amrita_20261009_162254) is Frozen EfficientNet-B0 + logistic heads, "
                "which is an image-based model, NOT an independent demographic tabular baseline. "
                "Comparisons against it measure relative image representation between EfficientNet-B0 and RETFound, "
                "not incremental benefit over clinical covariates alone. "
                "The clinical tabular comparator is fusion_dataset_clinical_head."
            )
        },
        "models": {
            "efficientnet_b0_frozen_image_baseline": {},
            "retfound_vit_large_image": {},
            "fusion_dataset_clinical_head": {},
            "multimodal_fusion": {},
        },
        "comparison_summary": {},
    }

    # Evaluate Comparator A: Frozen EfficientNet-B0 Image Baseline
    print("\n[1] Evaluating Comparator A: Frozen EfficientNet-B0 Image Baseline...")
    for t in TARGETS:
        m = compute_metrics_for_series(df_eff[f"{t}_actual"], df_eff[f"{t}_score"])
        m["model_type"] = "Frozen EfficientNet-B0 + logistic heads (Image Baseline)"
        results["models"]["efficientnet_b0_frozen_image_baseline"][t] = m
        print(f"  {t:<6} AUROC: {m['auroc']:.4f} {m['auroc_95ci']} | AUPRC: {m['auprc']:.4f} | Brier: {m['brier_score']:.4f}")

    # Evaluate RETFound Image (Standalone Run, evaluated on outer-fold test data)
    print("\n[2] Evaluating Standalone RETFound ViT-Large LoRA (outer-fold evaluation)...")
    for t in TARGETS:
        m = compute_metrics_for_series(df_img[f"{t}_actual"], df_img[f"{t}_score"])
        m["model_type"] = "RETFound ViT-Large LoRA (Nature CFP, final_adapter refit outer OOF)"
        results["models"]["retfound_vit_large_image"][t] = m
        print(f"  {t:<6} AUROC: {m['auroc']:.4f} {m['auroc_95ci']} | AUPRC: {m['auprc']:.4f} | Brier: {m['brier_score']:.4f}")

    # Evaluate Clinical Head (within Fusion Experiment, Age + Sex demographics alone)
    print("\n[3] Evaluating Clinical Head MLP Baseline (Age + Sex alone)...")
    for t in TARGETS:
        m = compute_metrics_for_series(df_fus[f"{t}_actual"], df_fus[f"clinical_{t}_score"])
        m["model_type"] = "Clinical Head Multitask MLP (Age + Sex Demographics Alone)"
        results["models"]["fusion_dataset_clinical_head"][t] = m
        print(f"  {t:<6} AUROC: {m['auroc']:.4f} {m['auroc_95ci']} | AUPRC: {m['auprc']:.4f} | Brier: {m['brier_score']:.4f}")

    # Evaluate Multimodal Fusion (Clinical + RETFound)
    print("\n[4] Evaluating Multimodal Fusion (Clinical + RETFound)...")
    for t in TARGETS:
        m = compute_metrics_for_series(df_fus[f"{t}_actual"], df_fus[f"fusion_{t}_score"])
        m["model_type"] = "Multimodal Fusion (Clinical Demographics + RETFound ViT-Large)"
        results["models"]["multimodal_fusion"][t] = m
        print(f"  {t:<6} AUROC: {m['auroc']:.4f} {m['auroc_95ci']} | AUPRC: {m['auprc']:.4f} | Brier: {m['brier_score']:.4f}")

    # Scientific comparison synthesis
    print("\n[5] Scientific Comparison & Incremental Value Analysis:")
    for t in TARGETS:
        eff_auc = results["models"]["efficientnet_b0_frozen_image_baseline"][t]["auroc"]
        clin_auc = results["models"]["fusion_dataset_clinical_head"][t]["auroc"]
        ret_img_auc = results["models"]["retfound_vit_large_image"][t]["auroc"]
        fus_auc = results["models"]["multimodal_fusion"][t]["auroc"]

        delta_fus_vs_clin = round(fus_auc - clin_auc, 4)
        delta_fus_vs_ret_img = round(fus_auc - ret_img_auc, 4)
        delta_ret_vs_eff = round(ret_img_auc - eff_auc, 4)

        results["comparison_summary"][t] = {
            "efficientnet_b0_image_auroc": eff_auc,
            "clinical_tabular_auroc": clin_auc,
            "retfound_image_auroc": ret_img_auc,
            "multimodal_fusion_auroc": fus_auc,
            "delta_retfound_over_efficientnet_b0": delta_ret_vs_eff,
            "delta_fusion_over_clinical": delta_fus_vs_clin,
            "delta_fusion_over_retfound_image": delta_fus_vs_ret_img,
            "scientific_interpretation": (
                f"For {t}: Clinical tabular baseline (Age+Sex) achieves AUROC {clin_auc:.4f}. "
                f"RETFound image achieves AUROC {ret_img_auc:.4f}. Multimodal fusion achieves AUROC {fus_auc:.4f}. "
                f"Comparator A (Frozen EfficientNet-B0 image baseline) achieves AUROC {eff_auc:.4f}. "
                + (
                    f"Multimodal fusion degrades AUROC by {delta_fus_vs_clin:+.4f} relative to the clinical head alone."
                    if delta_fus_vs_clin <= 0 else
                    f"Multimodal fusion changed AUROC by {delta_fus_vs_clin:+.4f} over the clinical head."
                )
            )
        }
        print(f"  {t:<6} Clinical={clin_auc:.4f} | RETFound={ret_img_auc:.4f} | EffNet-B0={eff_auc:.4f} | Fusion={fus_auc:.4f} | Fusion vs Clinical Delta={delta_fus_vs_clin:+.4f}")

    out_file = Path("/Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy/artifacts/recomputed_oof_metrics.json")
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2)

    print(f"\n[Done] Wrote recomputed metrics to: {out_file}")


if __name__ == "__main__":
    main()
