import React from "react";
import { motion } from "framer-motion";
import { Info, HelpCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface ConfidenceBreakdownProps {
  allProbs?: Record<string, number>;
  winner: string;
}

const CLASS_NAMES = ["Normal", "Mild", "Moderate", "Severe", "Proliferative"];

const labelsEn: Record<string, string> = {
  Normal: "Normal",
  Mild: "Mild DR",
  Moderate: "Moderate DR",
  Severe: "Severe DR",
  Proliferative: "Proliferative DR",
};

const colorsMap: Record<string, { bar: string; glow: string; text: string }> = {
  Normal: { bar: "bg-emerald-500", glow: "shadow-[0_0_15px_rgba(16,185,129,0.5)]", text: "text-emerald-400" },
  Mild: { bar: "bg-yellow-500", glow: "shadow-[0_0_15px_rgba(234,179,8,0.5)]", text: "text-yellow-400" },
  Moderate: { bar: "bg-orange-500", glow: "shadow-[0_0_15px_rgba(249,115,22,0.5)]", text: "text-orange-400" },
  Severe: { bar: "bg-red-500", glow: "shadow-[0_0_15px_rgba(239,68,68,0.5)]", text: "text-red-400" },
  Proliferative: { bar: "bg-rose-600", glow: "shadow-[0_0_15px_rgba(225,29,72,0.6)]", text: "text-rose-400" },
};

export function ConfidenceBreakdown({ allProbs, winner }: ConfidenceBreakdownProps) {
  const valid =
    allProbs &&
    CLASS_NAMES.every(
      (name) =>
        typeof allProbs[name] === "number" &&
        Number.isFinite(allProbs[name]) &&
        allProbs[name] >= 0 &&
        allProbs[name] <= 1
    ) &&
    Math.abs(CLASS_NAMES.reduce((sum, name) => sum + allProbs[name], 0) - 1) < 0.001;

  if (!valid) return <p className="p-4 text-sm text-slate-400">Model probabilities unavailable</p>;
  const probs = allProbs!;

  const tooltipText = "Model confidence distribution across diabetic retinopathy stages.";

  return (
    <div className="bg-black/30 p-4 sm:p-5 rounded-2xl border border-white/10 w-full font-sans" dir="ltr">
      {/* Header */}
      <div className="flex justify-between items-center mb-4 border-b border-white/10 pb-2.5">
        <h4 className="text-[15px] sm:text-[16px] font-bold text-white flex items-center gap-2">
          <span>AI Confidence Breakdown</span>
        </h4>

        {/* Tooltip Icon & Popover */}
        <div className="relative group cursor-pointer">
          <HelpCircle className="w-4 h-4 text-slate-400 hover:text-white transition-colors" />
          <div
            className={cn(
              "absolute bottom-full mb-2 w-64 p-3 bg-black/95 backdrop-blur-md text-[13px] text-slate-200 rounded-xl border border-white/20 shadow-2xl transition-all duration-300 opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 z-50 leading-relaxed right-0 origin-bottom-right"
            )}
          >
            <div className="flex gap-2 items-start">
              <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
              <p>{tooltipText}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Bars list */}
      <div className="space-y-3.5">
        {CLASS_NAMES.map((name) => {
          const rawVal = probs[name] ?? 0;
          const percent = rawVal * 100;
          const isWinner = name.toLowerCase() === winner.toLowerCase();
          const colors = colorsMap[name] || colorsMap.Normal;

          return (
            <div key={name} className="space-y-1.5">
              <div className="flex justify-between items-center text-[14px] sm:text-[15px]">
                <span
                  className={cn(
                    "transition-colors duration-200",
                    isWinner ? cn(colors.text, "font-bold text-[15px]") : "text-slate-200 font-medium text-[14px]"
                  )}
                >
                  {labelsEn[name] || name}
                </span>
                <span
                  dir="ltr"
                  className={cn(
                    "font-sans tabular-nums transition-colors duration-200 shrink-0 text-right flex items-center justify-end gap-[1px]",
                    isWinner ? cn(colors.text, "font-semibold text-[15px]") : "text-slate-200 font-medium text-[14px]"
                  )}
                >
                  <span>{percent.toFixed(1)}</span>
                  <span>%</span>
                </span>
              </div>

              {/* Progress track */}
              <div className="h-3 w-full bg-black/40 rounded-full overflow-hidden border border-white/10 relative">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${percent}%` }}
                  transition={{ duration: 1.0, ease: "easeOut", delay: 0.05 }}
                  className={cn(
                    "absolute top-0 bottom-0 rounded-full transition-all duration-500 left-0",
                    colors.bar,
                    isWinner && colors.glow
                  )}
                  style={{
                    boxShadow: isWinner ? `0 0 10px ${colors.glow}` : undefined,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
