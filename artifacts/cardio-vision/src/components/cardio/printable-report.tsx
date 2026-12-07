import { forwardRef } from "react";
import type { PartialAnalysis } from "@/hooks/use-analyze-stream";
import { confidencePercent, CvdEvidence, modelLabel, ProvenanceEvidence, QualityEvidence, RESEARCH_NOTICE, SegmentationEvidence, probabilityPercent } from "./model-evidence";

interface PrintableReportProps {
  result: PartialAnalysis;
  originalImage?: string;
  recordId?: string;
  createdAt?: string;
}
const imageUrl = (value: string) => value.startsWith("data:") ? value : `data:image/jpeg;base64,${value}`;

export const PrintableReport = forwardRef<HTMLDivElement, PrintableReportProps>(
  ({ result, originalImage, recordId, createdAt }, ref) => <div ref={ref} className="bg-white text-slate-900 mx-auto font-sans p-8 space-y-6" dir="ltr" style={{ maxWidth: "210mm", width: "100%" }}>
    <header className="border-b border-slate-200 pb-4 space-y-2">
      <h1 className="text-3xl font-bold">CardioVision.AI</h1>
      <p>Retinal analysis — Research report</p>
      <p className="text-xs">Record: {recordId || result.report_id || "Unavailable"}{createdAt ? ` · Created: ${createdAt}` : ""}</p>
      <p className="text-xs">{RESEARCH_NOTICE}</p>
    </header>
    <div className="break-inside-avoid"><QualityEvidence quality={result.quality} source={modelLabel(result, "eyeq")} /></div>
    <section className="space-y-2 break-inside-avoid">
      <h2 className="text-xl font-bold">DR five-class research classification</h2>
      <p>{result.diagnosis || "Unavailable"} · Confidence: {confidencePercent(result.confidence)}</p>
      <p className="text-xs">Source: {modelLabel(result, "eyepacs")}</p>
      {result.all_probs && <p className="text-xs">{Object.entries(result.all_probs).map(([label, value]) => `${label}: ${probabilityPercent(value)}`).join(" · ")}</p>}
    </section>
    <CvdEvidence cvd={result.cvd_experimental} />
    <section className="space-y-3" style={{ breakBefore: "page" }}>
      <h2 className="text-xl font-bold">Imaging outputs</h2>
      <div className="grid grid-cols-2 gap-4">
        {[["Original fundus", originalImage], ["YOLO detection overlay", result.yolo_base64], ["SegFormer mask", result.segformer_base64], ["Grad-CAM", result.gradcam_base64], ["Vessel image processing", result.vessel_base64]].map(([label, value]) => <figure className="break-inside-avoid" key={label}>
          <figcaption className="text-xs mb-2">{label}</figcaption>
          {value ? <img src={imageUrl(value)} alt={label} className="w-full max-h-52 object-contain bg-slate-100" /> : <p className="text-xs">Unavailable</p>}
        </figure>)}
      </div>
    </section>
    <div className="break-inside-avoid"><SegmentationEvidence summary={result.segformer_summary} findings={result.segformer_findings} source={modelLabel(result, "segformer")} /></div>
    <section className="space-y-2 break-inside-avoid">
      <h2 className="font-bold">YOLO detections</h2>
      <p className="text-xs">Source: {modelLabel(result, "yolo")} · Status: {result.yolo_status || "Unavailable"}</p>
      {!result.yolo_boxes ? <p>Unavailable</p> : result.yolo_boxes.length === 0 ? <p>No lesions detected above configured thresholds</p> : result.yolo_boxes.map((box, i) => <p key={i}>{box.label}: {probabilityPercent(box.confidence)} detection confidence</p>)}
    </section>
    <section className="space-y-4">
      <h2 className="text-xl font-bold">Research explanations</h2>
      <p className="text-xs">Generated interpretation of the supplied model outputs. Review alongside the model evidence.</p>
      {[["Retinal interpretation", result.explanation], ["Cardiovascular associations", result.cardio_link], ["Suggested follow-up", result.advice]].map(([title, text]) => <section key={title} className="break-inside-avoid"><h3 className="font-semibold">{title}</h3><p className="text-sm whitespace-pre-wrap">{text || "Unavailable"}</p></section>)}
    </section>
    <ProvenanceEvidence result={result} />
    <footer className="break-inside-avoid border-t border-slate-200 pt-4 text-xs">{result.research_disclaimer || RESEARCH_NOTICE}</footer>
  </div>
);
PrintableReport.displayName = "PrintableReport";
