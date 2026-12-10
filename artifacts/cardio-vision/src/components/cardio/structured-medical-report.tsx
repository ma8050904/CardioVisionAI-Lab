import React from "react";
import {
  FileText,
  Eye,
  Heart,
  Microscope,
  AlertCircle,
  ClipboardCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { PartialAnalysis } from "@/hooks/use-analyze-stream";
import { parseStructuredMedicalReport } from "@/lib/medical-formatter";

interface StructuredMedicalReportProps {
  result: PartialAnalysis;
  className?: string;
}

export function StructuredMedicalReport({ result, className }: StructuredMedicalReportProps) {
  const sections = parseStructuredMedicalReport(
    result.explanation,
    result.cardio_link,
    result.advice,
    result.diagnosis,
    result.confidence,
    result.cvd_experimental,
    {
      gradcam_status: result.gradcam_status,
      yolo_boxes: result.yolo_boxes,
      segformer_summary: result.segformer_summary,
      quality: result.quality,
      vascular_biomarkers: result.vascular_biomarkers,
      canonical_evidence: result.canonical_evidence,
    }
  );

  const parsedExamDate = result.created_at ? new Date(result.created_at) : null;
  const examDate =
    parsedExamDate && !Number.isNaN(parsedExamDate.getTime())
      ? parsedExamDate.toLocaleDateString("en-US", {
          year: "numeric",
          month: "long",
          day: "numeric",
        })
      : "Timestamp unavailable";
  const qualityLabel = (result.quality as any)?.quality_label || "Assessed";
  const reportId = result.report_id || null;
  const isDeterministicFallback = Boolean(result.is_local_synthesis);

  return (
    <article
      className={cn(
        "w-full bg-white/5 rounded-[2.5rem] p-6 sm:p-8 border border-white/10 shadow-[0_8px_30px_rgba(0,0,0,0.2)] backdrop-blur-md",
        className
      )}
    >
      {/* Compact Clinical Document Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between pb-6 border-b border-white/10 gap-3 mb-6">
        <div className="flex items-center gap-3.5">
          <div className="p-3 rounded-2xl bg-blue-500/20 border border-blue-500/30 text-blue-300">
            <FileText className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-[20px] sm:text-[22px] font-semibold text-white tracking-normal">
              Retinal Screening Report
            </h3>
            <p className="text-[14px] text-slate-300 mt-0.5 font-normal tracking-normal">
              Ophthalmology &amp; Oculomics Clinical Research Summary
            </p>
          </div>
        </div>

        <dl className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13.5px] text-slate-300 tracking-normal">
          <div>
            <dt className="inline text-slate-400">Date: </dt>
            <dd className="inline font-medium text-slate-100">{examDate}</dd>
          </div>
          <div>
            <dt className="inline text-slate-400">Image Quality: </dt>
            <dd className="inline font-medium text-slate-100">{qualityLabel}</dd>
          </div>
          {reportId && (
            <div>
              <dt className="inline text-slate-400">Report ID: </dt>
              <dd className="inline tabular-nums text-[13px] font-medium text-cyan-200">{reportId}</dd>
            </div>
          )}
          <div>
            <dt className="inline text-slate-400">Source: </dt>
            <dd className="inline text-[13px] font-medium text-slate-200">
              {isDeterministicFallback
                ? "Deterministic Evidence Summary (Fallback)"
                : "Verified On-Device MedGemma Synthesis"}
            </dd>
          </div>
        </dl>
      </header>

      {/* 2x2 Bento Glassmorphic Cards + Full-Width Recommendations */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* 1. Retinal Findings */}
        <section className="p-6 sm:p-7 rounded-2xl bg-black/35 border border-white/10 space-y-3">
          <div className="flex items-center gap-2.5 text-emerald-400">
            <Eye className="w-5 h-5 shrink-0" />
            <h4 className="text-[17px] sm:text-[18px] font-semibold tracking-normal">
              Retinal Findings
            </h4>
          </div>
          <p className="text-[15px] text-slate-100 font-normal leading-[1.65] tracking-normal">
            {sections.retinalFindings || "No abnormal retinal findings noted in fundus evaluation."}
          </p>
        </section>

        {/* 2. Systemic Cardiovascular Associations */}
        <section className="p-6 sm:p-7 rounded-2xl bg-black/35 border border-white/10 space-y-3">
          <div className="flex items-center gap-2.5 text-rose-400">
            <Heart className="w-5 h-5 shrink-0" />
            <h4 className="text-[17px] sm:text-[18px] font-semibold tracking-normal">
              Systemic Cardiovascular Associations
            </h4>
          </div>
          <p className="text-[15px] text-slate-100 font-normal leading-[1.65] tracking-normal">
            {sections.cardiovascularFindings || "Exploratory retinal-vascular association indicators are currently unavailable."}
          </p>
        </section>

        {/* 3. Image Analysis Notes */}
        <section className="p-6 sm:p-7 rounded-2xl bg-black/35 border border-white/10 space-y-3">
          <div className="flex items-center gap-2.5 text-cyan-400">
            <Microscope className="w-5 h-5 shrink-0" />
            <h4 className="text-[17px] sm:text-[18px] font-semibold tracking-normal">
              Image Analysis Notes
            </h4>
          </div>
          <p className="text-[15px] text-slate-100 font-normal leading-[1.65] tracking-normal">
            {sections.importantObservations}
          </p>
        </section>

        {/* 4. Limitations of This Assessment */}
        <section className="p-6 sm:p-7 rounded-2xl bg-black/35 border border-white/10 space-y-3">
          <div className="flex items-center gap-2.5 text-amber-400">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <h4 className="text-[17px] sm:text-[18px] font-semibold tracking-normal">
              Limitations of This Assessment
            </h4>
          </div>
          <p className="text-[15px] text-slate-100 font-normal leading-[1.65] tracking-normal">
            {sections.limitations}
          </p>
        </section>

        {/* 5. Recommendations (Full-width glassmorphic card) */}
        <section className="md:col-span-2 p-6 sm:p-7 rounded-2xl bg-blue-950/35 border border-blue-500/25 space-y-3">
          <div className="flex items-center gap-2.5 text-blue-300">
            <ClipboardCheck className="w-5 h-5 shrink-0" />
            <h4 className="text-[17px] sm:text-[18px] font-semibold tracking-normal">
              Recommendations
            </h4>
          </div>
          <p className="text-[15px] text-blue-50 font-normal leading-[1.65] tracking-normal">
            {sections.suggestedFollowUp}
          </p>
        </section>
      </div>
    </article>
  );
}
