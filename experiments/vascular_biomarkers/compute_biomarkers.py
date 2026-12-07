#!/usr/bin/env python3
"""
CardioVisionAI-Lab — Standalone Retinal Vascular Biomarker Prototype
====================================================================

Audit Context (Verified Against Codebase):
- CardioVisionAI's `SegFormer-B0 (FGADR)` outputs 4 multi-label lesion channels:
  `["EX", "SE", "MA", "HE"]` (Hard Exudates, Soft Exudates, Microaneurysms,
  Hemorrhages) at logits shape `[1, 4, 160, 160]`. It does NOT output vessel
  masks or Artery/Vein (A/V) channels.
- CardioVisionAI's current vessel overlay (`artifacts/ml-service/main.py:465`
  and `artifacts/ml-service-rs/src/cv/visualization.rs:7`) is a classical
  green-channel CLAHE + 15x15 ellipse Black-Hat + fixed threshold (>15) + 3x3
  median filter (`trained_vessel_model = false`).

This standalone prototype computes quantitative retinal vascular biomarkers from:
  1. An externally supplied binary vessel mask (`--vessel-mask`), OR
  2. Multi-scale Frangi Hessian vesselness (`--mask-mode frangi`, default —
     resolution-adaptive tubular ridge filter that rejects choroidal background
     texture and circular dark blobs), OR
  3. CardioVisionAI's legacy Black-Hat pipeline (`--mask-mode blackhat-parity`)
     for direct side-by-side comparison.

Optional Dark-Lesion Exclusion (`--exclude-segformer-lesions`):
  Runs the existing read-only Core ML `segformer.mlpackage` (or PyTorch `.pt`)
  with calibrated FGADR thresholds to subtract dark lesions (`MA`, `HE`) from
  the classical vessel mask.

Computed Biomarkers:
  - Vessel Area Density (VAD) & Vessel Length Density (VLD) within retinal FOV
  - Fractal Dimension (Box-Counting D0 on skeleton + binary mask, with R^2)
  - Vessel Tortuosity (Distance Metric = Arc / Chord on unbranched segments,
    using Rutovitz Crossing Number CN >= 3 for accurate bifurcation splitting)
  - Mean / Median Vessel Caliber (2 * Euclidean Distance Transform on
    non-junction centerline pixels, reported in px and % of FOV diameter)
  - AVR (Arteriovenous Ratio): Explicitly reported as UNAVAILABLE (no A/V model)

Usage:
  artifacts/ml-service/.venv-export/bin/python \\
      experiments/vascular_biomarkers/compute_biomarkers.py \\
      --input test_imgs \\
      --out-dir experiments/vascular_biomarkers/outputs \\
      --exclude-segformer-lesions
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
from collections import deque
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import cv2
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter

REPO_ROOT = Path(__file__).resolve().parents[2]
ML_SERVICE_DIR = REPO_ROOT / "artifacts" / "ml-service"
ML_SERVICE_RS_MODELS = REPO_ROOT / "artifacts" / "ml-service-rs" / "models"
DEFAULT_FGADR_DIR = ML_SERVICE_DIR / "checkpoints" / "fgadr"
DEFAULT_HF_DIR = ML_SERVICE_DIR / "checkpoints" / "huggingface"
SEGFORMER_CLASSES = ["EX", "SE", "MA", "HE"]
DARK_LESION_CLASSES = ("MA", "HE")


# ---------------------------------------------------------------------------
# 1. Retinal FOV Mask & Classical Vessel Extraction
# ---------------------------------------------------------------------------


def compute_fov_mask(rgb: np.ndarray) -> Tuple[np.ndarray, np.ndarray, Dict[str, Any]]:
    """
    Returns (fov_raw, fov_interior, metadata).
    `fov_interior` erodes inward from the circular aperture boundary to avoid
    edge ringing from morphological or Hessian vessel filters.
    """
    h, w = rgb.shape[:2]
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)

    raw_fg = (gray > 10).astype(np.uint8) * 255
    close_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    closed = cv2.morphologyEx(raw_fg, cv2.MORPH_CLOSE, close_k)

    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(closed, connectivity=8)
    if num_labels <= 1:
        fov_raw_u8 = np.full((h, w), 255, dtype=np.uint8)
        fallback = True
    else:
        largest_idx = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        area = int(stats[largest_idx, cv2.CC_STAT_AREA])
        if area < int(0.15 * h * w):
            fov_raw_u8 = np.full((h, w), 255, dtype=np.uint8)
            fallback = True
        else:
            fov_raw_u8 = (labels == largest_idx).astype(np.uint8) * 255
            fallback = False

    contours, _ = cv2.findContours(fov_raw_u8, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    filled = np.zeros_like(fov_raw_u8)
    if contours:
        cv2.drawContours(filled, contours, -1, 255, thickness=cv2.FILLED)
    else:
        filled = fov_raw_u8

    raw_fov_pixels = int(np.sum(filled > 0))
    fov_diameter_px = 2.0 * math.sqrt(raw_fov_pixels / math.pi) if raw_fov_pixels > 0 else float(min(h, w))

    erode_radius = max(10, int(round(0.03 * fov_diameter_px)))
    erode_ksize = 2 * erode_radius + 1
    erode_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (erode_ksize, erode_ksize))
    padded = cv2.copyMakeBorder(
        filled, erode_radius, erode_radius, erode_radius, erode_radius, cv2.BORDER_CONSTANT, value=0
    )
    eroded_padded = cv2.erode(padded, erode_kernel)
    fov_interior = eroded_padded[erode_radius : erode_radius + h, erode_radius : erode_radius + w] > 0

    if int(np.sum(fov_interior)) < 500:
        fov_interior = filled > 0

    meta = {
        "image_width": w,
        "image_height": h,
        "raw_fov_pixels": raw_fov_pixels,
        "eroded_fov_pixels": int(np.sum(fov_interior)),
        "fov_equivalent_diameter_px": round(float(fov_diameter_px), 2),
        "border_erosion_radius_px": int(erode_radius),
        "fallback_full_frame": fallback,
    }
    return filled > 0, fov_interior, meta


def remove_small_components(mask: np.ndarray, min_component_px: int = 20) -> np.ndarray:
    """Removes isolated speckle islands smaller than `min_component_px`."""
    if min_component_px <= 1:
        return mask.astype(bool)
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    out = np.zeros_like(mask, dtype=bool)
    for label_id in range(1, num_labels):
        if int(stats[label_id, cv2.CC_STAT_AREA]) >= min_component_px:
            out[labels == label_id] = True
    return out


def extract_blackhat_parity_mask(
    rgb: np.ndarray,
    fov_interior: np.ndarray,
    blackhat_kernel_size: int = 15,
    threshold: int = 15,
    min_component_px: int = 20,
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Exact algorithmic parity with CardioVisionAI's existing vessel overlay
    (`artifacts/ml-service/main.py:465-489` and `artifacts/ml-service-rs/src/cv/visualization.rs:7-36`),
    constrained to `fov_interior`.
    """
    green = rgb[:, :, 1]
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    g_clahe = clahe.apply(green)

    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (blackhat_kernel_size, blackhat_kernel_size))
    blackhat = cv2.morphologyEx(g_clahe, cv2.MORPH_BLACKHAT, kernel)

    _, binary = cv2.threshold(blackhat, threshold, 255, cv2.THRESH_BINARY)
    median = cv2.medianBlur(binary, 3)

    masked = (median > 0) & fov_interior
    return remove_small_components(masked, min_component_px=min_component_px), g_clahe


def extract_frangi_vessel_mask(
    rgb: np.ndarray,
    fov_raw: np.ndarray,
    fov_interior: np.ndarray,
    fov_diameter_px: float,
    min_component_px: int = 24,
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Multi-scale 2D Frangi (1998) Hessian vesselness filter for dark tubular
    retinal vessels on bright background.
    - Extends green channel smoothly outside the FOV via nearest-pixel copy
      before Gaussian derivatives so the dark aperture rim produces zero edge response.
    - Scales sigmas linearly with `fov_diameter_px / 512.0` for resolution invariance.
    - Uses hysteresis thresholding (strong core + connected weak branches) to
      preserve thin vessels while rejecting choroidal background tessellation.
    """
    green = rgb[:, :, 1]
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    g_clahe = clahe.apply(green)

    # Fill outside-FOV pixels with nearest interior intensity to prevent aperture-rim derivatives
    _, nearest_idx = distance_transform_edt(~fov_raw, return_indices=True)
    g_filled = g_clahe[nearest_idx[0], nearest_idx[1]].astype(np.float64) / 255.0

    # Mild pre-smoothing to suppress sensor grain while preserving capillary ridges
    scale_factor = max(0.5, fov_diameter_px / 512.0)
    sigmas = [s * scale_factor for s in (1.2, 1.8, 2.6, 3.6, 4.8)]
    beta = 0.5

    vesselness = np.zeros_like(g_filled, dtype=np.float64)
    for sigma in sigmas:
        # Scale-normalized 2nd Gaussian derivatives
        hxx = gaussian_filter(g_filled, sigma=sigma, order=(0, 2)) * (sigma**2)
        hyy = gaussian_filter(g_filled, sigma=sigma, order=(2, 0)) * (sigma**2)
        hxy = gaussian_filter(g_filled, sigma=sigma, order=(1, 1)) * (sigma**2)

        # Analytic eigenvalues of 2x2 symmetric Hessian
        tmp = np.sqrt((hxx - hyy) ** 2 + 4.0 * (hxy**2))
        e1 = 0.5 * (hxx + hyy + tmp)
        e2 = 0.5 * (hxx + hyy - tmp)

        # Order so |lambda1| <= |lambda2|
        swap = np.abs(e1) > np.abs(e2)
        lam1 = np.where(swap, e2, e1)
        lam2 = np.where(swap, e1, e2)

        # Dark vessels on bright background correspond to positive principal curvature (lam2 > 0)
        dark_ridge = lam2 > 0.0
        rb = np.abs(lam1) / (np.abs(lam2) + 1e-10)
        s_norm = np.sqrt(lam1**2 + lam2**2)

        # Adaptive structureness scale c based on 95th percentile inside FOV
        s_fov = s_norm[fov_interior & dark_ridge]
        c_val = float(np.percentile(s_fov, 95)) * 0.5 if s_fov.size > 0 else 0.05
        c_val = max(c_val, 1e-4)

        v = np.exp(-(rb**2) / (2.0 * beta**2)) * (1.0 - np.exp(-(s_norm**2) / (2.0 * c_val**2)))
        v = np.where(dark_ridge, v, 0.0)
        vesselness = np.maximum(vesselness, v)

    vesselness = np.where(fov_interior, vesselness, 0.0)

    # Hysteresis thresholding anchored to Otsu on positive FOV vesselness responses
    pos_vals = vesselness[fov_interior & (vesselness > 0.01)]
    if pos_vals.size < 50:
        return np.zeros_like(fov_interior, dtype=bool), g_clahe

    v_u8 = np.clip(vesselness * 255.0, 0, 255).astype(np.uint8)
    otsu_val, _ = cv2.threshold(v_u8[fov_interior], 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    high_thr = max(0.14, float(otsu_val) / 255.0)
    low_thr = max(0.06, high_thr * 0.45)

    strong = (vesselness >= high_thr) & fov_interior
    weak = (vesselness >= low_thr) & fov_interior

    # Keep weak components that connect to at least one strong vessel pixel
    num_w, labels_w = cv2.connectedComponents(weak.astype(np.uint8), connectivity=8)
    strong_labels = set(np.unique(labels_w[strong])) - {0}
    hyst_mask = np.isin(labels_w, list(strong_labels))

    # Close tiny 1-pixel micro-gaps along vessels then remove stray speckles
    close_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    closed = cv2.morphologyEx(hyst_mask.astype(np.uint8), cv2.MORPH_CLOSE, close_k) > 0
    cleaned = remove_small_components(closed & fov_interior, min_component_px=min_component_px)
    return cleaned, g_clahe


# ---------------------------------------------------------------------------
# 2. Optional SegFormer-B0 (FGADR) Dark-Lesion Exclusion (MA & HE)
# ---------------------------------------------------------------------------


def _bilinear_resize_align_corners_false(grid: np.ndarray, out_h: int, out_w: int) -> np.ndarray:
    """Matches PyTorch F.interpolate(..., mode='bilinear', align_corners=False) & vision.rs."""
    in_h, in_w = grid.shape
    y_pos = np.clip((np.arange(out_h, dtype=np.float32) + 0.5) * (in_h / out_h) - 0.5, 0.0, in_h - 1.0)
    x_pos = np.clip((np.arange(out_w, dtype=np.float32) + 0.5) * (in_w / out_w) - 0.5, 0.0, in_w - 1.0)

    y0 = np.floor(y_pos).astype(np.int32)
    y1 = np.minimum(y0 + 1, in_h - 1)
    fy = (y_pos - y0)[:, None]

    x0 = np.floor(x_pos).astype(np.int32)
    x1 = np.minimum(x0 + 1, in_w - 1)
    fx = (x_pos - x0)[None, :]

    top = grid[y0[:, None], x0[None, :]] * (1.0 - fx) + grid[y0[:, None], x1[None, :]] * fx
    bot = grid[y1[:, None], x0[None, :]] * (1.0 - fx) + grid[y1[:, None], x1[None, :]] * fx
    return top * (1.0 - fy) + bot * fy


class SegFormerLesionExtractor:
    """
    Runs CardioVisionAI's existing FGADR SegFormer-B0 model (read-only Core ML
    `segformer.mlpackage` preferred; falls back to PyTorch checkpoint if present)
    to produce per-class lesion masks [EX, SE, MA, HE] for dark-lesion subtraction.
    """

    def __init__(
        self,
        mlpackage_path: Path = ML_SERVICE_RS_MODELS / "segformer.mlpackage",
        calibration_path: Path = ML_SERVICE_RS_MODELS / "validation_threshold_audit.json",
    ):
        if not calibration_path.exists():
            calibration_path = DEFAULT_FGADR_DIR / "validation_threshold_audit.json"
        if not calibration_path.exists():
            raise FileNotFoundError(f"SegFormer calibration file not found at {calibration_path}")

        calibration = json.loads(calibration_path.read_text())
        self.thresholds = {
            cls_name: float(calibration["classes"][cls_name]["best_validation_threshold"])
            for cls_name in SEGFORMER_CLASSES
        }

        if mlpackage_path.exists():
            import coremltools as ct

            self.backend = "coreml"
            self.model = ct.models.MLModel(str(mlpackage_path))
            self.model_path = mlpackage_path
        else:
            ckpt_path = DEFAULT_FGADR_DIR / "best_primary.pt"
            if not ckpt_path.exists():
                raise FileNotFoundError(
                    f"Neither Core ML model ({mlpackage_path}) nor PyTorch checkpoint ({ckpt_path}) found."
                )
            import torch
            from transformers import SegformerConfig, SegformerForSemanticSegmentation

            if DEFAULT_HF_DIR.exists():
                os.environ["HF_HOME"] = str(DEFAULT_HF_DIR)
                os.environ["TRANSFORMERS_OFFLINE"] = "1"
                os.environ["HF_HUB_OFFLINE"] = "1"

            cfg = SegformerConfig.from_pretrained("nvidia/segformer-b0-finetuned-ade-512-512", local_files_only=True)
            cfg.num_labels = 4
            cfg.id2label = {0: "EX", 1: "SE", 2: "MA", 3: "HE"}
            cfg.label2id = {"EX": 0, "SE": 1, "MA": 2, "HE": 3}
            model = SegformerForSemanticSegmentation(cfg)
            ckpt = torch.load(ckpt_path, map_location="cpu")
            model.load_state_dict(ckpt["model_state"])
            self.device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
            model.to(self.device).eval()
            self.backend = "pytorch"
            self.model = model
            self.model_path = ckpt_path

    def predict_masks(self, pil_image: Image.Image) -> Dict[str, np.ndarray]:
        rgb = pil_image.convert("RGB")
        resized = rgb.resize((640, 640), Image.LANCZOS)
        arr = np.asarray(resized, dtype=np.float32) / 255.0
        arr = (arr - np.array([0.485, 0.456, 0.406], dtype=np.float32)) / np.array(
            [0.229, 0.224, 0.225], dtype=np.float32
        )
        nchw = np.transpose(arr, (2, 0, 1))[None, :, :, :].astype(np.float32)

        if self.backend == "coreml":
            out = self.model.predict({"image": nchw})
            logits = np.asarray(out["logits"], dtype=np.float32)[0]  # [4, 160, 160]
        else:
            import torch

            with torch.no_grad():
                logits = self.model(torch.from_numpy(nchw).to(self.device)).logits[0].cpu().numpy()

        masks: Dict[str, np.ndarray] = {}
        for idx, cls_name in enumerate(SEGFORMER_CLASSES):
            up = _bilinear_resize_align_corners_false(logits[idx], pil_image.height, pil_image.width)
            probs = 1.0 / (1.0 + np.exp(-np.clip(up, -30.0, 30.0)))
            masks[cls_name] = probs >= self.thresholds[cls_name]
        return masks


# ---------------------------------------------------------------------------
# 3. Vectorized Zhang-Suen Skeletonization + Rutovitz Crossing Number
# ---------------------------------------------------------------------------


def zhang_suen_skeletonize(binary_mask: np.ndarray) -> np.ndarray:
    """Topology-preserving 1-pixel-wide skeletonization (Zhang & Suen, 1984)."""
    img = np.pad(binary_mask.astype(np.uint8), 1, mode="constant", constant_values=0)

    def _iteration(grid: np.ndarray, step: int) -> Tuple[np.ndarray, int]:
        p2 = grid[0:-2, 1:-1]
        p3 = grid[0:-2, 2:]
        p4 = grid[1:-1, 2:]
        p5 = grid[2:, 2:]
        p6 = grid[2:, 1:-1]
        p7 = grid[2:, 0:-2]
        p8 = grid[1:-1, 0:-2]
        p9 = grid[0:-2, 0:-2]
        center = grid[1:-1, 1:-1]

        neighbors = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9
        transitions = (
            ((p2 == 0) & (p3 == 1)).astype(np.uint8)
            + ((p3 == 0) & (p4 == 1)).astype(np.uint8)
            + ((p4 == 0) & (p5 == 1)).astype(np.uint8)
            + ((p5 == 0) & (p6 == 1)).astype(np.uint8)
            + ((p6 == 0) & (p7 == 1)).astype(np.uint8)
            + ((p7 == 0) & (p8 == 1)).astype(np.uint8)
            + ((p8 == 0) & (p9 == 1)).astype(np.uint8)
            + ((p9 == 0) & (p2 == 1)).astype(np.uint8)
        )

        if step == 0:
            m1 = (p2 * p4 * p6) == 0
            m2 = (p4 * p6 * p8) == 0
        else:
            m1 = (p2 * p4 * p8) == 0
            m2 = (p2 * p6 * p8) == 0

        remove = (center == 1) & (neighbors >= 2) & (neighbors <= 6) & (transitions == 1) & m1 & m2
        removed_count = int(np.sum(remove))
        if removed_count > 0:
            grid[1:-1, 1:-1][remove] = 0
        return grid, removed_count

    while True:
        img, r1 = _iteration(img, 0)
        img, r2 = _iteration(img, 1)
        if r1 == 0 and r2 == 0:
            break

    return img[1:-1, 1:-1].astype(bool)


def rutovitz_crossing_number(skeleton: np.ndarray) -> np.ndarray:
    """
    Computes the 8-neighborhood Rutovitz Crossing Number:
      CN(p) = 0.5 * sum_{i=0..7} |P_i - P_{(i+1) mod 8}|
    - CN == 1: Endpoint
    - CN == 2: Interior ridge pixel (including diagonal L-corners!)
    - CN >= 3: True bifurcation / crossover junction
    """
    g = np.pad(skeleton.astype(np.int16), 1, mode="constant", constant_values=0)
    ring = [
        g[0:-2, 1:-1],  # p2 (N)
        g[0:-2, 2:],    # p3 (NE)
        g[1:-1, 2:],    # p4 (E)
        g[2:, 2:],      # p5 (SE)
        g[2:, 1:-1],    # p6 (S)
        g[2:, 0:-2],    # p7 (SW)
        g[1:-1, 0:-2],  # p8 (W)
        g[0:-2, 0:-2],  # p9 (NW)
    ]
    transitions = np.zeros_like(skeleton, dtype=np.int16)
    for i in range(8):
        transitions += np.abs(ring[i] - ring[(i + 1) % 8])
    cn = (transitions // 2) * skeleton.astype(np.int16)
    return cn


# ---------------------------------------------------------------------------
# 4. Biomarker Algorithms
# ---------------------------------------------------------------------------


def compute_box_counting_fd(binary_mask: np.ndarray) -> Dict[str, Any]:
    """Minkowski-Bouligand box-counting Fractal Dimension D0 across dyadic box sizes."""
    h, w = binary_mask.shape
    min_dim = min(h, w)
    max_exp = int(math.floor(math.log2(max(4, min_dim // 4))))
    sizes = [2**k for k in range(1, max_exp + 1) if 2**k >= 2]

    if len(sizes) < 3 or int(np.sum(binary_mask)) == 0:
        return {"fractal_dimension": None, "r_squared": None, "box_sizes_px": sizes, "box_counts": []}

    counts: List[int] = []
    valid_sizes: List[int] = []
    for s in sizes:
        pad_h = (s - (h % s)) % s
        pad_w = (s - (w % s)) % s
        padded = np.pad(binary_mask, ((0, pad_h), (0, pad_w)), mode="constant", constant_values=False)
        gh, gw = padded.shape[0] // s, padded.shape[1] // s
        blocks = padded.reshape(gh, s, gw, s)
        n_boxes = int(np.sum(np.any(blocks, axis=(1, 3))))
        if n_boxes > 0:
            valid_sizes.append(s)
            counts.append(n_boxes)

    if len(valid_sizes) < 3:
        return {"fractal_dimension": None, "r_squared": None, "box_sizes_px": valid_sizes, "box_counts": counts}

    x = np.log(1.0 / np.asarray(valid_sizes, dtype=np.float64))
    y = np.log(np.asarray(counts, dtype=np.float64))
    slope, intercept = np.polyfit(x, y, 1)
    y_pred = slope * x + intercept
    ss_res = float(np.sum((y - y_pred) ** 2))
    ss_tot = float(np.sum((y - np.mean(y)) ** 2))
    r2 = 1.0 - (ss_res / ss_tot) if ss_tot > 0 else 1.0

    return {
        "fractal_dimension": round(float(slope), 4),
        "r_squared": round(float(r2), 4),
        "box_sizes_px": valid_sizes,
        "box_counts": counts,
    }


def _trace_unbranched_path(coords: np.ndarray) -> Optional[List[Tuple[int, int]]]:
    """
    Extracts the longest endpoint-to-endpoint geodesic path along an unbranched
    8-connected skeleton component using 2-pass BFS (handles minor 2x2 corners cleanly).
    """
    coord_set = {(int(r), int(c)) for r, c in coords}
    adj: Dict[Tuple[int, int], List[Tuple[int, int]]] = {}
    for r, c in coord_set:
        nbrs = []
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                if dr == 0 and dc == 0:
                    continue
                pt = (r + dr, c + dc)
                if pt in coord_set:
                    nbrs.append(pt)
        adj[(r, c)] = nbrs

    if len(coord_set) < 3:
        return None

    # Use Dijkstra/BFS weighted by Euclidean step length (1 vs sqrt(2)) so paths don't zig-zag on L-corners
    def farthest_node(start: Tuple[int, int]) -> Tuple[Tuple[int, int], Dict[Tuple[int, int], Optional[Tuple[int, int]]]]:
        import heapq

        dist: Dict[Tuple[int, int], float] = {start: 0.0}
        parent: Dict[Tuple[int, int], Optional[Tuple[int, int]]] = {start: None}
        pq: List[Tuple[float, Tuple[int, int]]] = [(0.0, start)]
        farthest = start
        max_d = 0.0
        while pq:
            d, cur = heapq.heappop(pq)
            if d > dist[cur]:
                continue
            if d > max_d:
                max_d = d
                farthest = cur
            for nxt in adj[cur]:
                step = 1.41421356237 if (nxt[0] != cur[0] and nxt[1] != cur[1]) else 1.0
                nd = d + step
                if nd < dist.get(nxt, float("inf")):
                    dist[nxt] = nd
                    parent[nxt] = cur
                    heapq.heappush(pq, (nd, nxt))
        return farthest, parent

    seed = next(iter(coord_set))
    far_a, _ = farthest_node(seed)
    far_b, parent_map = farthest_node(far_a)

    # Reject closed rings where both ends are adjacent to each other
    if abs(far_a[0] - far_b[0]) <= 1 and abs(far_a[1] - far_b[1]) <= 1 and len(coord_set) > 6:
        return None

    path: List[Tuple[int, int]] = []
    cur: Optional[Tuple[int, int]] = far_b
    while cur is not None:
        path.append(cur)
        cur = parent_map[cur]
    path.reverse()
    return path


def compute_tortuosity_and_segments(
    skeleton: np.ndarray,
    min_arc_length_px: float = 15.0,
    min_chord_length_px: float = 5.0,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]], np.ndarray]:
    """
    Splits skeleton at true bifurcations (Rutovitz Crossing Number CN >= 3),
    traces unbranched vessel segments, and computes Distance Metric (Arc / Chord).
    """
    cn = rutovitz_crossing_number(skeleton)
    junction_mask = cn >= 3
    junction_zone = cv2.dilate(junction_mask.astype(np.uint8), np.ones((3, 3), dtype=np.uint8)) > 0
    segments_mask = skeleton & (~junction_zone)

    num_labels, labels = cv2.connectedComponents(segments_mask.astype(np.uint8), connectivity=8)

    segments: List[Dict[str, Any]] = []
    for label_id in range(1, num_labels):
        coords = np.argwhere(labels == label_id)
        if len(coords) < int(min_arc_length_px * 0.7):
            continue
        path = _trace_unbranched_path(coords)
        if not path or len(path) < 3:
            continue

        pts = np.asarray(path, dtype=np.float64)
        diffs = np.diff(pts, axis=0)
        arc_len = float(np.sum(np.hypot(diffs[:, 0], diffs[:, 1])))
        chord_len = float(np.hypot(pts[-1, 0] - pts[0, 0], pts[-1, 1] - pts[0, 1]))
        if arc_len < min_arc_length_px or chord_len < min_chord_length_px:
            continue

        dm = arc_len / chord_len
        if dm > 5.0:
            continue
        segments.append(
            {
                "arc_length_px": round(arc_len, 2),
                "chord_length_px": round(chord_len, 2),
                "distance_metric": round(dm, 4),
                "path": path,
            }
        )

    # Count distinct bifurcation clusters rather than raw junction pixels
    n_junction_clusters, _ = cv2.connectedComponents(junction_zone.astype(np.uint8), connectivity=8)
    n_junctions = max(0, n_junction_clusters - 1)

    if not segments:
        summary = {
            "length_weighted_mean_dm": None,
            "mean_dm": None,
            "median_dm": None,
            "p90_dm": None,
            "valid_segment_count": 0,
            "bifurcation_count": n_junctions,
            "min_arc_length_px": min_arc_length_px,
        }
        return summary, [], junction_mask

    dms = np.array([s["distance_metric"] for s in segments], dtype=np.float64)
    arcs = np.array([s["arc_length_px"] for s in segments], dtype=np.float64)
    weighted_mean = float(np.sum(dms * arcs) / np.sum(arcs))

    summary = {
        "length_weighted_mean_dm": round(weighted_mean, 4),
        "mean_dm": round(float(np.mean(dms)), 4),
        "median_dm": round(float(np.median(dms)), 4),
        "p90_dm": round(float(np.percentile(dms, 90)), 4),
        "valid_segment_count": len(segments),
        "bifurcation_count": n_junctions,
        "min_arc_length_px": min_arc_length_px,
    }
    return summary, segments, junction_mask


def compute_vessel_caliber(
    vessel_mask: np.ndarray,
    skeleton: np.ndarray,
    junction_mask: np.ndarray,
    fov_diameter_px: float,
) -> Tuple[Dict[str, Any], np.ndarray]:
    """
    Computes vessel width (caliber) as 2 * Euclidean Distance Transform sampled
    strictly on non-junction skeleton centerline pixels.
    """
    edt = distance_transform_edt(vessel_mask)
    diameter_map = np.zeros_like(edt, dtype=np.float32)

    junction_dilated = cv2.dilate(junction_mask.astype(np.uint8), np.ones((5, 5), dtype=np.uint8)) > 0
    sample_mask = skeleton & (~junction_dilated)
    if int(np.sum(sample_mask)) < 10:
        sample_mask = skeleton

    diameters = (2.0 * edt[sample_mask]).astype(np.float64)
    diameter_map[skeleton] = (2.0 * edt[skeleton]).astype(np.float32)

    if diameters.size == 0:
        return (
            {
                "mean_caliber_px": None,
                "median_caliber_px": None,
                "std_caliber_px": None,
                "p90_caliber_px": None,
                "mean_caliber_pct_fov_diameter": None,
                "sampled_centerline_pixels": 0,
                "units_note": "Uncalibrated pixel units (no optic disc diameter or micron/pixel metadata).",
            },
            diameter_map,
        )

    mean_px = float(np.mean(diameters))
    return (
        {
            "mean_caliber_px": round(mean_px, 3),
            "median_caliber_px": round(float(np.median(diameters)), 3),
            "std_caliber_px": round(float(np.std(diameters)), 3),
            "p90_caliber_px": round(float(np.percentile(diameters, 90)), 3),
            "mean_caliber_pct_fov_diameter": round((mean_px / max(1.0, fov_diameter_px)) * 100.0, 4),
            "sampled_centerline_pixels": int(diameters.size),
            "units_note": "Pixel units & % of FOV diameter; absolute microns require optic-disc or camera calibration.",
        },
        diameter_map,
    )


# ---------------------------------------------------------------------------
# 5. Physician-Review Visual Overlay (2x2 Panel)
# ---------------------------------------------------------------------------


def render_physician_overlay(
    out_path: Path,
    rgb: np.ndarray,
    g_clahe: np.ndarray,
    fov_mask: np.ndarray,
    vessel_mask: np.ndarray,
    excluded_lesion_mask: np.ndarray,
    skeleton: np.ndarray,
    junction_mask: np.ndarray,
    segments: List[Dict[str, Any]],
    diameter_map: np.ndarray,
    report: Dict[str, Any],
) -> None:
    """Renders a 2x2 diagnostic review panel for clinical inspection."""
    fig, axes = plt.subplots(2, 2, figsize=(13, 12), dpi=150, facecolor="#0f172a")
    fig.subplots_adjust(left=0.03, right=0.97, top=0.90, bottom=0.04, wspace=0.08, hspace=0.14)

    bm = report["biomarkers"]
    prov = report["provenance"]
    source_label = prov["mask_source"].upper().replace("_", " ")
    if not prov["trained_vessel_model"]:
        source_label += " (CLASSICAL — NOT A TRAINED VESSEL MODEL)"

    fig.suptitle(
        f"Retinal Vascular Biomarkers Prototype — {Path(report['source_image']['path']).name}\n{source_label}",
        color="#f8fafc",
        fontsize=12.5,
        fontweight="bold",
        y=0.965,
    )

    # Panel 1: Original Fundus + FOV Contour + Excluded Dark Lesions
    ax0 = axes[0, 0]
    p1 = rgb.copy()
    fov_contours, _ = cv2.findContours(fov_mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(p1, fov_contours, -1, (0, 229, 255), 2)
    if np.any(excluded_lesion_mask):
        les_contours, _ = cv2.findContours(
            excluded_lesion_mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
        )
        cv2.drawContours(p1, les_contours, -1, (255, 0, 255), 2)
    ax0.imshow(p1)
    excl_px = prov["segformer_dark_lesion_exclusion"]["excluded_vessel_overlap_pixels"]
    ax0.set_title(
        f"1. Fundus + Eroded FOV (cyan) | Excluded MA/HE: {excl_px} px (magenta)",
        color="#e2e8f0",
        fontsize=10,
    )
    ax0.axis("off")

    # Panel 2: Vessel Mask Overlay on Enhanced Green Channel
    ax1 = axes[0, 1]
    p2 = np.stack([g_clahe, g_clahe, g_clahe], axis=-1)
    p2[vessel_mask] = (p2[vessel_mask].astype(np.float32) * 0.30 + np.array([255, 65, 65]) * 0.70).astype(np.uint8)
    if np.any(excluded_lesion_mask):
        p2[excluded_lesion_mask] = (
            p2[excluded_lesion_mask].astype(np.float32) * 0.25 + np.array([235, 60, 255]) * 0.75
        ).astype(np.uint8)
    ax1.imshow(p2)
    vad_pct = bm["vessel_area_density"]["percent"]
    ax1.set_title(f"2. Vessel Mask (red) | VAD = {vad_pct:.2f}% of FOV", color="#e2e8f0", fontsize=10)
    ax1.axis("off")

    # Panel 3: Skeleton Colored by Segment Tortuosity (Distance Metric)
    ax2 = axes[1, 0]
    p3 = (rgb.astype(np.float32) * 0.30).astype(np.uint8)
    skel_dil = cv2.dilate(skeleton.astype(np.uint8), np.ones((2, 2), dtype=np.uint8)) > 0
    p3[skel_dil] = (95, 110, 130)
    cmap = matplotlib.colormaps["turbo"]
    for seg in segments:
        norm_dm = np.clip((seg["distance_metric"] - 1.0) / 0.25, 0.0, 1.0)
        r_c, g_c, b_c, _ = cmap(float(norm_dm))
        color = (int(r_c * 255), int(g_c * 255), int(b_c * 255))
        for r, c in seg["path"]:
            cv2.circle(p3, (c, r), 1, color, -1)
    # Mark true bifurcation clusters cleanly
    j_pts = np.argwhere(junction_mask)
    for r, c in j_pts:
        cv2.circle(p3, (int(c), int(r)), 2, (255, 255, 255), -1)
    ax2.imshow(p3)
    wt_dm = bm["vessel_tortuosity"]["length_weighted_mean_dm"]
    n_seg = bm["vessel_tortuosity"]["valid_segment_count"]
    n_bif = bm["vessel_tortuosity"]["bifurcation_count"]
    wt_str = f"{wt_dm:.4f}" if wt_dm is not None else "N/A"
    ax2.set_title(
        f"3. Tortuosity (blue=1.0 -> red>=1.25) | W-DM={wt_str} ({n_seg} segs, {n_bif} bifs)",
        color="#e2e8f0",
        fontsize=10,
    )
    ax2.axis("off")

    # Panel 4: Caliber Heatmap + Quantitative Summary Card
    ax3 = axes[1, 1]
    p4 = (rgb.astype(np.float32) * 0.28).astype(np.uint8)
    max_cal = max(6.0, float(np.percentile(diameter_map[skeleton], 95)) if np.any(skeleton) else 6.0)
    plasma = matplotlib.colormaps["plasma"]
    skel_coords = np.argwhere(skeleton)
    for r, c in skel_coords:
        val = np.clip(float(diameter_map[r, c]) / max_cal, 0.0, 1.0)
        rc, gc, bc, _ = plasma(val)
        cv2.circle(p4, (int(c), int(r)), 1, (int(rc * 255), int(gc * 255), int(bc * 255)), -1)
    ax3.imshow(p4)
    cal = bm["vessel_caliber"]
    fd_s = bm["fractal_dimension_skeleton"]
    summary_lines = [
        f"VAD (Area Density):   {bm['vessel_area_density']['percent']:.2f}%",
        f"VLD (Length Density): {bm['vessel_length_density']['ratio']:.4f}",
        f"Fractal Dim (D0):     {fd_s['fractal_dimension']} (R²={fd_s['r_squared']})",
        f"Tortuosity (W-DM):    {wt_str} [med={bm['vessel_tortuosity']['median_dm']}]",
        f"Mean Caliber:         {cal['mean_caliber_px']} px ({cal['mean_caliber_pct_fov_diameter']}% FOV)",
        f"AVR (A/V Ratio):      UNAVAILABLE (no A/V model)",
    ]
    ax3.text(
        0.02,
        0.98,
        "\n".join(summary_lines),
        transform=ax3.transAxes,
        va="top",
        ha="left",
        fontsize=8.5,
        family="monospace",
        color="#f8fafc",
        bbox=dict(boxstyle="round,pad=0.45", facecolor="#0f172a", edgecolor="#38bdf8", alpha=0.88),
    )
    ax3.set_title("4. Local Vessel Caliber Heatmap (2*EDT) + Metrics", color="#e2e8f0", fontsize=10)
    ax3.axis("off")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=150, facecolor=fig.get_facecolor())
    plt.close(fig)


# ---------------------------------------------------------------------------
# 6. End-to-End Image Analysis Orchestrator
# ---------------------------------------------------------------------------


def analyze_image(
    image_path: Path,
    out_dir: Path,
    mask_mode: str = "frangi",
    vessel_mask_path: Optional[Path] = None,
    segformer_extractor: Optional[SegFormerLesionExtractor] = None,
    min_component_px: int = 24,
    min_arc_length_px: float = 15.0,
) -> Dict[str, Any]:
    pil_img = Image.open(image_path).convert("RGB")
    rgb = np.asarray(pil_img, dtype=np.uint8)
    img_sha = hashlib.sha256(rgb.tobytes()).hexdigest()

    fov_raw, fov_interior, fov_meta = compute_fov_mask(rgb)

    if vessel_mask_path is not None:
        ext_mask = np.asarray(Image.open(vessel_mask_path).convert("L"))
        if ext_mask.shape != fov_interior.shape:
            ext_mask = cv2.resize(ext_mask, (rgb.shape[1], rgb.shape[0]), interpolation=cv2.INTER_NEAREST)
        vessel_mask_raw = remove_small_components((ext_mask > 127) & fov_interior, min_component_px=min_component_px)
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        g_clahe = clahe.apply(rgb[:, :, 1])
        mask_source = "external_vessel_mask"
        trained_vessel_model = True
    elif mask_mode == "blackhat-parity":
        vessel_mask_raw, g_clahe = extract_blackhat_parity_mask(
            rgb, fov_interior, min_component_px=min_component_px
        )
        mask_source = "classical_blackhat15_parity"
        trained_vessel_model = False
    else:
        vessel_mask_raw, g_clahe = extract_frangi_vessel_mask(
            rgb,
            fov_raw,
            fov_interior,
            fov_meta["fov_equivalent_diameter_px"],
            min_component_px=min_component_px,
        )
        mask_source = "classical_multiscale_frangi_hessian"
        trained_vessel_model = False

    excluded_lesion_mask = np.zeros_like(fov_interior, dtype=bool)
    segformer_info: Dict[str, Any] = {
        "enabled": False,
        "excluded_classes": [],
        "excluded_vessel_overlap_pixels": 0,
        "lesion_pixels_by_class": {},
    }
    if segformer_extractor is not None:
        lesion_masks = segformer_extractor.predict_masks(pil_img)
        dark_union = np.zeros_like(fov_interior, dtype=bool)
        for cls_name in DARK_LESION_CLASSES:
            dark_union |= lesion_masks[cls_name]
        excluded_lesion_mask = vessel_mask_raw & dark_union
        vessel_mask = remove_small_components(vessel_mask_raw & (~dark_union), min_component_px=min_component_px)
        segformer_info = {
            "enabled": True,
            "backend": segformer_extractor.backend,
            "model": "SegFormer-B0 (FGADR)",
            "model_path": str(segformer_extractor.model_path),
            "model_classes": SEGFORMER_CLASSES,
            "excluded_classes": list(DARK_LESION_CLASSES),
            "excluded_vessel_overlap_pixels": int(np.sum(excluded_lesion_mask)),
            "lesion_pixels_by_class": {k: int(np.sum(v)) for k, v in lesion_masks.items()},
        }
    else:
        vessel_mask = vessel_mask_raw

    skeleton = zhang_suen_skeletonize(vessel_mask)

    fov_pixels = max(1, fov_meta["eroded_fov_pixels"])
    vessel_pixels = int(np.sum(vessel_mask))
    skeleton_pixels = int(np.sum(skeleton))
    vad = vessel_pixels / fov_pixels
    vld = skeleton_pixels / fov_pixels

    fd_skeleton = compute_box_counting_fd(skeleton)
    fd_mask = compute_box_counting_fd(vessel_mask)
    tortuosity, segments, junction_mask = compute_tortuosity_and_segments(
        skeleton, min_arc_length_px=min_arc_length_px
    )
    caliber, diameter_map = compute_vessel_caliber(
        vessel_mask, skeleton, junction_mask, fov_meta["fov_equivalent_diameter_px"]
    )

    stem = image_path.stem
    json_path = out_dir / f"{stem}_biomarkers.json"
    overlay_path = out_dir / f"{stem}_biomarkers_overlay.png"

    report: Dict[str, Any] = {
        "schema_version": "0.1.0-prototype",
        "scope": "Research-only retinal vascular morphometry prototype; not a calibrated clinical risk score.",
        "source_image": {
            "path": str(image_path),
            "sha256_rgb_bytes": img_sha,
            **fov_meta,
        },
        "provenance": {
            "mask_source": mask_source,
            "trained_vessel_model": trained_vessel_model,
            "segformer_role": "FGADR 4-class retinal lesion segmentation [EX, SE, MA, HE] (not vessels)",
            "segformer_dark_lesion_exclusion": segformer_info,
            "skeletonization": "Zhang-Suen (1984) thinning + Rutovitz Crossing Number (CN >= 3) bifurcation split",
        },
        "biomarkers": {
            "vessel_area_density": {
                "ratio": round(vad, 5),
                "percent": round(vad * 100.0, 3),
                "vessel_pixels_in_fov": vessel_pixels,
                "fov_pixels": fov_pixels,
            },
            "vessel_length_density": {
                "ratio": round(vld, 5),
                "skeleton_pixels_in_fov": skeleton_pixels,
                "length_to_fov_diameter_ratio": round(
                    skeleton_pixels / max(1.0, fov_meta["fov_equivalent_diameter_px"]), 3
                ),
            },
            "fractal_dimension_skeleton": fd_skeleton,
            "fractal_dimension_vessel_mask": fd_mask,
            "vessel_tortuosity": tortuosity,
            "vessel_caliber": caliber,
            "avr": {
                "status": "UNAVAILABLE",
                "value": None,
                "reason": (
                    "No Artery/Vein (A/V) segmentation model exists in CardioVisionAI. "
                    "SegFormer-B0 (FGADR) outputs 4 lesion masks [EX, SE, MA, HE], and "
                    "vessel extraction is single-channel classical image processing."
                ),
            },
        },
        "artifacts": {
            "json_path": str(json_path),
            "overlay_path": str(overlay_path),
        },
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    json_path.write_text(json.dumps(report, indent=2) + "\n")
    render_physician_overlay(
        out_path=overlay_path,
        rgb=rgb,
        g_clahe=g_clahe,
        fov_mask=fov_interior,
        vessel_mask=vessel_mask,
        excluded_lesion_mask=excluded_lesion_mask,
        skeleton=skeleton,
        junction_mask=junction_mask,
        segments=segments,
        diameter_map=diameter_map,
        report=report,
    )
    return report


def collect_images(input_path: Path) -> List[Path]:
    if input_path.is_file():
        return [input_path]
    exts = {".jpg", ".jpeg", ".png", ".tif", ".tiff", ".bmp"}
    candidates = sorted(p for p in input_path.iterdir() if p.is_file() and p.suffix.lower() in exts)
    valid: List[Path] = []
    for p in candidates:
        try:
            with Image.open(p) as im:
                im.verify()
            valid.append(p)
        except Exception:
            print(f"[skip] unreadable image: {p}", file=sys.stderr)
    return valid


def main() -> int:
    parser = argparse.ArgumentParser(description="Compute retinal vascular biomarkers prototype.")
    parser.add_argument(
        "--input",
        type=Path,
        default=REPO_ROOT / "test_imgs",
        help="Input retinal image file or directory (default: test_imgs/)",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path(__file__).resolve().parent / "outputs",
        help="Output directory for JSON reports and physician review PNG overlays",
    )
    parser.add_argument(
        "--mask-mode",
        choices=("frangi", "blackhat-parity"),
        default="frangi",
        help="Classical vessel mask generator when --vessel-mask is omitted (default: frangi)",
    )
    parser.add_argument(
        "--vessel-mask",
        type=Path,
        default=None,
        help="Optional precomputed binary vessel mask (only valid when --input is a single file)",
    )
    parser.add_argument(
        "--exclude-segformer-lesions",
        action="store_true",
        help="Run read-only Core ML/PyTorch FGADR SegFormer-B0 to subtract MA & HE dark lesions",
    )
    parser.add_argument("--min-component-px", type=int, default=24)
    parser.add_argument("--min-arc-length-px", type=float, default=15.0)
    args = parser.parse_args()

    images = collect_images(args.input)
    if not images:
        print(f"No readable images found at {args.input}", file=sys.stderr)
        return 1
    if args.vessel_mask is not None and len(images) > 1:
        print("--vessel-mask can only be used with a single input image", file=sys.stderr)
        return 2

    extractor: Optional[SegFormerLesionExtractor] = None
    if args.exclude_segformer_lesions:
        extractor = SegFormerLesionExtractor()

    for img_path in images:
        rep = analyze_image(
            image_path=img_path,
            out_dir=args.out_dir,
            mask_mode=args.mask_mode,
            vessel_mask_path=args.vessel_mask,
            segformer_extractor=extractor,
            min_component_px=args.min_component_px,
            min_arc_length_px=args.min_arc_length_px,
        )
        bm = rep["biomarkers"]
        print(
            f"[ok] {img_path.name:28s} | "
            f"VAD={bm['vessel_area_density']['percent']:5.2f}% | "
            f"D0={bm['fractal_dimension_skeleton']['fractal_dimension']} "
            f"(R2={bm['fractal_dimension_skeleton']['r_squared']}) | "
            f"W-DM={bm['vessel_tortuosity']['length_weighted_mean_dm']} "
            f"({bm['vessel_tortuosity']['valid_segment_count']} segs, "
            f"{bm['vessel_tortuosity']['bifurcation_count']} bifs) | "
            f"Caliber={bm['vessel_caliber']['mean_caliber_px']}px "
            f"({bm['vessel_caliber']['mean_caliber_pct_fov_diameter']}% FOV) | "
            f"ExclMA/HE={rep['provenance']['segformer_dark_lesion_exclusion']['excluded_vessel_overlap_pixels']}px"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
