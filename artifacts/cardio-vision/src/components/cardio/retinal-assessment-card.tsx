import React from "react";
import { motion } from "framer-motion";
import { Eye, ShieldCheck, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { ConfidenceBreakdown } from "./confidence-breakdown";

interface RetinalAssessmentCardProps {
  diagnosis?: string;
  confidence?: number | null;
  allProbs?: Record<string, number>;
  source?: string;
  className?: string;
}

const getSeverityTheme = (diag: string = "Normal") => {
  const d = diag.toLowerCase();
  if (d.includes("normal")) {
    return {
      name: "Normal",
      gradeNum: "0",
      badgeColor: "bg-emerald-500/20 border-emerald-500/40 text-emerald-300",
      glowColor: "shadow-[0_0_20px_rgba(16,185,129,0.25)]",
      textColor: "text-emerald-400",
      description: "No apparent diabetic retinopathy lesions detected.",
    };
  }
  if (d.includes("mild")) {
    return {
      name: "Mild",
      gradeNum: "1",
      badgeColor: "bg-yellow-500/20 border-yellow-500/40 text-yellow-300",
      glowColor: "shadow-[0_0_20px_rgba(234,179,8,0.25)]",
      textColor: "text-yellow-400",
      description: "Microaneurysms only. Early microvascular changes.",
    };
  }
  if (d.includes("moderate")) {
    return {
      name: "Moderate",
      gradeNum: "2",
      badgeColor: "bg-orange-500/20 border-orange-500/40 text-orange-300",
      glowColor: "shadow-[0_0_20px_rgba(249,115,22,0.25)]",
      textColor: "text-orange-400",
      description: "Microaneurysms, hemorrhages, or hard exudates present.",
    };
  }
  if (d.includes("severe")) {
    return {
      name: "Severe",
      gradeNum: "3",
      badgeColor: "bg-red-500/20 border-red-500/40 text-red-300",
      glowColor: "shadow-[0_0_20px_rgba(239,68,68,0.25)]",
      textColor: "text-red-400",
      description: "Severe hemorrhages, venous beading, or IRMA detected.",
    };
  }
  return {
    name: "Proliferative",
    gradeNum: "4",
    badgeColor: "bg-rose-500/25 border-rose-500/50 text-rose-300",
    glowColor: "shadow-[0_0_25px_rgba(225,29,72,0.35)]",
    textColor: "text-rose-400",
    description: "Neovascularization or vitreous hemorrhage detected.",
  };
};

export function RetinalAssessmentCard({
  diagnosis = "Normal",
  confidence,
  allProbs,
  className,
}: RetinalAssessmentCardProps) {
  const theme = getSeverityTheme(diagnosis);
  const confPct =
    confidence !== null && confidence !== undefined
      ? (confidence <= 1 ? confidence * 100 : confidence).toFixed(1)
      : null;

  const rawLeader = allProbs
    ? Object.entries(allProbs).reduce<{ label: string; prob: number } | null>(
        (best, [label, prob]) =>
          typeof prob === "number" && Number.isFinite(prob) && (!best || prob > best.prob)
            ? { label, prob }
            : best,
        null
      )
    : null;
  const isWeightedEscalation = Boolean(rawLeader && rawLeader.label !== diagnosis);

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "bg-white/5 rounded-[2rem] p-6 sm:p-7 border border-white/10 shadow-[0_8px_30px_rgba(0,0,0,0.2)] backdrop-blur-md flex flex-col justify-between transition-all duration-300 hover:border-emerald-500/30",
        className
      )}
    >
      <div className="flex flex-col justify-between h-full">
        {/* Card Header */}
        <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-5">
          <div className="flex items-center gap-3.5">
            <div className="p-3 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-400">
              <Eye className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-[20px] sm:text-[22px] font-semibold text-white tracking-normal">
                Retinal Assessment
              </h3>
              <p className="text-[14px] font-normal text-slate-300 mt-0.5 tracking-normal">
                Diabetic Retinopathy Classification
              </p>
            </div>
          </div>
        </div>

        {/* Primary Classification Result */}
        <div className="p-5 sm:p-6 rounded-2xl bg-black/40 border border-white/10 mb-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <span className="text-[12.5px] font-medium text-slate-300 uppercase tracking-normal block">
              Predicted Diabetic Retinopathy Grade
            </span>
            <div className="flex items-baseline gap-3">
              <span className={cn("text-[28px] sm:text-[32px] font-semibold font-sans tracking-normal", theme.textColor)}>
                {diagnosis}
              </span>
              <span className={cn("text-[12.5px] font-semibold px-3 py-0.5 rounded-full border tabular-nums", theme.badgeColor)}>
                Grade {theme.gradeNum}
              </span>
            </div>
            <p className="text-[15px] text-slate-100 pt-1 leading-[1.6] font-normal tracking-normal">
              {theme.description}
            </p>
          </div>

          {/* Model Confidence Metric */}
          <div
            className="flex flex-col items-start sm:items-end p-3.5 rounded-xl bg-white/5 border border-white/10 shrink-0 min-w-[130px]"
            title={
              isWeightedEscalation && rawLeader
                ? `Sensitivity calibration escalated ${diagnosis} (${confPct}%) above baseline ${rawLeader.label} (${(rawLeader.prob * 100).toFixed(1)}%).`
                : "Automated model confidence for the selected diabetic retinopathy stage."
            }
          >
            <span className="text-[12.5px] uppercase font-medium text-slate-300 tracking-normal">
              Confidence
            </span>
            <span className="text-[26px] sm:text-[30px] font-semibold font-sans tabular-nums text-white">
              {confPct ? `${confPct}%` : "N/A"}
            </span>
            <span className="text-[12.5px] text-slate-400 mt-0.5 font-normal tracking-normal">
              {isWeightedEscalation && rawLeader
                ? `Escalated from ${rawLeader.label} ${(rawLeader.prob * 100).toFixed(1)}%`
                : "Model confidence"}
            </span>
          </div>
        </div>

        {/* Embedded AI Confidence Breakdown */}
        <div className="mb-4">
          <div className="text-[12.5px] font-medium text-slate-300 uppercase tracking-normal mb-2.5 flex items-center justify-between">
            <span>Probability Distribution (5 Classes)</span>
            <span className="text-[12.5px] text-slate-400 font-normal">All Classes</span>
          </div>
          {allProbs ? (
            <div className="rounded-2xl bg-black/30 p-1 border border-white/5">
              <ConfidenceBreakdown allProbs={allProbs} winner={diagnosis} />
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-black/20 text-[14px] text-slate-400 text-center">
              Probability breakdown unavailable
            </div>
          )}
        </div>

        {/* Clinical Scale Footer */}
        <div className="pt-3.5 border-t border-white/10 flex items-center justify-between text-[13px] text-slate-400 font-normal">
          <span>On-Device Retinal Screening</span>
          <span className="text-slate-400">ICDR Clinical Scale</span>
        </div>
      </div>
    </motion.div>
  );
}
