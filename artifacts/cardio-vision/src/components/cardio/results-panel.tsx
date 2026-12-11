import React from "react";
import { motion, Variants } from "framer-motion";
import { RefreshCcw, CheckCircle2, AlertTriangle } from "lucide-react";
import { MedicalCouncilPanel } from "@/components/cardio/medical-council-panel";
import { CardioAssessmentCard } from "@/components/cardio/cardio-assessment-card";
import { RetinalAssessmentCard } from "@/components/cardio/retinal-assessment-card";
import { RetinalVisualizationSuite } from "@/components/cardio/retinal-visualization-suite";
import { StructuredMedicalReport } from "@/components/cardio/structured-medical-report";
import { cn } from "@/lib/utils";
import type { PartialAnalysis } from "@/hooks/use-analyze-stream";
import { useLanguage } from "@/lib/language-context";

interface ResultsPanelProps {
  result: PartialAnalysis;
  onReset: () => void;
  insightsLoading?: boolean;
  originalImage: string | null;
}

const getSeverityAccent = (diag: string = "Normal") => {
  const d = diag.toLowerCase();
  if (d.includes("normal")) return { color: "#10b981", border: "border-emerald-500/30" };
  if (d.includes("mild")) return { color: "#eab308", border: "border-yellow-500/30" };
  if (d.includes("moderate")) return { color: "#f97316", border: "border-orange-500/30" };
  if (d.includes("severe")) return { color: "#ef4444", border: "border-red-500/30" };
  return { color: "#e11d48", border: "border-rose-500/30" };
};

export function ResultsPanel({
  result,
  onReset,
  insightsLoading = false,
  originalImage,
}: ResultsPanelProps) {
  const { lang, t } = useLanguage();
  const accent = getSeverityAccent(result.diagnosis ?? "Normal");

  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1,
        delayChildren: 0.15,
      },
    },
  };

  const itemVariants: Variants = {
    hidden: { opacity: 0, y: 20 },
    show: {
      opacity: 1,
      y: 0,
      transition: {
        type: "spring",
        stiffness: 90,
        damping: 15,
      },
    },
  };

  const qualityLabel = result.quality?.quality_label || "Passed";
  const isShadowFlagged = qualityLabel === "Reject" || Boolean(result.quality?.eyeq_shadow_rejected);
  const isUsableQuality = qualityLabel === "Usable";
  const qualityDisplayLabel = isShadowFlagged
    ? "Suboptimal"
    : qualityLabel;
  const qualityConfidence =
    result.quality?.confidence !== undefined && result.quality?.confidence !== null
      ? (result.quality.confidence * 100).toFixed(0)
      : null;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.98, y: 20 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98, y: -20 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className={cn(
        "w-full bg-card/60 backdrop-blur-2xl rounded-[2.5rem] p-6 sm:p-10 md:p-12 mb-10 overflow-hidden relative border",
        accent.border,
        lang === "ar" ? "font-arabic" : "font-sans"
      )}
      dir={lang === "ar" ? "rtl" : "ltr"}
    >
      {/* 1. Header Bar with High-Contrast Branding & Image Quality Indicator */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-8 pb-6 border-b border-white/10 gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl sm:text-3xl font-semibold text-white tracking-normal">
              Cardio Vision AI
            </h2>

            {/* Image Quality Badge */}
            <div
              className={cn(
                "flex items-center gap-1.5 px-3 py-1 rounded-full text-[13px] sm:text-[14px] font-medium border",
                isShadowFlagged
                  ? "bg-amber-500/15 border-amber-500/35 text-amber-200"
                  : isUsableQuality
                    ? "bg-yellow-500/10 border-yellow-500/25 text-yellow-200"
                    : "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
              )}
            >
              {isShadowFlagged ? (
                <AlertTriangle className="w-4 h-4 text-amber-400" />
              ) : (
                <CheckCircle2
                  className={cn(
                    "w-4 h-4",
                    isUsableQuality ? "text-yellow-400" : "text-emerald-400"
                  )}
                />
              )}
              <span>Image Quality: {qualityDisplayLabel}</span>
              {qualityConfidence && (
                <span
                  className={cn(
                    "tabular-nums text-[12.5px] sm:text-[13px]",
                    isShadowFlagged
                      ? "text-amber-300/80"
                      : isUsableQuality
                        ? "text-yellow-300/80"
                        : "text-emerald-400/80"
                  )}
                >
                  ({qualityConfidence}%)
                </span>
              )}
            </div>
          </div>

          <p className="text-slate-300 mt-2 text-[14px] sm:text-[15px] leading-relaxed font-normal tracking-normal">
            Retinal Screening &amp; Exploratory Cardiovascular Associations
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onReset}
            className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-semibold text-[14px] transition-all flex items-center gap-2 shadow-sm"
          >
            <RefreshCcw className="w-4 h-4" />
            <span>{t("newScan")}</span>
          </button>
        </div>
      </div>

      {isShadowFlagged && result.quality?.quality_warning && (
        <div className="mb-6 px-4 py-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-[13px] sm:text-[14px] flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{result.quality.quality_warning}</span>
        </div>
      )}

      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="show"
        className="flex flex-col gap-8"
      >
        {/* 2. PRIMARY RESULTS: Two Prominent Bento Cards (Card A & Card B) */}
        <motion.div
          variants={itemVariants}
          className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch"
        >
          {/* Bento Card A: Cardiovascular AI Analysis */}
          <CardioAssessmentCard
            cvd={result.cvd_experimental}
            className="w-full"
          />

          {/* Bento Card B: Retinal Assessment with Embedded Confidence Breakdown */}
          <RetinalAssessmentCard
            diagnosis={result.diagnosis}
            confidence={result.confidence}
            allProbs={(result as any).all_probs}
            className="w-full"
          />
        </motion.div>

        {/* 3. INTEGRATED RETINAL VISUALIZATION SUITE */}
        <motion.div variants={itemVariants} className="w-full">
          <RetinalVisualizationSuite
            result={result}
            originalImage={originalImage}
          />
        </motion.div>

        {/* 4. PROFESSIONAL MEDICAL PRESENTATION (5 Structured Sections) */}
        <motion.div variants={itemVariants} className="w-full">
          <StructuredMedicalReport
            key={result.report_id ?? "active-report"}
            result={result}
          />
        </motion.div>

        {/* 5. MEDICAL ADVISORY COUNCIL INTERACTION */}
        {!insightsLoading && result.reportToken && (
          <motion.div variants={itemVariants} className="w-full">
            <MedicalCouncilPanel
              key={result.report_id ?? "active-council"}
              result={result}
            />
          </motion.div>
        )}
      </motion.div>
    </motion.div>
  );
}
