import React from "react";
import { motion } from "framer-motion";
import { Heart, Info } from "lucide-react";
import type { CvdResult, FeatureContribution } from "@/hooks/use-analyze-stream";
import { cn } from "@/lib/utils";

interface CardioAssessmentCardProps {
  cvd?: CvdResult;
  className?: string;
}

function formatContributionLabel(item: FeatureContribution): string {
  const raw = String(item.label || item.feature || "").trim();
  const lower = raw.toLowerCase();
  if (lower.includes("retfound") || lower.includes("retinal") || lower.includes("logit")) {
    return "Retinal Signal";
  }
  if (lower === "sex_male" || lower.includes("sex")) {
    return "Sex";
  }
  if (lower === "age") {
    return "Age";
  }
  return raw;
}

export function CardioAssessmentCard({ cvd, className }: CardioAssessmentCardProps) {
  const imageRetfound = cvd?.image_retfound;
  const clinicalTabular = cvd?.clinical_tabular;
  const multimodalFusion = cvd?.multimodal_fusion;

  const targets = imageRetfound?.targets || (cvd as any)?.targets || {};

  const formatTargetPct = (
    branchTargets: Record<string, { score?: number | null; score_pct?: number | null }> | undefined,
    key: string
  ) => {
    const target = branchTargets?.[key];
    if (!target || target.score === null || target.score === undefined) return "N/A";
    const scoreVal = typeof target.score === "number" ? target.score : 0;
    const scorePct = target.score_pct ?? scoreVal * 100;
    return `${Number(scorePct).toFixed(1)}%`;
  };

  const cvdScore = formatTargetPct(targets, "CVD");
  const cadScore = formatTargetPct(targets, "CAD");
  const strokeScore = formatTargetPct(targets, "Stroke");

  const clinicalCalculated = clinicalTabular?.status === "CALCULATED";
  const clinicalInvalid = clinicalTabular?.status === "ERROR";
  const fusionCalculated = multimodalFusion?.status === "CALCULATED";
  const fusionNoDemo = fusionCalculated && multimodalFusion?.mode === "no_demographics";
  const providedAge = cvd?.clinical_inputs?.age;
  const ageOutOfRange =
    typeof providedAge === "number" && (providedAge < 0 || providedAge > 120);

  const clinicalStatusLabel = clinicalCalculated
    ? "Available"
    : clinicalInvalid
      ? ageOutOfRange
        ? "Age out of range"
        : "Invalid age/sex"
      : "Not Provided";

  const fusionStatusLabel = fusionCalculated
    ? fusionNoDemo
      ? "Retinal-Only"
      : "Available"
    : "Unavailable";

  const formatBranchSummary = (
    branchTargets: Record<string, { score?: number | null; score_pct?: number | null }> | undefined
  ) =>
    `CVD ${formatTargetPct(branchTargets, "CVD")} · CAD ${formatTargetPct(branchTargets, "CAD")} · Stroke ${formatTargetPct(branchTargets, "Stroke")}`;

  const getTargetContributions = (targetKey: "CVD" | "CAD" | "Stroke"): FeatureContribution[] => {
    const fromRoot = multimodalFusion?.top_contributions?.[targetKey];
    if (Array.isArray(fromRoot) && fromRoot.length > 0) return fromRoot;
    const fromTarget = multimodalFusion?.targets?.[targetKey]?.top_contributions;
    if (Array.isArray(fromTarget) && fromTarget.length > 0) return fromTarget;
    return [];
  };

  const fusionTargetsWithContribs = fusionCalculated
    ? (["CVD", "CAD", "Stroke"] as const)
        .map((key) => ({ key, items: getTargetContributions(key).slice(0, 3) }))
        .filter((entry) => entry.items.length > 0)
    : [];

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "bg-white/5 rounded-[2rem] p-6 sm:p-7 border border-white/10 shadow-[0_8px_30px_rgba(0,0,0,0.2)] backdrop-blur-md flex flex-col justify-between transition-all duration-300 hover:border-cyan-500/30",
        className
      )}
    >
      <div className="flex flex-col justify-between h-full">
        {/* Card Header */}
        <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-5">
          <div className="flex items-center gap-3.5">
            <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-500/30 text-rose-400">
              <Heart className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-[20px] sm:text-[22px] font-semibold text-white tracking-normal">
                Exploratory Cardiovascular Associations
              </h3>
              <p className="text-[14px] font-normal text-slate-300 mt-0.5 tracking-normal">
                Research indicators — not calibrated clinical risk probabilities
              </p>
            </div>
          </div>
        </div>

        {/* Primary Scores Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mb-5">
          <div className="p-4 sm:p-5 rounded-2xl bg-black/40 border border-white/10 flex flex-col items-center justify-center text-center">
            <span className="text-[14px] font-medium text-slate-200 mb-1.5 leading-snug tracking-normal">
              Cardiovascular Disease
            </span>
            <span className="text-[28px] sm:text-[32px] font-semibold text-cyan-300 tabular-nums tracking-normal">
              {cvdScore}
            </span>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl bg-black/40 border border-white/10 flex flex-col items-center justify-center text-center">
            <span className="text-[14px] font-medium text-slate-200 mb-1.5 leading-snug tracking-normal">
              Coronary Artery Disease
            </span>
            <span className="text-[28px] sm:text-[32px] font-semibold text-rose-300 tabular-nums tracking-normal">
              {cadScore}
            </span>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl bg-black/40 border border-white/10 flex flex-col items-center justify-center text-center">
            <span className="text-[14px] font-medium text-slate-200 mb-1.5 leading-snug tracking-normal">
              Stroke
            </span>
            <span className="text-[28px] sm:text-[32px] font-semibold text-purple-300 tabular-nums tracking-normal">
              {strokeScore}
            </span>
          </div>
        </div>

        {/* Clean 2-Sentence Clinical Disclaimer */}
        <div className="p-4 rounded-2xl bg-white/5 border border-white/10 mb-5 text-[14.5px] font-normal text-slate-200 leading-[1.65] tracking-normal flex items-start gap-3">
          <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-1" />
          <p>
            These indicators reflect exploratory research associations derived from retinal imaging and available demographic inputs. They are not calibrated clinical probabilities or validated 5- or 10-year cardiovascular risk estimates.
          </p>
        </div>

        {/* Sub-Branch Summary */}
        <div className="pt-3.5 border-t border-white/10">
          <span className="text-[12.5px] font-medium text-slate-300 uppercase tracking-normal block mb-2.5">
            Assessment Pathways
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[13.5px]">
            <div className="px-3.5 py-2.5 rounded-xl bg-black/30 border border-white/5 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200 font-medium">Clinical Profile</span>
                <span
                  className={cn(
                    "font-medium text-[12.5px]",
                    clinicalCalculated
                      ? "text-emerald-400"
                      : clinicalInvalid
                        ? "text-amber-300"
                        : "text-slate-400"
                  )}
                >
                  {clinicalStatusLabel}
                </span>
              </div>
              {clinicalCalculated && (
                <span className="text-[12.5px] tabular-nums text-slate-400">
                  {formatBranchSummary(clinicalTabular?.targets)}
                </span>
              )}
            </div>

            <div className="px-3.5 py-2.5 rounded-xl bg-black/30 border border-white/5 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200 font-medium">Combined Retinal &amp; Clinical</span>
                <span
                  className={cn(
                    "font-medium text-[12.5px]",
                    fusionCalculated
                      ? "text-cyan-300"
                      : clinicalInvalid
                        ? "text-amber-300"
                        : "text-slate-400"
                  )}
                >
                  {fusionStatusLabel}
                </span>
              </div>
              {fusionCalculated && (
                <span className="text-[12.5px] tabular-nums text-slate-400">
                  {formatBranchSummary(multimodalFusion?.targets)}
                </span>
              )}
            </div>
          </div>

          {fusionTargetsWithContribs.length > 0 && (
            <div className="mt-3 p-3.5 rounded-xl bg-black/30 border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-slate-200 uppercase tracking-normal">
                  Key Contributing Factors
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {fusionTargetsWithContribs.map(({ key, items }) => (
                  <div
                    key={key}
                    className="p-2.5 rounded-lg bg-white/5 border border-white/5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[12.5px] font-semibold">
                      <span className="text-white">{key}</span>
                      <span className="tabular-nums text-cyan-300">
                        {formatTargetPct(multimodalFusion?.targets, key)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {items.map((item) => {
                        const val =
                          typeof item.contribution === "number" && Number.isFinite(item.contribution)
                            ? item.contribution
                            : 0;
                        const isPositive =
                          item.direction === "increases_association" || val >= 0;
                        const label = formatContributionLabel(item);
                        return (
                          <div
                            key={`${key}-${item.feature}`}
                            className="flex items-center justify-between gap-2 text-[12.5px]"
                          >
                            <span className="text-slate-300 font-normal">
                              {label}
                            </span>
                            <span
                              className={cn(
                                "tabular-nums font-medium shrink-0",
                                isPositive ? "text-amber-300" : "text-emerald-300"
                              )}
                            >
                              {val >= 0 ? `+${val.toFixed(2)}` : val.toFixed(2)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
