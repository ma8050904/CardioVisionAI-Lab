import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Layers,
  Maximize2,
  AlertTriangle,
  CheckCircle2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { PartialAnalysis } from "@/hooks/use-analyze-stream";
import { probabilityPercent } from "./model-evidence";

interface RetinalVisualizationSuiteProps {
  result: PartialAnalysis;
  originalImage: string | null;
  className?: string;
}

type ViewMode = "original" | "yolo" | "gradcam" | "segformer" | "vessels";

const LESION_CLASS_NAMES: Record<string, string> = {
  MA: "Microaneurysms",
  HE: "Hemorrhages",
  EX: "Hard Exudates",
  SE: "Soft Exudates",
};

export function RetinalVisualizationSuite({
  result,
  originalImage,
  className,
}: RetinalVisualizationSuiteProps) {
  const [activeView, setActiveView] = useState<ViewMode>(() => {
    if ((result as any).yolo_base64) return "yolo";
    if (result.gradcam_base64) return "gradcam";
    return "original";
  });
  const [maximizedImg, setMaximizedImg] = useState<string | null>(null);

  const yoloImg = (result as any).yolo_base64;
  const gradcamImg = result.gradcam_base64;
  const segformerImg = result.segformer_base64;
  const vesselImg = result.vessel_base64;
  const originalImg =
    originalImage ||
    ((result as any).source_image ? `data:image/jpeg;base64,${(result as any).source_image}` : null) ||
    (yoloImg ? `data:image/jpeg;base64,${yoloImg}` : null);

  const yoloBoxes: Array<{ label: string; confidence: number; box?: number[] }> =
    (result as any).yolo_boxes || [];

  const segSummary = result.segformer_summary;
  const segFindings = result.segformer_findings || [];
  const segAvailable =
    segSummary?.status === "GENERATED" ||
    segSummary?.status === "CALCULATED" ||
    segSummary?.status === "SEGMENTED";

  const vascular = result.vascular_biomarkers ?? null;
  const fmtMetric = (val: number | null | undefined, digits: number, suffix = "") =>
    typeof val === "number" && Number.isFinite(val) ? `${val.toFixed(digits)}${suffix}` : "N/A";
  const fmtVad = (val: number | null | undefined) => {
    if (typeof val !== "number" || !Number.isFinite(val)) return "N/A";
    const pct = val <= 1 ? val * 100 : val;
    return `${pct.toFixed(2)}%`;
  };

  const formatImageSrc = (img: string | null | undefined) => {
    if (!img) return null;
    if (img.startsWith("data:") || img.startsWith("blob:") || img.startsWith("http://") || img.startsWith("https://")) {
      return img;
    }
    if (img.startsWith("/assets/") || img.startsWith("/static/") || img.startsWith("/images/")) {
      return img;
    }
    return `data:image/jpeg;base64,${img}`;
  };

  const getActiveImageSrc = () => {
    switch (activeView) {
      case "original":
        return formatImageSrc(originalImg);
      case "yolo":
        return formatImageSrc(yoloImg) || formatImageSrc(originalImg);
      case "gradcam":
        return formatImageSrc(gradcamImg) || formatImageSrc(originalImg);
      case "segformer":
        return formatImageSrc(segformerImg) || formatImageSrc(originalImg);
      case "vessels":
        return formatImageSrc(vesselImg) || formatImageSrc(originalImg);
      default:
        return formatImageSrc(originalImg);
    }
  };

  const activeSrc = getActiveImageSrc();

  const views: Array<{ id: ViewMode; label: string; badge?: string; available: boolean }> = [
    { id: "original", label: "Original Fundus", available: !!originalImg },
    {
      id: "yolo",
      label: "YOLOv11x Lesions",
      badge: yoloBoxes.length > 0 ? `${yoloBoxes.length}` : undefined,
      available: !!yoloImg,
    },
    { id: "gradcam", label: "Grad-CAM Saliency", available: !!gradcamImg },
    {
      id: "segformer",
      label: "SegFormer Masks",
      badge: segSummary?.has_lesions ? "Lesions" : undefined,
      available: !!segformerImg,
    },
    { id: "vessels", label: "Vascular Morphometry", available: !!vesselImg || !!vascular },
  ];

  return (
    <div
      className={cn(
        "w-full bg-white/5 rounded-[2rem] p-6 sm:p-8 border border-white/10 shadow-[0_8px_30px_rgba(0,0,0,0.2)] backdrop-blur-md",
        className
      )}
    >
      {/* Suite Header & Controls */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between pb-5 border-b border-white/10 gap-4 mb-6">
        <div className="flex items-center gap-3.5">
          <div className="p-3 rounded-2xl bg-cyan-500/20 border border-cyan-500/30 text-cyan-300">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-[20px] sm:text-[22px] font-semibold text-white tracking-normal">
              Retinal Visualization Suite
            </h3>
            <p className="text-[14px] font-normal text-slate-300 mt-0.5 tracking-normal">
              Multi-perspective retinal imaging and clinical overlays
            </p>
          </div>
        </div>

        {/* View Switcher Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 bg-black/40 p-1.5 rounded-2xl border border-white/10">
          {views.map((v) => {
            if (!v.available) return null;
            const isActive = activeView === v.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setActiveView(v.id)}
                className={cn(
                  "px-3.5 py-2 rounded-xl text-[13.5px] font-medium transition-all flex items-center gap-2 tracking-normal",
                  isActive
                    ? "bg-cyan-500 text-black font-semibold shadow-[0_0_15px_rgba(6,182,212,0.4)]"
                    : "text-slate-300 hover:text-white hover:bg-white/10"
                )}
              >
                <span>{v.label}</span>
                {v.badge && (
                  <span
                    className={cn(
                      "text-[12px] px-2 py-0.5 rounded-full font-semibold tabular-nums",
                      isActive ? "bg-black/30 text-white" : "bg-cyan-500/30 text-cyan-200"
                    )}
                  >
                    {v.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Active Image Viewport */}
        <div className="lg:col-span-7 flex flex-col justify-start">
          <div className="relative w-full aspect-square bg-black/50 rounded-2xl overflow-hidden border border-white/10 group flex items-center justify-center">
            {activeSrc ? (
              <>
                <img
                  src={activeSrc}
                  alt={`Visualization - ${activeView}`}
                  className="w-full h-full object-contain transition-transform duration-500 group-hover:scale-[1.01]"
                />

                <button
                  type="button"
                  onClick={() => setMaximizedImg(activeSrc)}
                  aria-label="Enlarge active visualization"
                  className="absolute bottom-4 right-4 p-2.5 rounded-full bg-black/70 hover:bg-black/90 border border-white/30 text-white shadow-lg backdrop-blur-md transition-all hover:scale-105"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>

                <div className="absolute top-4 left-4 px-3.5 py-1.5 rounded-full bg-black/70 border border-white/20 text-[13px] font-medium text-white/95 backdrop-blur-md">
                  {activeView === "original" && "Original Fundus"}
                  {activeView === "yolo" && "Focal Lesion Detection"}
                  {activeView === "gradcam" && "Retinal Attention Map"}
                  {activeView === "segformer" && "Lesion Area Mapping"}
                  {activeView === "vessels" && "Retinal Vascular Morphometry"}
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center gap-3 text-slate-400 p-6 text-center">
                <AlertTriangle className="w-10 h-10 text-amber-400/60" />
                <p className="text-sm">Visualization not generated for this scan</p>
              </div>
            )}
          </div>

          {/* Thumbnail Switcher */}
          <div className="grid grid-cols-5 gap-2 mt-4">
            {views.map((v) => {
              if (!v.available) return null;
              const isActive = activeView === v.id;
              let thumbSrc = formatImageSrc(originalImg);
              if (v.id === "yolo" && yoloImg) thumbSrc = formatImageSrc(yoloImg);
              if (v.id === "gradcam" && gradcamImg) thumbSrc = formatImageSrc(gradcamImg);
              if (v.id === "segformer" && segformerImg) thumbSrc = formatImageSrc(segformerImg);
              if (v.id === "vessels" && vesselImg) thumbSrc = formatImageSrc(vesselImg);

              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setActiveView(v.id)}
                  className={cn(
                    "relative aspect-square rounded-xl overflow-hidden border transition-all p-0.5",
                    isActive
                      ? "border-cyan-400 ring-2 ring-cyan-400/30 scale-105"
                      : "border-white/10 opacity-70 hover:opacity-100 hover:border-white/30"
                  )}
                >
                  {thumbSrc ? (
                    <img
                      src={thumbSrc}
                      alt={v.label}
                      className="w-full h-full object-cover rounded-lg"
                    />
                  ) : (
                    <div className="w-full h-full bg-white/5 flex items-center justify-center text-[11px] text-slate-400">
                      N/A
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Column: Contextual Clinical Findings */}
        <div className="lg:col-span-5 flex flex-col justify-start bg-black/40 rounded-2xl p-6 sm:p-7 border border-white/10 space-y-5">
          <AnimatePresence mode="wait">
            {/* VIEW 1: ORIGINAL FUNDUS */}
            {activeView === "original" && (
              <motion.div
                key="original"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                className="space-y-4"
              >
                <div className="border-b border-white/10 pb-3">
                  <span className="text-[12.5px] uppercase tracking-normal text-cyan-300 font-medium">
                    Baseline Image
                  </span>
                  <h4 className="text-[18px] sm:text-[19px] font-semibold text-white mt-0.5 tracking-normal">
                    Retinal Fundus Photography
                  </h4>
                </div>

                <div className="space-y-4 text-slate-100 leading-[1.65]">
                  <div className="p-4 rounded-xl bg-white/5 border border-white/5 space-y-2">
                    <span className="text-[12.5px] font-medium text-slate-300 uppercase tracking-normal block">
                      Image Quality
                    </span>
                    <div className="flex items-center justify-between">
                      <span className="text-white font-medium text-[14.5px]">Usability:</span>
                      <span className="px-3 py-1 rounded-md bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30 text-[13.5px]">
                        {result.quality?.quality_label || "Usable"}
                      </span>
                    </div>
                    {result.quality?.confidence && (
                      <p className="text-[13px] text-slate-300 tabular-nums">
                        Confidence: {(result.quality.confidence * 100).toFixed(1)}%
                      </p>
                    )}
                  </div>

                  <p className="text-[15px] text-slate-100 font-normal leading-[1.65] tracking-normal">
                    Posterior pole fundus view capturing the optic disc margin, temporal macula, and primary retinal vascular arcades.
                  </p>
                </div>
              </motion.div>
            )}

            {/* VIEW 2: FOCAL LESION DETECTION */}
            {activeView === "yolo" && (
              <motion.div
                key="yolo"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                className="space-y-4"
              >
                <div className="border-b border-white/10 pb-3 flex items-center justify-between">
                  <div>
                    <span className="text-[12.5px] uppercase tracking-normal text-indigo-300 font-medium">
                      YOLOv11x Lesions
                    </span>
                    <h4 className="text-[18px] sm:text-[19px] font-semibold text-white mt-0.5 tracking-normal">
                      Focal Lesion Detection
                    </h4>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 text-[13px] font-semibold tabular-nums">
                    {yoloBoxes.length} {yoloBoxes.length === 1 ? "Lesion" : "Lesions"}
                  </span>
                </div>

                <div className="space-y-4">
                  {yoloBoxes.length === 0 ? (
                    <div className="p-4 sm:p-5 rounded-xl bg-white/5 border border-white/5 space-y-2">
                      <div className="flex items-center gap-2 text-emerald-400 text-[15px] font-semibold">
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                        <span>No Focal Lesions Detected</span>
                      </div>
                      <p className="text-[15px] text-slate-100 font-normal leading-[1.65] tracking-normal">
                        No microaneurysms, hemorrhages, or hard exudates were detected above screening thresholds.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                      {yoloBoxes.map((box, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between text-[14.5px]"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-indigo-400 shrink-0" />
                            <span className="font-medium text-white">
                              {box.label}
                            </span>
                          </div>
                          <span className="tabular-nums text-cyan-300 font-semibold">
                            {(box.confidence * 100).toFixed(1)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {/* VIEW 3: RETINAL ATTENTION MAP */}
            {activeView === "gradcam" && (
              <motion.div
                key="gradcam"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                className="space-y-4"
              >
                <div className="border-b border-white/10 pb-3">
                  <span className="text-[12.5px] uppercase tracking-normal text-rose-300 font-medium">
                    Grad-CAM Saliency
                  </span>
                  <h4 className="text-[18px] sm:text-[19px] font-semibold text-white mt-0.5 tracking-normal">
                    Retinal Attention Map
                  </h4>
                </div>

                <div className="space-y-4 leading-[1.65]">
                  <p className="text-[15px] text-slate-100 font-normal leading-[1.65] tracking-normal">
                    Highlights retinal regions with the strongest influence on the screening assessment.
                  </p>

                  <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-2.5 text-[14.5px]">
                    <span className="font-medium text-slate-200 uppercase tracking-normal block text-[12.5px]">
                      Color Key
                    </span>
                    <div className="flex items-center gap-2.5">
                      <div className="w-3.5 h-3.5 rounded-full bg-gradient-to-r from-red-500 to-amber-400 shrink-0" />
                      <span className="text-slate-100 font-normal">
                        <strong className="font-semibold">Red / Orange:</strong> Higher screening influence
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <div className="w-3.5 h-3.5 rounded-full bg-gradient-to-r from-blue-700 to-cyan-500 shrink-0" />
                      <span className="text-slate-200 font-normal">
                        <strong className="font-semibold">Blue / Indigo:</strong> Lower baseline context
                      </span>
                    </div>
                  </div>

                  <p className="text-[14px] text-slate-300 font-normal leading-[1.65] tracking-normal">
                    Intended to support visual review alongside the fundus photograph; does not independently confirm tissue pathology.
                  </p>
                </div>
              </motion.div>
            )}

            {/* VIEW 4: LESION AREA MAPPING */}
            {activeView === "segformer" && (
              <motion.div
                key="segformer"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                className="space-y-4"
              >
                <div className="border-b border-white/10 pb-3 flex items-center justify-between">
                  <div>
                    <span className="text-[12.5px] uppercase tracking-normal text-emerald-300 font-medium">
                      SegFormer Masks
                    </span>
                    <h4 className="text-[18px] sm:text-[19px] font-semibold text-white mt-0.5 tracking-normal">
                      Lesion Area Mapping
                    </h4>
                  </div>
                  <span
                    className={cn(
                      "px-3 py-1 rounded-full text-[13px] font-semibold border",
                      segSummary?.has_lesions
                        ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                        : "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                    )}
                  >
                    {segSummary?.has_lesions ? "Lesions Present" : "No Lesions"}
                  </span>
                </div>

                <div className="space-y-4 text-slate-100">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 text-center">
                      <span className="text-[12.5px] text-slate-300 block font-medium">Lesion Area Ratio</span>
                      <span className="text-[20px] font-semibold text-cyan-300 tabular-nums">
                        {segAvailable ? probabilityPercent(segSummary?.lesion_ratio, 2) : "0.0%"}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 text-center">
                      <span className="text-[12.5px] text-slate-300 block font-medium">Mapped Area</span>
                      <span className="text-[20px] font-semibold text-white tabular-nums">
                        {segAvailable && typeof segSummary?.lesion_pixels === "number"
                          ? `${segSummary.lesion_pixels} px`
                          : "0 px"}
                      </span>
                    </div>
                  </div>

                  {segFindings && segFindings.length > 0 && (
                    <div className="space-y-2 max-h-[140px] overflow-y-auto pr-1">
                      {segFindings
                        .filter((f) => f.pixels > 0)
                        .map((f) => (
                          <div
                            key={f.class}
                            className="p-2.5 rounded-lg bg-white/5 flex items-center justify-between text-[14.5px]"
                          >
                            <span className="text-slate-100 font-medium">
                              {LESION_CLASS_NAMES[f.class] || f.class}
                            </span>
                            <span className="tabular-nums text-cyan-200 font-semibold">
                              {f.pixels} px ({probabilityPercent(f.area_fraction, 2)})
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {/* VIEW 5: RETINAL VASCULAR MORPHOMETRY */}
            {activeView === "vessels" && (
              <motion.div
                key="vessels"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                className="space-y-4"
              >
                <div className="border-b border-white/10 pb-3">
                  <h4 className="text-[18px] sm:text-[19px] font-semibold text-white tracking-normal">
                    Retinal Vascular Morphometry
                  </h4>
                </div>

                <div className="space-y-4 text-slate-100 leading-[1.65]">
                  {vascular ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                        <span className="text-[12px] text-slate-300 block font-medium">
                          Vessel Area Density
                        </span>
                        <span className="text-[18px] font-semibold text-cyan-300 tabular-nums">
                          {fmtVad(vascular.vad)}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                        <span className="text-[12px] text-slate-300 block font-medium">
                          Vessel Length Density
                        </span>
                        <span className="text-[18px] font-semibold text-cyan-300 tabular-nums">
                          {fmtMetric(vascular.vld, 4)}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                        <span className="text-[12px] text-slate-300 block font-medium">
                          Fractal Dimension (D0)
                        </span>
                        <span className="text-[17px] font-semibold text-white tabular-nums">
                          {fmtMetric(vascular.fractal_dimension_skeleton, 3)}
                        </span>
                        <span className="text-[12px] text-slate-400 tabular-nums block">
                          R² = {fmtMetric(vascular.r_squared, 3)}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                        <span className="text-[12px] text-slate-300 block font-medium">
                          Vessel Tortuosity
                        </span>
                        <span className="text-[17px] font-semibold text-white tabular-nums">
                          {fmtMetric(vascular.tortuosity_wmean, 4)}
                        </span>
                        <span className="text-[12px] text-slate-400 tabular-nums block">
                          Median: {fmtMetric(vascular.tortuosity_median, 4)}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                        <span className="text-[12px] text-slate-300 block font-medium">
                          Mean Caliber (% FOV)
                        </span>
                        <span className="text-[17px] font-semibold text-white tabular-nums">
                          {fmtMetric(vascular.mean_caliber_fov_pct, 2, "%")}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                        <span className="text-[12px] text-slate-300 block font-medium">
                          Excluded Lesion Area
                        </span>
                        <span className="text-[17px] font-semibold text-white tabular-nums">
                          {typeof vascular.excluded_lesion_px === "number" &&
                          Number.isFinite(vascular.excluded_lesion_px)
                            ? `${vascular.excluded_lesion_px} px`
                            : "N/A"}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[14.5px] text-slate-300 font-normal leading-[1.65]">
                      Quantitative vascular morphometry metrics are not available for this examination.
                    </p>
                  )}

                  {/* Knudtson Zone B AVR Card (Measured or Explicit Abstention) */}
                  {(() => {
                    const avr = vascular?.avr;
                    const status = avr?.status ?? "UNAVAILABLE";
                    const isMeasured =
                      status === "measured" &&
                      typeof avr?.avr === "number" &&
                      Number.isFinite(avr.avr);
                    const statusLabels: Record<string, string> = {
                      measured: "Measured",
                      insufficient_zone_b_coverage: "Abstained — Clipped Zone B (<90% FOV)",
                      insufficient_vessels: "Abstained — Fewer Than 6 A / 6 V",
                      disc_unavailable: "Abstained — Optic Disc Unavailable",
                      invalid_fundus: "Abstained — Invalid Fundus Field",
                      UNAVAILABLE: "Not Assessed",
                    };
                    const statusLabel = statusLabels[status] || `Abstained (${status})`;
                    const covPct =
                      typeof avr?.zone_b_fov_fraction === "number" &&
                      Number.isFinite(avr.zone_b_fov_fraction)
                        ? `${(avr.zone_b_fov_fraction * 100).toFixed(1)}%`
                        : null;

                    if (isMeasured && avr) {
                      return (
                        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold uppercase tracking-normal text-emerald-300">
                              Knudtson Zone B AVR
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 text-[12px] font-semibold">
                              Measured
                            </span>
                          </div>
                          <div className="flex items-baseline justify-between">
                            <span className="text-[28px] font-bold text-white tabular-nums">
                              {avr.avr!.toFixed(3)}
                            </span>
                            <span className="text-[13px] text-slate-200 tabular-nums">
                              CRAE {fmtMetric(avr.crae_px, 2)} px · CRVE {fmtMetric(avr.crve_px, 2)} px
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-slate-300 tabular-nums">
                            <span>
                              Vessels: {avr.artery_candidates ?? 0} A / {avr.vein_candidates ?? 0} V
                            </span>
                            {covPct && <span>Zone B FOV: {covPct}</span>}
                          </div>
                          <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-3 text-[12px] text-slate-300">
                            <span className="flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full bg-[#ff4b4b]" /> Arteries
                            </span>
                            <span className="flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full bg-[#46a5ff]" /> Veins
                            </span>
                            <span className="flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full bg-[#ffe36a]" /> Zone B (0.5–1.0 DD)
                            </span>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-semibold uppercase tracking-normal text-amber-300">
                            Knudtson Zone B AVR
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-500/40 text-[11.5px] font-semibold">
                            {statusLabel}
                          </span>
                        </div>
                        <p className="text-[13px] text-slate-200 leading-[1.5]">
                          {avr?.reason ||
                            "Arteriovenous ratio abstained because protocol criteria were not satisfied."}
                        </p>
                        {(covPct ||
                          typeof avr?.artery_candidates === "number" ||
                          typeof avr?.vein_candidates === "number") && (
                          <div className="flex flex-wrap items-center gap-3 text-[12px] text-slate-300 tabular-nums pt-0.5">
                            {covPct && <span>Zone B FOV: {covPct}</span>}
                            {typeof avr?.artery_candidates === "number" &&
                              typeof avr?.vein_candidates === "number" && (
                                <span>
                                  Candidates: {avr.artery_candidates} A / {avr.vein_candidates} V
                                </span>
                              )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom Helper */}
          <div className="pt-3.5 border-t border-white/10 flex items-center justify-between text-[13px] text-slate-400 font-normal">
            <span>Select view to inspect</span>
            <span>Cardio Vision AI</span>
          </div>
        </div>
      </div>

      {/* Enlarged Modal */}
      <AnimatePresence>
        {maximizedImg && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 backdrop-blur-md p-4 sm:p-8"
            onClick={() => setMaximizedImg(null)}
          >
            <button
              type="button"
              aria-label="Close enlarged visualization"
              onClick={() => setMaximizedImg(null)}
              className="absolute top-6 right-6 z-50 p-3 rounded-full bg-white/10 hover:bg-white/25 border border-white/20 text-white transition-colors"
            >
              <X className="w-6 h-6" />
            </button>
            <motion.div
              initial={{ scale: 0.95 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.95 }}
              className="relative max-w-full max-h-full flex items-center justify-center"
              onClick={(e) => e.stopPropagation()}
            >
              <img
                src={maximizedImg}
                alt="Enlarged Visualization"
                className="max-h-[90vh] max-w-[90vw] object-contain rounded-2xl shadow-2xl"
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
