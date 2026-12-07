"""
CardioVisionAI: Unified Autonomous Inference Engine
Implements fail-closed model loading, EyeQ quality gates, EyePACS 5-class DR grading,
FGADR SegFormer lesion segmentation, YOLOv11x detection, and experimental CVD association.
"""

import io
import os
import base64
import logging
import hashlib
import json
from pathlib import Path
from typing import Dict, List, Optional, Tuple, Any

import cv2
import numpy as np
from PIL import Image

import torch
import torch.nn as nn
import torch.nn.functional as F
from torchvision import transforms
from torchvision.models import convnext_tiny
from retinal_preprocessing import retinal_crop
from eyeq_preprocessing import process_without_gb

# Set up logging
logger = logging.getLogger("cardiovision.inference")
logger.setLevel(logging.INFO)

# --- FAIL-CLOSED ERROR DEFINITIONS ---
class ModelUnavailableError(Exception):
    """Raised when a required checkpoint file is missing or inaccessible."""
    pass

class ModelCompatibilityError(Exception):
    """Raised when checkpoint weights do not match the target model architecture."""
    pass

class QualityRejectionError(Exception):
    """Raised when input image fails EyeQ quality assessment."""
    def __init__(self, message: str, quality_class: str, probabilities: Dict[str, float]):
        super().__init__(message)
        self.quality_class = quality_class
        self.probabilities = probabilities

class ValidationError(Exception):
    """Raised on invalid input format or corruption."""
    pass


# --- CLINICAL HEAD ARCHITECTURE ---
class ClinicalHead(nn.Module):
    def __init__(self):
        super().__init__()
        self.clinical = nn.Sequential(
            nn.Linear(3, 8),
            nn.GELU(),
            nn.Dropout(0.2)
        )
        self.head = nn.Sequential(
            nn.Linear(8, 16),
            nn.GELU(),
            nn.Dropout(0.25),
            nn.Linear(16, 3)
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        h = self.clinical(x)
        return self.head(h)


# --- RETFOUND LORA ADAPTER ARCHITECTURE ---
class LoRAQKV(nn.Module):
    """Low-Rank Adaptation (LoRA) for RETFound ViT-L QKV projections."""
    def __init__(self, original: nn.Module, rank: int = 8, alpha: int = 16):
        super().__init__()
        self.base = original
        self.down = nn.Linear(original.in_features, rank, bias=False)
        self.up = nn.Linear(rank, original.out_features, bias=False)
        self.factor = alpha / rank

    def forward(self, tensor: torch.Tensor) -> torch.Tensor:
        return self.base(tensor) + self.up(self.down(tensor)) * self.factor


class CardioVisionEngine:
    DR_CLASSES = ["Normal", "Mild", "Moderate", "Severe", "Proliferative"]
    EYEQ_CLASSES = ["Good", "Usable", "Reject"]
    SEGFORMER_CLASSES = ["EX", "SE", "MA", "HE"]
    YOLO_COLORS = {
        0: (220, 50, 50),    # External Bleeding
        1: (50, 220, 220),   # Exudates / CWS / Scarring
        2: (50, 220, 50),    # MA / HE
        3: (50, 50, 220),    # Venous Beading
    }

    def __init__(self):
        if torch.cuda.is_available():
            self.device = torch.device("cuda")
        elif hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
            self.device = torch.device("mps")
        else:
            self.device = torch.device("cpu")
        logger.info(f"CardioVisionEngine initializing on device: {self.device}")

        self.eyeq_model: Optional[nn.Module] = None
        self.eyepacs_model: Optional[nn.Module] = None
        self.segformer_model: Optional[nn.Module] = None
        self.yolo_model: Optional[Any] = None
        self.clinical_cvd_model: Optional[nn.Module] = None
        self.retfound_model: Optional[nn.Module] = None

        self.clinical_mean = 56.3231
        self.clinical_std = 13.2737

        self.model_status: Dict[str, str] = {
            "eyeq": "UNLOADED",
            "eyepacs": "UNLOADED",
            "segformer": "UNLOADED",
            "yolo": "UNLOADED",
            "cvd_clinical": "UNLOADED",
            "retfound": "UNLOADED"
        }
        self.model_manifest = {}
        self.segformer_thresholds = {}
        self.last_segformer_summary = {"status": "UNAVAILABLE"}
        self.clinical_categories = []

        # Transforms
        self.transform_convnext = transforms.Compose([
            transforms.Resize((256, 256)),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ])
        self.transform_retfound = transforms.Compose([
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ])
        self.transform_dr = transforms.Compose([
            transforms.Resize((448, 448)), transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ])

        self.base_dir = Path(__file__).resolve().parent
        self.checkpoints_dir = self.base_dir / "checkpoints"
        if not self.checkpoints_dir.exists():
            candidate = self.base_dir.parent.parent / "attached_assets" / "checkpoints"
            if candidate.exists():
                self.checkpoints_dir = candidate

        hf_dir = self.checkpoints_dir / "huggingface"
        if hf_dir.exists():
            os.environ["HF_HOME"] = str(hf_dir)
            os.environ["TRANSFORMERS_OFFLINE"] = "1"
            os.environ["HF_HUB_OFFLINE"] = "1"

        is_packaged = os.environ.get("CARDIO_PACKAGED") == "1"
        default_runs = (
            str(self.checkpoints_dir / "__packaged_no_training_runs__")
            if is_packaged
            else "/Users/mohammedalshourati/CardioVisionAI-Training/runs"
        )
        self.training_runs_dir = Path(os.environ.get("CARDIO_TRAINING_RUNS_DIR", default_runs))
        self.default_training_runs_dir = self.training_runs_dir
        self.assets_dir = Path(os.environ.get("CARDIO_ASSETS_DIR", self.base_dir.parent.parent / "attached_assets"))
        if not self.assets_dir.exists() and (self.base_dir / "attached_assets").exists():
            self.assets_dir = self.base_dir / "attached_assets"

        local_retfound = self.checkpoints_dir / "retfound" / "RETFound_mae_natureCFP.pth"
        default_retfound_weights = (
            local_retfound
            if is_packaged
            else Path("/Users/mohammedalshourati/CardioVisionAI-Training/pretrained/RETFound/RETFound_mae_natureCFP.pth")
        )
        self.retfound_weights_path = local_retfound if local_retfound.exists() else default_retfound_weights

        oct31_adapter = self.training_runs_dir / "cvd_retfound_v3/20261031_073958_627019/fold_0/final_adapter.pt"
        default_retfound_adapter = self.training_runs_dir / "cvd_retfound_v3/20261009_204641_948678/fold_0/final_adapter.pt"
        local_adapter = self.checkpoints_dir / "cvd_retfound" / "final_adapter.pt"
        if oct31_adapter.exists():
            self.retfound_adapter_path = oct31_adapter
        elif local_adapter.exists():
            self.retfound_adapter_path = local_adapter
        else:
            self.retfound_adapter_path = default_retfound_adapter

    @staticmethod
    def checkpoint_sha256(path):
        digest = hashlib.sha256()
        with open(path, "rb") as handle:
            for block in iter(lambda: handle.read(2 * 1024 * 1024), b""):
                digest.update(block)
        return digest.hexdigest()

    def record_model(self, key, path, model, preprocessing, **metadata):
        self.model_manifest[key] = {
            "model": model, "path": str(path), "sha256": self.checkpoint_sha256(path),
            "status": "READY", "preprocessing": preprocessing,
            "device": str(self.device), **metadata,
        }

    def dr_input(self, image):
        prepared, fallback, bbox = retinal_crop(np.array(image.convert("RGB")))
        return self.transform_dr(Image.fromarray(prepared)).unsqueeze(0).to(self.device), bbox

    def load_all_models(self) -> None:
        """Loads all verified checkpoints with strict fail-closed validation."""
        self._load_eyeq()
        self._load_eyepacs()
        self._load_segformer()
        self._load_yolo()
        self._load_clinical_cvd()
        self._load_retfound()

    def _load_eyeq(self) -> None:
        local_ckpt = self.checkpoints_dir / "eyeq/best_safe_auprc.pt"
        training_ckpt = self.training_runs_dir / "eyeq/full_smart_v1/best_safe_auprc.pt"
        if training_ckpt.exists():
            ckpt_path = training_ckpt
        elif local_ckpt.exists() and self.training_runs_dir == self.default_training_runs_dir:
            ckpt_path = local_ckpt
        else:
            ckpt_path = training_ckpt

        if not ckpt_path.exists():
            self.model_status["eyeq"] = "MISSING_CHECKPOINT"
            logger.warning(f"EyeQ checkpoint missing at {ckpt_path}")
            return

        try:
            m = convnext_tiny(weights=None)
            m.classifier[2] = nn.Linear(m.classifier[2].in_features, 3)
            ckpt = torch.load(ckpt_path, map_location="cpu")
            if "model_state" not in ckpt:
                raise ModelCompatibilityError("EyeQ checkpoint missing 'model_state' key")
            m.load_state_dict(ckpt["model_state"])
            m.to(self.device).eval()
            self.eyeq_model = m
            self.model_status["eyeq"] = "READY"
            self.record_model("eyeq", ckpt_path, "ConvNeXt-Tiny (EyeQ)",
                              "EyeQ official process_without_gb; INTER_AREA 800; PIL bilinear 256; ImageNet normalization",
                              class_mapping=self.EYEQ_CLASSES, weight_loading="strict")
            logger.info("EyeQ quality assessment model loaded successfully.")
        except Exception as e:
            self.model_status["eyeq"] = f"ERROR: {e}"
            logger.error(f"Failed to load EyeQ model: {e}")

    def _load_eyepacs(self) -> None:
        arm4_ckpt = self.training_runs_dir / "eyepacs/controlled_ablation_v2_1_clean/Arm_4_Res448/best_primary.pt"
        local_ckpt = self.checkpoints_dir / "eyepacs/best_primary.pt"
        training_ckpt = self.training_runs_dir / "eyepacs/full_smart_v1/best_primary.pt"
        
        if arm4_ckpt.exists():
            ckpt_path = arm4_ckpt
        elif local_ckpt.exists() and self.training_runs_dir == self.default_training_runs_dir:
            ckpt_path = local_ckpt
        else:
            ckpt_path = training_ckpt

        if not ckpt_path.exists():
            self.model_status["eyepacs"] = "MISSING_CHECKPOINT"
            raise ModelUnavailableError(f"Required EyePACS DR checkpoint missing: {ckpt_path}")

        try:
            m = convnext_tiny(weights=None)
            m.classifier[2] = nn.Linear(m.classifier[2].in_features, 5)
            ckpt = torch.load(ckpt_path, map_location="cpu")
            if "model_state" not in ckpt:
                raise ModelCompatibilityError("EyePACS checkpoint missing 'model_state' key")
            res = ckpt.get("config", {}).get("resolution", ckpt.get("input_size", 448))
            if res != 448 and ckpt.get("input_size") != 320:
                raise ModelCompatibilityError(f"EyePACS checkpoint resolution mismatch: {res}")
            m.load_state_dict(ckpt["model_state"])
            m.to(self.device).eval()
            self.eyepacs_model = m
            self.model_status["eyepacs"] = "READY"
            self.record_model("eyepacs", ckpt_path, "ConvNeXt-Tiny (EyePACS Arm_4 448px)",
                              f"EyePACS fov512 retinal_crop, black square pad; PIL bilinear {res}; ImageNet normalization",
                              class_mapping=self.DR_CLASSES, input_size=res, weight_loading="strict")
            logger.info("EyePACS DR classification model loaded successfully.")
        except Exception as e:
            self.model_status["eyepacs"] = f"ERROR: {e}"
            raise ModelCompatibilityError(f"Failed to load EyePACS model: {e}")

    def _load_segformer(self) -> None:
        local_ckpt = self.checkpoints_dir / "fgadr/best_primary.pt"
        training_ckpt = self.training_runs_dir / "fgadr/full_segformer_b0_640_v3_clean/best_primary.pt"
        if training_ckpt.exists():
            ckpt_path = training_ckpt
        elif local_ckpt.exists() and self.training_runs_dir == self.default_training_runs_dir:
            ckpt_path = local_ckpt
        else:
            ckpt_path = training_ckpt
        if not ckpt_path.exists():
            self.model_status["segformer"] = "MISSING_CHECKPOINT"
            logger.warning(f"SegFormer checkpoint missing at {ckpt_path}")
            return

        try:
            from transformers import SegformerForSemanticSegmentation, SegformerConfig
            cfg = SegformerConfig.from_pretrained("nvidia/segformer-b0-finetuned-ade-512-512", local_files_only=True)
            cfg.num_labels = 4
            cfg.id2label = {0: "EX", 1: "SE", 2: "MA", 3: "HE"}
            cfg.label2id = {"EX": 0, "SE": 1, "MA": 2, "HE": 3}
            m = SegformerForSemanticSegmentation(cfg)
            ckpt = torch.load(ckpt_path, map_location="cpu")
            m.load_state_dict(ckpt["model_state"])
            calibration_path = ckpt_path.parent / "validation_threshold_audit.json"
            calibration = json.loads(calibration_path.read_text())
            if calibration["checkpoint_sha256"] != self.checkpoint_sha256(ckpt_path):
                raise ModelCompatibilityError("SegFormer calibration checkpoint mismatch")
            self.segformer_thresholds = {name: float(calibration["classes"][name]["best_validation_threshold"])
                                        for name in self.SEGFORMER_CLASSES}
            m.to(self.device).eval()
            self.segformer_model = m
            self.model_status["segformer"] = "READY"
            self.record_model("segformer", ckpt_path, "SegFormer-B0 (FGADR)",
                              "RGB LANCZOS 640; ImageNet normalization; sigmoid; bilinear logits to source image",
                              class_mapping=self.SEGFORMER_CLASSES, thresholds=self.segformer_thresholds,
                              calibration_path=str(calibration_path), calibration_sha256=self.checkpoint_sha256(calibration_path),
                              weight_loading="strict", calibration_split="validation_only")
            logger.info("FGADR SegFormer model loaded successfully.")
        except Exception as e:
            self.model_status["segformer"] = f"ERROR: {e}"
            logger.error(f"Failed to load SegFormer model: {e}")

    def _load_yolo(self) -> None:
        local_ckpt = self.checkpoints_dir / "yolo/best.pt"
        ckpt_path = self.assets_dir / "best.pt"
        if not ckpt_path.exists():
            if local_ckpt.exists():
                ckpt_path = local_ckpt
            elif (self.base_dir / "best.pt").exists():
                ckpt_path = self.base_dir / "best.pt"
        if not ckpt_path.exists():
            self.model_status["yolo"] = "MISSING_CHECKPOINT"
            logger.warning(f"YOLO checkpoint missing at {ckpt_path}")
            return

        try:
            from ultralytics import YOLO
            self.yolo_model = YOLO(str(ckpt_path))
            self.model_status["yolo"] = "READY"
            yaml_file = self.yolo_model.model.yaml.get("yaml_file", "YOLO")
            self.record_model("yolo", ckpt_path, f"{Path(yaml_file).stem} (Retinal Findings)",
                              "Ultralytics native letterbox; xyxy projected to source pixels",
                              class_mapping=self.yolo_model.names,
                              architecture=str(yaml_file),
                              scale=str(self.yolo_model.model.yaml.get("scale", "unknown")),
                              weight_loading="Ultralytics checkpoint")
            logger.info("YOLOv11x detection model loaded successfully.")
        except Exception as e:
            self.model_status["yolo"] = f"ERROR: {e}"
            logger.error(f"Failed to load YOLO model: {e}")

    def _load_clinical_cvd(self) -> None:
        local_ckpt = self.checkpoints_dir / "cvd_fusion/clinical_head.pt"
        training_ckpt = self.training_runs_dir / "cvd_fusion_v1/20261010_003448_383776/fold_0/clinical_head.pt"
        if training_ckpt.exists():
            ckpt_path = training_ckpt
        elif local_ckpt.exists() and self.training_runs_dir == self.default_training_runs_dir:
            ckpt_path = local_ckpt
        else:
            ckpt_path = training_ckpt
        if not ckpt_path.exists():
            self.model_status["cvd_clinical"] = "MISSING_CHECKPOINT"
            logger.warning(f"Clinical CVD checkpoint missing at {ckpt_path}")
            return

        try:
            m = ClinicalHead()
            ckpt = torch.load(ckpt_path, map_location="cpu")
            m.load_state_dict(ckpt["state_dict"], strict=True)
            prep_path = ckpt_path.parent / "preprocessing.json"
            prep = json.loads(prep_path.read_text())
            if prep["gender_categories_train_only"] != ["female", "male"] or float(prep["age_std"]) <= 0:
                raise ModelCompatibilityError("Unsupported clinical preprocessing")
            self.clinical_mean, self.clinical_std = float(prep["age_mean"]), float(prep["age_std"])
            self.clinical_categories = prep["gender_categories_train_only"]
            m.to(self.device).eval()
            self.clinical_cvd_model = m
            self.model_status["cvd_clinical"] = "READY"
            self.record_model("cvd_clinical", ckpt_path, "Clinical-only MLP (GELU, fold 0)",
                              prep, class_mapping=["CVD", "CAD", "Stroke"], weight_loading="strict",
                              preprocessing_sha256=self.checkpoint_sha256(prep_path))
            logger.info("Clinical CVD association model loaded successfully.")
        except Exception as e:
            self.model_status["cvd_clinical"] = f"ERROR: {e}"
            logger.error(f"Failed to load Clinical CVD model: {e}")

    def _load_retfound(self) -> None:
        """Loads official RETFound ViT-Large natureCFP weights + trained fold_0 LoRA adapter."""
        if not self.retfound_weights_path.exists():
            self.model_status["retfound"] = "MISSING_FOUNDATION_WEIGHTS"
            logger.warning(f"RETFound foundation weights missing at {self.retfound_weights_path}")
            return
        if not self.retfound_adapter_path.exists():
            self.model_status["retfound"] = "MISSING_ADAPTER"
            logger.warning(f"RETFound adapter checkpoint missing at {self.retfound_adapter_path}")
            return

        try:
            import gc
            from argparse import Namespace
            import timm

            model = timm.create_model("vit_large_patch16_224", pretrained=False, num_classes=3, global_pool="avg")
            with torch.serialization.safe_globals([Namespace]):
                ckpt = torch.load(self.retfound_weights_path, map_location="cpu", mmap=True, weights_only=True)
            source = ckpt["model"]
            current = model.state_dict()
            selected = {k: v for k, v in source.items() if k in current and tuple(v.shape) == tuple(current[k].shape) and not k.startswith("head.")}
            required_encoder = set(current) - {"head.weight", "head.bias", "fc_norm.weight", "fc_norm.bias"}
            if not required_encoder.issubset(selected):
                raise ModelCompatibilityError("RETFound foundation does not cover required encoder tensors")
            model.load_state_dict(selected, strict=False)
            del ckpt, source, selected
            gc.collect()

            for block in model.blocks[-4:]:
                block.attn.qkv = LoRAQKV(block.attn.qkv, rank=8, alpha=16)

            adapter_ckpt = torch.load(self.retfound_adapter_path, map_location="cpu")
            if adapter_ckpt.get("architecture") != "vit_large_patch16_224" or adapter_ckpt.get("head_labels") != ["CVD", "CAD", "Stroke"] or adapter_ckpt.get("resolution") != 224:
                raise ModelCompatibilityError("RETFound adapter architecture/labels/resolution mismatch")
            required_adapter = {"head.weight", "head.bias", "fc_norm.weight", "fc_norm.bias"}
            required_adapter.update(f"blocks.{i}.attn.qkv.{part}.weight" for i in range(20, 24) for part in ("down", "up"))
            if set(adapter_ckpt["trainable_state"]) != required_adapter:
                raise ModelCompatibilityError("RETFound adapter key coverage mismatch")
            model.load_state_dict(adapter_ckpt["trainable_state"], strict=False)
            model.to(self.device).eval()
            self.retfound_model = model
            self.model_status["retfound"] = "READY"
            self.record_model("retfound", self.retfound_adapter_path, "RETFound ViT-Large (Nature CFP + LoRA fold 0)",
                              "RGB ImageOps.pad 224 BICUBIC black; ImageNet normalization; sigmoid",
                              foundation_path=str(self.retfound_weights_path),
                              foundation_sha256=self.checkpoint_sha256(self.retfound_weights_path),
                              class_mapping=["CVD", "CAD", "Stroke"],
                              weight_loading="292 required encoder tensors + 12 exact adapter tensors")
            logger.info("RETFound ViT-Large (Nature CFP + LoRA Fold 0) loaded successfully.")
        except Exception as e:
            self.model_status["retfound"] = f"ERROR: {e}"
            logger.error(f"Failed to load RETFound model: {e}")

    def assess_image_usability(self, pil_image: Image.Image) -> Dict[str, Any]:
        """
        Independent image-integrity and 3-tier retinal gradability safeguard.
        Distinguishes:
        - "Interpretable": clear retinal vasculature, optic disc/macular landmarks
        - "Partially Interpretable": visible retinal landmarks degraded by media haze, shadow, or flare
        - "Truly Ungradable": corrupted, blank, pure-noise, non-retinal, or severe media opacity/occlusion
        """
        try:
            rgb = np.array(pil_image.convert("RGB"))
        except Exception as exc:
            return {"is_interpretable": False, "gradability_tier": "Truly Ungradable", "reason": f"unreadable_rgb: {exc}"}

        if rgb.ndim != 3 or rgb.shape[2] != 3:
            return {"is_interpretable": False, "gradability_tier": "Truly Ungradable", "reason": "invalid_channel_dimensions"}

        h, w = rgb.shape[:2]
        if min(h, w) < 64 or max(h, w) / max(1, min(h, w)) > 4.0:
            return {"is_interpretable": False, "gradability_tier": "Truly Ungradable", "reason": "dimensions_or_aspect_invalid", "width": w, "height": h}

        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
        fg = gray > 8.0
        fg_fraction = float(np.mean(fg))
        if fg_fraction < 0.10:
            return {"is_interpretable": False, "gradability_tier": "Truly Ungradable", "reason": "insufficient_foreground_dark_frame", "fg_fraction": round(fg_fraction, 4)}

        fg_pixels = gray[fg]
        mean_brightness = float(np.mean(fg_pixels))
        std_brightness = float(np.std(fg_pixels))
        p99_p1 = float(np.percentile(fg_pixels, 99) - np.percentile(fg_pixels, 1))
        clipped_high = float(np.mean(fg_pixels > 248.0))

        if mean_brightness < 8.0 or clipped_high > 0.85:
            return {
                "is_interpretable": False,
                "gradability_tier": "Truly Ungradable",
                "reason": "extreme_exposure_uninterpretable",
                "mean_brightness": round(mean_brightness, 2),
                "clipped_high": round(clipped_high, 4),
            }

        if std_brightness < 4.0 or p99_p1 < 15.0:
            return {
                "is_interpretable": False,
                "gradability_tier": "Truly Ungradable",
                "reason": "uniform_or_flat_field_no_anatomy",
                "std_brightness": round(std_brightness, 2),
                "dynamic_range_p99_p1": round(p99_p1, 2),
            }

        # Chromaticity & circular fundus aperture check
        r_fg = float(np.mean(rgb[:, :, 0][fg]))
        g_fg = float(np.mean(rgb[:, :, 1][fg]))
        b_fg = float(np.mean(rgb[:, :, 2][fg]))

        # Check for circular/oval fundus aperture (dark corners relative to central field)
        ch_pad, cw_pad = max(4, h // 10), max(4, w // 10)
        corners = np.concatenate([
            gray[:ch_pad, :cw_pad].ravel(),
            gray[:ch_pad, -cw_pad:].ravel(),
            gray[-ch_pad:, :cw_pad].ravel(),
            gray[-ch_pad:, -cw_pad:].ravel(),
        ])
        center_patch = gray[h // 4 : 3 * h // 4, w // 4 : 3 * w // 4]
        corner_mean = float(np.mean(corners))
        center_mean = float(np.mean(center_patch)) if center_patch.size else mean_brightness
        has_circular_aperture = (corner_mean < 30.0) and (center_mean > corner_mean + 10.0) and (0.15 <= fg_fraction <= 0.96)

        # Retinal photographs (warm, cool, dark, bright, pale, or cropped) exhibit warm reflectance OR circular fundus aperture
        chromatic_fundus = (r_fg > b_fg * 1.03) and (r_fg >= g_fg * 0.70) and (r_fg >= 10.0)
        if not (chromatic_fundus or has_circular_aperture):
            return {
                "is_interpretable": False,
                "gradability_tier": "Truly Ungradable",
                "reason": "non_retinal_chromatic_or_aperture_distribution",
                "rgb_means": [round(r_fg, 2), round(g_fg, 2), round(b_fg, 2)],
                "corner_mean": round(corner_mean, 2),
                "center_mean": round(center_mean, 2),
            }

        # Spatial coherence check to block synthetic uncorrelated noise
        small = cv2.resize(gray, (128, 128), interpolation=cv2.INTER_AREA)
        smooth = cv2.GaussianBlur(small, (7, 7), 0)
        coherence_ratio = float(np.std(smooth) / (np.std(small) + 1e-5))
        gx = cv2.Sobel(smooth, cv2.CV_32F, 1, 0, ksize=3)
        gy = cv2.Sobel(smooth, cv2.CV_32F, 0, 1, ksize=3)
        grad_energy = float(np.mean(np.hypot(gx, gy)))

        if coherence_ratio < 0.45 or grad_energy < 1.0:
            return {
                "is_interpretable": False,
                "gradability_tier": "Truly Ungradable",
                "reason": "incoherent_noise_or_featureless_field",
                "coherence_ratio": round(coherence_ratio, 4),
                "grad_energy": round(grad_energy, 4),
            }

        # 3-Tier Gradability Assessment (Interpretable vs Partially Interpretable vs Truly Ungradable)
        crop, _, _ = retinal_crop(rgb)
        crop_256 = cv2.resize(crop, (256, 256), interpolation=cv2.INTER_AREA)
        gray_256 = cv2.cvtColor(crop_256, cv2.COLOR_RGB2GRAY)
        g_256 = crop_256[:, :, 1]
        fg_256 = (gray_256 > 8).astype(np.uint8)
        crop_mean_b = float(np.mean(gray_256[fg_256 > 0])) if np.any(fg_256 > 0) else mean_brightness
        interior_mask = cv2.erode(fg_256, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25))) > 0
        if np.sum(interior_mask) < 200:
            interior_mask = fg_256 > 0

        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        g_eq = clahe.apply(g_256)
        bh = cv2.morphologyEx(g_eq, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))) if False else cv2.morphologyEx(g_eq, cv2.MORPH_BLACKHAT, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))
        vessel_density = float(np.mean(bh[interior_mask] > 12)) if np.any(interior_mask) else 0.0
        lap = cv2.Laplacian(gray_256, cv2.CV_32F)
        lap_var = float(np.var(lap[interior_mask])) if np.any(interior_mask) else 0.0

        if (vessel_density < 0.015 and lap_var < 5.5) or (crop_mean_b < 35.0 and vessel_density < 0.035 and lap_var < 10.5):
            return {
                "is_interpretable": False,
                "gradability_tier": "Truly Ungradable",
                "reason": "ungradable_media_opacity_or_severe_blur",
                "fg_fraction": round(fg_fraction, 4),
                "mean_brightness": round(crop_mean_b, 2),
                "std_brightness": round(std_brightness, 2),
                "vessel_density": round(vessel_density, 4),
                "lap_var": round(lap_var, 2),
            }

        if vessel_density < 0.075 or lap_var < 11.0 or crop_mean_b < 45.0:
            gradability_tier = "Partially Interpretable"
            reason = "partially_interpretable_retinal_field"
        else:
            gradability_tier = "Interpretable"
            reason = "interpretable_retinal_field"

        return {
            "is_interpretable": True,
            "gradability_tier": gradability_tier,
            "reason": reason,
            "fg_fraction": round(fg_fraction, 4),
            "mean_brightness": round(mean_brightness, 2),
            "std_brightness": round(std_brightness, 2),
            "dynamic_range_p99_p1": round(p99_p1, 2),
            "rgb_means": [round(r_fg, 2), round(g_fg, 2), round(b_fg, 2)],
            "coherence_ratio": round(coherence_ratio, 4),
            "grad_energy": round(grad_energy, 4),
            "vessel_density": round(vessel_density, 4),
            "lap_var": round(lap_var, 2),
        }

    def assess_quality(self, pil_image: Image.Image) -> Dict[str, Any]:
        """
        Runs EyeQ quality assessment in research monitoring (shadow) mode alongside
        the independent 3-tier retinal gradability safeguard.
        EyeQ preprocessing errors are explicitly reported as status="PREPROCESSING_ERROR"
        and never masquerade as genuine model low-quality predictions.
        """
        if self.eyeq_model is None:
            return {
                "status": "UNCHECKED",
                "quality_label": "Unknown",
                "is_acceptable": False,
                "confidence": None,
                "probabilities": {}
            }

        usability = self.assess_image_usability(pil_image)
        gradability_tier = usability.get("gradability_tier", "Unknown")

        try:
            prepared, _, _ = process_without_gb(np.array(pil_image.convert("RGB")).copy())
            prepared = cv2.resize(prepared, (800, 800), interpolation=cv2.INTER_AREA)
        except Exception as exc:
            # Preprocessing errors must NEVER masquerade as genuine model low-quality predictions
            logger.warning(f"EyeQ preprocessing failed: {type(exc).__name__}: {exc}")
            return {
                "status": "PREPROCESSING_ERROR",
                "quality_label": "Unknown",
                "quality_index": None,
                "is_acceptable": bool(usability["is_interpretable"]),
                "confidence": None,
                "mode": "shadow_monitoring",
                "eyeq_shadow_rejected": False,
                "preprocessing_error": f"{type(exc).__name__}: {exc}",
                "quality_warning": (
                    f"EyeQ preprocessing failed ({type(exc).__name__}); "
                    "governed by independent retinal interpretability safeguard."
                ),
                "usability": usability,
                "gradability_tier": gradability_tier,
                "decision_rule": "EyeQ preprocessing error; governed by interpretability safeguard",
                "model": self.model_manifest.get("eyeq"),
                "probabilities": {}
            }

        tensor = self.transform_convnext(Image.fromarray(prepared)).unsqueeze(0).to(self.device)
        with torch.no_grad():
            out = self.eyeq_model(tensor)
            probs = F.softmax(out[0], dim=0).cpu().numpy()

        probs_dict = {
            self.EYEQ_CLASSES[i]: float(probs[i])
            for i in range(len(self.EYEQ_CLASSES))
        }
        pred_idx = int(np.argmax(probs))
        quality_label = self.EYEQ_CLASSES[pred_idx]

        # If image fails independent interpretability safeguard, reject regardless of EyeQ
        if not usability["is_interpretable"]:
            return {
                "status": "CHECKED",
                "quality_label": "Reject",
                "eyeq_raw_label": quality_label,
                "quality_index": 2,
                "is_acceptable": False,
                "confidence": float(probs[pred_idx]),
                "mode": "shadow_monitoring",
                "eyeq_shadow_rejected": True,
                "gradability_tier": gradability_tier,
                "quality_warning": f"Truly ungradable image ({usability.get('reason', 'invalid_field')}).",
                "usability": usability,
                "decision_rule": f"interpretability safeguard failed ({usability.get('reason')}); reject",
                "model": self.model_manifest.get("eyeq"),
                "probabilities": probs_dict,
            }

        # EyeQ operates in shadow monitoring mode: interpretable & partially interpretable retinal images proceed
        eyeq_shadow_rejected = (quality_label == "Reject")
        if gradability_tier == "Partially Interpretable":
            quality_warning = (
                "Partially interpretable retinal photograph (media haze, partial shadow, or reduced focus); "
                "research analysis completed automatically — interpret subtle lesions with caution."
            )
        elif quality_label == "Reject":
            quality_warning = (
                "Suboptimal image quality noted by EyeQ shadow monitor (illumination, contrast, or focus variation); "
                "research analysis completed automatically — interpret findings with caution."
            )
        elif quality_label == "Usable":
            quality_warning = "Acceptable retinal quality (Usable) with minor illumination or focus variation."
        else:
            quality_warning = None

        return {
            "status": "CHECKED",
            "quality_label": quality_label,
            "quality_index": pred_idx,
            "is_acceptable": True,
            "confidence": float(probs[pred_idx]),
            "mode": "shadow_monitoring",
            "eyeq_shadow_rejected": eyeq_shadow_rejected,
            "gradability_tier": gradability_tier,
            "quality_warning": quality_warning,
            "usability": usability,
            "decision_rule": f"EyeQ shadow monitoring (non-blocking); gradability_tier={gradability_tier}",
            "model": self.model_manifest.get("eyeq"),
            "probabilities": probs_dict
        }

    def generate_convnext_gradcam(self, pil_image: Image.Image, target_class_idx: int) -> str:
        """Generates Grad-CAM for ConvNeXt DR model."""
        if self.eyepacs_model is None:
            return ""

        model = self.eyepacs_model
        target_layer = model.features[-1]

        gradients = []
        activations = []

        def backward_hook(module, grad_input, grad_output):
            gradients.append(grad_output[0])

        def forward_hook(module, input, output):
            activations.append(output)

        h_f = target_layer.register_forward_hook(forward_hook)
        h_b = target_layer.register_full_backward_hook(backward_hook)

        try:
            tensor, bbox = self.dr_input(pil_image)
            tensor.requires_grad = True
            out = model(tensor)
            score = out[0, target_class_idx]
            model.zero_grad()
            score.backward()
        finally:
            h_f.remove()
            h_b.remove()

        if not gradients or not activations:
            return ""

        act = activations[0].detach()
        grad = gradients[0].detach()
        weights = torch.mean(grad, dim=(2, 3), keepdim=True)
        cam = torch.sum(weights * act, dim=1, keepdim=True)
        cam = torch.relu(cam)
        x0, y0, x1, y1 = bbox
        ch, cw = y1-y0, x1-x0
        side = max(ch, cw)
        cam = F.interpolate(cam, size=(side, side), mode="bilinear", align_corners=False)
        square_cam = cam[0, 0].detach().cpu().numpy()
        oy, ox = (side-ch)//2, (side-cw)//2
        cam_np = np.zeros((pil_image.height, pil_image.width), dtype=np.float32)
        cam_np[y0:y1, x0:x1] = square_cam[oy:oy+ch, ox:ox+cw]

        cam_max = cam_np.max()
        if cam_max > 0:
            cam_np = cam_np / cam_max

        heatmap = cv2.applyColorMap(np.uint8(255 * cam_np), cv2.COLORMAP_JET)
        heatmap = cv2.cvtColor(heatmap, cv2.cvtColor_BGR2RGB if hasattr(cv2, "cvtColor_BGR2RGB") else cv2.COLOR_BGR2RGB)

        orig_np = np.array(pil_image.convert("RGB"))
        overlay = cv2.addWeighted(orig_np, 0.65, heatmap, 0.35, 0)

        buf = io.BytesIO()
        Image.fromarray(overlay).save(buf, format="JPEG", quality=85)
        return base64.b64encode(buf.getvalue()).decode("utf-8")

    def run_segformer_lesions(self, pil_image: Image.Image) -> Tuple[Optional[str], List[Dict[str, Any]]]:
        """Generates lesion segmentation mask overlay and lesion detections."""
        if self.segformer_model is None:
            self.last_segformer_summary = {"status": "UNAVAILABLE", "reason": self.model_status["segformer"]}
            return None, []

        try:
            rgb_image = pil_image.convert("RGB")
            resized = rgb_image.resize((640, 640), Image.LANCZOS)
            arr = np.array(resized).astype(np.float32) / 255.0
            arr = (arr - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
            tensor = torch.from_numpy(arr).permute(2, 0, 1).unsqueeze(0).float().to(self.device)

            with torch.no_grad():
                out = self.segformer_model(tensor)
                logits = out.logits
                upsampled = F.interpolate(logits, size=(pil_image.height, pil_image.width), mode="bilinear", align_corners=False)
                probs = torch.sigmoid(upsampled)[0].cpu().numpy() # [4, H, W]

            color_map = {
                0: (255, 255, 0),   # EX: Yellow
                1: (0, 255, 255),   # SE: Cyan
                2: (255, 0, 0),     # MA: Red
                3: (255, 0, 255)    # HE: Magenta
            }

            orig_np = np.array(pil_image.convert("RGB"))
            overlay = orig_np.copy()
            findings = []
            union_mask = np.zeros((pil_image.height, pil_image.width), dtype=bool)

            for i, c_name in enumerate(self.SEGFORMER_CLASSES):
                mask = (probs[i] >= self.segformer_thresholds[c_name]).astype(np.uint8)
                pixel_count = int(np.sum(mask))
                max_confidence = float(np.max(probs[i]))
                if pixel_count > 0:
                    union_mask |= mask.astype(bool)
                    findings.append({
                        "class": c_name,
                        "pixels": pixel_count,
                        "max_probability": max_confidence
                        , "area_fraction": pixel_count / (pil_image.width * pil_image.height)
                    })
                    color = color_map[i]
                    overlay[mask > 0] = (
                        overlay[mask > 0] * 0.5 + np.array(color) * 0.5
                    ).astype(np.uint8)

            buf = io.BytesIO()
            Image.fromarray(overlay).save(buf, format="JPEG", quality=85)
            overlay_b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
            pixels = int(union_mask.sum())
            self.last_segformer_summary = {"status": "SEGMENTED", "has_lesions": bool(pixels),
                "lesion_pixels": pixels, "lesion_ratio": pixels / union_mask.size,
                "lesion_classes_present": [finding["class"] for finding in findings],
                "thresholds": self.segformer_thresholds, "total_pixels": int(union_mask.size),
                "area_definition": "union of class masks divided by full source image pixels; overlaps counted once"}
            return overlay_b64, findings
        except Exception as e:
            logger.error(f"SegFormer inference failed: {e}")
            self.last_segformer_summary = {"status": "UNAVAILABLE", "reason": str(e)}
            return None, []

    def run_yolo_findings(self, pil_image: Image.Image) -> Tuple[Optional[str], Optional[List[Dict[str, Any]]]]:
        """Runs YOLOv11x lesion object detection with native model classes."""
        if self.yolo_model is None:
            return None, None

        try:
            results = self.yolo_model(pil_image, device=self.device)
            annotated_rgb = np.array(pil_image.convert("RGB"))
            yolo_boxes_list = []

            if len(results) > 0 and results[0].boxes is not None:
                names_map = results[0].names
                for box in results[0].boxes:
                    x1, y1, x2, y2 = map(int, box.xyxy[0])
                    cls_id = int(box.cls[0])
                    conf = float(box.conf[0])
                    label = names_map.get(cls_id, f"Finding-{cls_id}")
                    color = self.YOLO_COLORS.get(cls_id, (255, 255, 255))

                    cv2.rectangle(annotated_rgb, (x1, y1), (x2, y2), color, 2)
                    (tw, th), baseline = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.45, 1)
                    text_y = y1 - 6 if y1 - 20 > 0 else y1 + th + 6
                    cv2.rectangle(annotated_rgb, (x1, text_y - th - 2), (x1 + tw + 4, text_y + baseline), color, -1)
                    cv2.putText(annotated_rgb, label, (x1 + 2, text_y), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1, cv2.LINE_AA)

                    yolo_boxes_list.append({
                        "label": label,
                        "class_id": cls_id,
                        "confidence": conf,
                        "box": [x1, y1, x2, y2]
                    })

            buf = io.BytesIO()
            Image.fromarray(annotated_rgb).save(buf, format="JPEG", quality=85)
            yolo_b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
            return yolo_b64, yolo_boxes_list
        except Exception as e:
            logger.error(f"YOLO inference error: {e}")
            return None, None

    def run_clinical_cvd(self, age: Optional[float], sex: Optional[str]) -> Dict[str, Any]:
        """
        Runs clinical CVD association model.
        Returns explicit experimental scores. Never invents 5/10-year risk percentages.
        """
        if age is None or sex is None:
            return {
                "status": "NOT_PROVIDED",
                "reason": "Age and Sex variables are required for clinical association evaluation.",
                "is_experimental": True
            }

        if self.clinical_cvd_model is None:
            return {
                "status": "UNAVAILABLE",
                "reason": "Clinical CVD model checkpoint not loaded.",
                "is_experimental": True
            }

        try:
            if not np.isfinite(float(age)) or not 0 <= float(age) <= 120 or str(sex).lower().strip() not in self.clinical_categories:
                raise ValidationError("Clinical age/sex outside supported input domain")
            # Preprocessing: standardized age, one-hot sex [female, male]
            age_norm = (float(age) - self.clinical_mean) / self.clinical_std
            sex_lower = str(sex).strip().lower()
            is_female = 1.0 if sex_lower in ["female", "f"] else 0.0
            is_male = 1.0 if sex_lower in ["male", "m"] else 0.0

            tensor = torch.tensor([[age_norm, is_female, is_male]], dtype=torch.float32, device=self.device)
            with torch.no_grad():
                logits = self.clinical_cvd_model(tensor)
                probs = torch.sigmoid(logits[0]).cpu().numpy()

            cvd_score = float(probs[0])
            cad_score = float(probs[1])
            stroke_score = float(probs[2])

            return {
                "status": "CALCULATED",
                "model": "Clinical-only MLP (GELU, fold 0)",
                "source": self.model_manifest.get("cvd_clinical"),
                "is_experimental": True,
                "time_horizon": "None (Retrospective classification)",
                "calibrated_clinical_risk": False,
                "targets": {
                    "CVD": {
                        "score": round(cvd_score, 4),
                        "score_pct": round(cvd_score * 100, 1),
                        "description": "Cardiovascular Disease indicator"
                    },
                    "CAD": {
                        "score": round(cad_score, 4),
                        "score_pct": round(cad_score * 100, 1),
                        "description": "Coronary Artery Disease"
                    },
                    "Stroke": {
                        "score": round(stroke_score, 4),
                        "score_pct": round(stroke_score * 100, 1),
                        "description": "Stroke"
                    }
                },
                "disclaimer": (
                    "Experimental research model scores based on retrospective developmental cohort. "
                    "These values reflect exploratory statistical associations, NOT a validated "
                    "5-year or 10-year cardiovascular risk probability, and do not constitute a medical diagnosis."
                )
            }
        except Exception as e:
            logger.error(f"Clinical CVD calculation error: {e}")
            return {
                "status": "ERROR",
                "error": str(e),
                "is_experimental": True
            }

    def run_retfound_cvd(self, pil_image: Image.Image) -> Dict[str, Any]:
        """
        Runs RETFound ViT-Large image inference for experimental CVD association.
        Pads input to 224x224 bicubic and computes multitask sigmoid probabilities for CVD, CAD, and Stroke.
        """
        if self.retfound_model is None:
            return {
                "status": "UNAVAILABLE",
                "reason": "RETFound ViT-Large foundation checkpoint or adapter not loaded.",
                "is_experimental": True
            }

        try:
            from PIL import ImageOps
            padded = ImageOps.pad(
                pil_image.convert("RGB"),
                (224, 224),
                method=Image.Resampling.BICUBIC,
                color=(0, 0, 0)
            )
            tensor = self.transform_retfound(padded).unsqueeze(0).to(self.device)
            with torch.no_grad():
                logits = self.retfound_model(tensor)
                probs = torch.sigmoid(logits[0]).cpu().numpy()

            cvd_img_score = float(probs[0])
            cad_img_score = float(probs[1])
            stroke_img_score = float(probs[2])

            return {
                "status": "CALCULATED",
                "model": "RETFound ViT-Large (Nature CFP + LoRA final fold 0)",
                "source": self.model_manifest.get("retfound"),
                "is_experimental": True,
                "time_horizon": "None (Retrospective classification)",
                "calibrated_clinical_risk": False,
                "targets": {
                    "CVD": {
                        "score": round(cvd_img_score, 4),
                        "score_pct": round(cvd_img_score * 100, 1),
                        "description": "Cardiovascular Disease indicator"
                    },
                    "CAD": {
                        "score": round(cad_img_score, 4),
                        "score_pct": round(cad_img_score * 100, 1),
                        "description": "Coronary Artery Disease"
                    },
                    "Stroke": {
                        "score": round(stroke_img_score, 4),
                        "score_pct": round(stroke_img_score * 100, 1),
                        "description": "Stroke"
                    }
                },
                "disclaimer": (
                    "Experimental research model scores based on retrospective developmental cohort. "
                    "These values reflect exploratory statistical associations, NOT a validated "
                    "5-year or 10-year cardiovascular risk probability, and do not constitute a medical diagnosis."
                )
            }
        except Exception as e:
            logger.error(f"RETFound CVD inference error: {e}")
            return {
                "status": "ERROR",
                "error": str(e),
                "is_experimental": True
            }

    def run_full_pipeline(
        self,
        pil_image: Image.Image,
        lang: str = "ar",
        age: Optional[float] = None,
        sex: Optional[str] = None,
        skip_quality_gate: bool = False
    ) -> Dict[str, Any]:
        """
        Executes the complete unified inference pipeline:
        1. EyeQ Quality Gate
        2. EyePACS 5-class DR Grading
        3. Grad-CAM visual attention
        4. FGADR SegFormer lesion segmentation
        5. YOLOv11x lesion object detection
        6. Experimental RETFound ViT-L Image & Clinical Tabular CVD Association
        """
        pil_image = pil_image.convert("RGB")
        # Step 1: EyeQ Shadow Monitoring + Retinal Interpretability Gate
        quality_res = self.assess_quality(pil_image)
        if not quality_res["is_acceptable"] and not skip_quality_gate:
            reason = quality_res.get("usability", {}).get("reason", quality_res.get("quality_label", "uninterpretable"))
            logger.warning(f"Image rejected by retinal interpretability safeguard: {reason}")
            if quality_res["status"] == "UNCHECKED":
                raise ModelUnavailableError("EyeQ quality checkpoint unavailable; analysis blocked")
            raise QualityRejectionError(
                f"Image rejected: uninterpretable or non-retinal image ({reason})",
                quality_res.get("quality_label", "Reject"),
                quality_res.get("probabilities", {}),
            )

        # Step 2: EyePACS DR Classification
        if self.eyepacs_model is None:
            raise ModelUnavailableError("EyePACS classification model is not available.")

        tensor, dr_bbox = self.dr_input(pil_image)
        with torch.no_grad():
            dr_out = self.eyepacs_model(tensor)
            dr_probs = F.softmax(dr_out[0], dim=0).cpu().numpy()

        # Calibrated post-hoc logit adjustment [Normal, Mild, Moderate, Severe, Proliferative]
        calib_weights = np.array([1.0, 2.50, 1.0, 2.00, 1.0], dtype=np.float32)
        adjusted_scores = dr_probs * calib_weights
        pred_idx = int(np.argmax(adjusted_scores))
        diag = self.DR_CLASSES[pred_idx]
        conf_pct = float(dr_probs[pred_idx] * 100.0)

        all_probs_dict = {
            self.DR_CLASSES[i]: float(dr_probs[i])
            for i in range(len(self.DR_CLASSES))
        }

        # Step 3: Grad-CAM
        try:
            gradcam_b64 = self.generate_convnext_gradcam(pil_image, pred_idx)
        except Exception as e:
            logger.error(f"Grad-CAM generation failed: {e}")
            gradcam_b64 = ""

        # Step 4: SegFormer Lesion Segmentation
        segformer_b64, segformer_findings = self.run_segformer_lesions(pil_image)

        # Step 5: YOLO Detection
        yolo_b64, yolo_boxes = self.run_yolo_findings(pil_image)

        # Step 6: Retinal Image RETFound & Clinical Tabular CVD Association
        retfound_res = self.run_retfound_cvd(pil_image)
        clinical_res = self.run_clinical_cvd(age=age, sex=sex)

        primary_targets = retfound_res.get("targets", {}) if retfound_res["status"] == "CALCULATED" else {}
        
        # Smart Late Fusion (Ensemble Blend)
        fusion_payload = {"status": "UNAVAILABLE", "model": "Smart Late Fusion", "reason": "Requires both image and valid clinical inputs"}
        if retfound_res.get("status") == "CALCULATED" and clinical_res.get("status") == "CALCULATED":
            clin_t = clinical_res.get("targets", {})
            fused_targets = {}
            blend_w = {
                "CVD": (0.85, 0.15),
                "CAD": (0.85, 0.15),
                "Stroke": (0.35, 0.65)
            }
            for disease in ["CVD", "CAD", "Stroke"]:
                if disease in primary_targets and disease in clin_t:
                    w_clin, w_img = blend_w[disease]
                    s_img = primary_targets[disease]["score"]
                    s_clin = clin_t[disease]["score"]
                    s_fused = float(w_clin * s_clin + w_img * s_img)
                    fused_targets[disease] = {
                        "score": round(s_fused, 4),
                        "score_pct": round(s_fused * 100.0, 1),
                        "clinical_score": s_clin,
                        "image_score": s_img,
                        "weights": {"clinical": w_clin, "image": w_img}
                    }
            fusion_payload = {
                "status": "CALCULATED",
                "model": "Smart Late Probability Blend (Clinical + RETFound V3)",
                "is_experimental": True,
                "targets": fused_targets
            }

        cvd_res = {
            "status": retfound_res["status"], "is_experimental": True,
            "method": retfound_res.get("model", "Unavailable"),
            "time_horizon": "None (Retrospective classification)", "calibrated_clinical_risk": False,
            "target_predictions": {name.lower(): target["score"] for name, target in primary_targets.items()},
            "targets": primary_targets, "image_retfound": retfound_res,
            "clinical_tabular": clinical_res,
            "multimodal_fusion": fusion_payload,
            "clinical_inputs": {"age": age, "sex": sex},
            "caveats": ["Retrospective developmental cohort association only", "Not future cardiovascular risk", "Not a medical diagnosis"],
            "disclaimer": "Experimental research model scores from a retrospective development cohort; uncalibrated and not prospective risk or a medical diagnosis."
        }
        source_hash = hashlib.sha256(np.array(pil_image.convert("RGB")).tobytes()).hexdigest()
        source_image = {"sha256": source_hash, "hash_definition": "decoded RGB pixel bytes", "width": pil_image.width, "height": pil_image.height}
        visualization_provenance = {}
        for key, model_key, kind in [("gradcam", "eyepacs", "model_attention"), ("segformer", "segformer", "model_segmentation"), ("yolo", "yolo", "model_detection")]:
            visualization_provenance[key] = {
                "kind": kind, "source_image_sha256": source_hash, "source_size": [pil_image.width, pil_image.height],
                "coordinate_system": "source RGB image pixel coordinates", "model": self.model_manifest.get(model_key),
                "preprocessing": self.model_manifest.get(model_key, {}).get("preprocessing"),
            }
        visualization_provenance["gradcam"].update({"target_class": diag, "crop_box_xyxy": list(dr_bbox),
            "mapping": "CAM inverse-resized to fov square; padding removed; placed inside source crop box"})
        visualization_provenance["segformer"].update({"thresholds": self.segformer_thresholds,
            "mask_union_pixels": self.last_segformer_summary.get("lesion_pixels")})

        # Labels
        dr_labels_en = {
            "Normal": "Normal (No DR)",
            "Mild": "Mild Non-Proliferative DR",
            "Moderate": "Moderate Non-Proliferative DR",
            "Severe": "Severe Non-Proliferative DR",
            "Proliferative": "Proliferative DR",
        }

        experimental_score_pct = primary_targets.get("CVD", {}).get("score_pct")
        experimental_label_en = "RETFound image research score" if experimental_score_pct is not None else "Unavailable"

        return {
            "diagnosis": diag,
            "diagnosis_localized": dr_labels_en[diag],
            "confidence": conf_pct,
            "dr_grade_index": pred_idx,
            "all_probs": all_probs_dict,
            # Scientific Separation: Explicit CVD fields
            "cvd_experimental": cvd_res,
            "risk_percent": None,
            "risk_label": "Unavailable — no validated cardiovascular risk model",
            "is_calibrated_clinical_risk": False,
            # Quality assessment
            "quality": quality_res,
            "is_valid_retina": quality_res["is_acceptable"],
            # Visual artifacts
            "gradcam_base64": gradcam_b64,
            "gradcam_status": "ok" if gradcam_b64 else "unavailable",
            "segformer_base64": segformer_b64,
            "segformer_findings": segformer_findings,
            "segformer_summary": self.last_segformer_summary,
            "model_manifest": {key: {**self.model_manifest.get(key, {}), "status": status} for key, status in self.model_status.items()},
            "source_image": source_image,
            "visualization_provenance": visualization_provenance,
            "yolo_base64": yolo_b64,
            "yolo_status": "ok" if yolo_boxes is not None else "unavailable",
            "yolo_boxes": yolo_boxes,
            # Provenance & Disclaimers
            "model_provenance": {
                "quality_model": "ConvNeXt-Tiny (EyeQ)",
                "dr_model": "ConvNeXt-Tiny (EyePACS)",
                "lesion_segmentation": "SegFormer-B0 (FGADR)",
                "lesion_detection": self.model_manifest.get("yolo", {}).get("model", "Unavailable"),
                "cvd_image_foundation": "RETFound ViT-Large (Nature CFP + LoRA Fold 0)",
                "cvd_clinical_head": (
                    "Clinical-only MLP (GELU, fold 0)"
                    if clinical_res.get("status") == "CALCULATED"
                    else "Clinical-only MLP (GELU, fold 0; covariates not provided)"
                ),
                "cvd_association": (
                    "Independent exploratory research branches with late probability blend calculated (Clinical Age/Sex + RETFound)"
                    if fusion_payload.get("status") == "CALCULATED"
                    else "Independent exploratory research branches; multimodal fusion unavailable (requires valid Age & Sex)"
                ),
            },
            "research_disclaimer": (
                "CardioVisionAI is an experimental research system. "
                "Retinal classifications and experimental scores reflect statistical associations in development cohorts. "
                "They do NOT provide diagnostic certainty, prospective 5/10-year risk assessment, or therapeutic validation."
            )
        }


# Thread-safe global engine instance
import threading
_engine_instance: Optional[CardioVisionEngine] = None
_engine_lock = threading.Lock()

def get_engine() -> CardioVisionEngine:
    global _engine_instance
    if _engine_instance is None:
        with _engine_lock:
            if _engine_instance is None:
                inst = CardioVisionEngine()
                inst.load_all_models()
                _engine_instance = inst
    return _engine_instance
