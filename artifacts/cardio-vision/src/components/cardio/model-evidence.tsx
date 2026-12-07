import type { CvdResult, PartialAnalysis, QualityResult, SegmentationFinding, SegmentationSummary } from "@/hooks/use-analyze-stream";

export const RESEARCH_NOTICE = "Research outputs only. CVD scores describe exploratory retrospective associations; they are not validated early disease detection, diagnosis, or future cardiovascular risk.";

export function probabilityPercent(value: unknown, digits = 1): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "Unavailable";
  const normalized = value <= 1.0 ? value * 100 : value <= 100.0 ? value : null;
  if (normalized === null) return "Unavailable";
  return `${normalized.toFixed(digits)}%`;
}

export function confidencePercent(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "Unavailable";
  const normalized = value <= 1.0 ? value * 100 : value <= 100.0 ? value : null;
  if (normalized === null) return "Unavailable";
  return `${normalized.toFixed(1)}%`;
}

export function modelLabel(result: PartialAnalysis, key: string): string {
  const legacyKeys: Record<string, string> = { eyeq: "quality_model", eyepacs: "dr_model", segformer: "lesion_segmentation", yolo: "lesion_detection", retfound: "cvd_image_foundation", cvd_clinical: "cvd_clinical_head" };
  const manifestModel = result.model_manifest?.[key]?.model;
  return typeof manifestModel === "string" ? manifestModel : result.model_provenance?.[legacyKeys[key] || key] || "Model source unavailable";
}

export function sourceLabel(source: string | Record<string, unknown> | undefined, fallback?: string): string {
  if (typeof source === "string") return source;
  if (source && typeof source.model === "string") {
    return source.model + (typeof source.sha256 === "string" ? ` · SHA-256 ${source.sha256.slice(0, 12)}` : "");
  }
  return fallback || "Unavailable";
}

export function QualityEvidence({ quality, source }: { quality?: QualityResult; source: string }) {
  const checked = quality?.status === "CHECKED";
  return (
    <section className="space-y-2" aria-label="EyeQ quality screening">
      <h3 className="font-bold">EyeQ quality screening</h3>
      <p>Quality: {checked ? quality.quality_label || "Unavailable" : "Unchecked"} · Status: {quality?.status || "Unavailable"}</p>
      <p>EyeQ Screening Confidence: {checked ? probabilityPercent(quality.confidence) : "Unavailable"}</p>
      <p className="text-xs opacity-70">Source: {source}</p>
      {checked && quality.probabilities && (
        <p className="text-xs">
          {Object.entries(quality.probabilities).map(([label, value]) => `${label}: ${probabilityPercent(value)}`).join(" · ")}
        </p>
      )}
    </section>
  );
}

export function GradCamEvidence({ result, source }: { result: PartialAnalysis; source: string }) {
  return (
    <section className="space-y-2 text-sm" aria-label="Grad-CAM visual saliency evidence">
      <h3 className="font-bold">Grad-CAM Visual Attention Saliency</h3>
      <p className="text-xs opacity-70">Source: {source} · Focus: {result.diagnosis || "Predicted class"}</p>
      <p className="text-xs text-white/80">
        Heatmap illuminates spatial activation gradients from the classification backbone, highlighting retinal regions most influential in determining the predicted diabetic retinopathy grade.
      </p>
      <p className="text-xs opacity-60">Color scale: Red/Yellow indicates high network attention; Blue/Indigo indicates low salience.</p>
    </section>
  );
}

export function VesselEvidence({ source }: { source: string }) {
  return (
    <section className="space-y-2 text-sm" aria-label="Morphological vessel enhancement evidence">
      <h3 className="font-bold">Retinal Vascular Morphological Enhancement</h3>
      <p className="text-xs opacity-70">Source: {source}</p>
      <p className="text-xs text-white/80">
        Vascular contrast enhancement derived via green-channel adaptive histogram equalization (CLAHE) and mathematical morphological black-hat filtering.
      </p>
      <p className="text-xs text-amber-300/80">
        Note: This is an algorithmic image-processing enhancement to assist microvascular inspection, not a trained neural network segmentation model.
      </p>
    </section>
  );
}

export function SegmentationEvidence({ summary, findings, source }: { summary?: SegmentationSummary; findings?: SegmentationFinding[] | null; source: string }) {
  const available = summary?.status === "GENERATED" || summary?.status === "CALCULATED" || summary?.status === "SEGMENTED";
  return (
    <section className="space-y-2 text-sm" aria-label="SegFormer lesion summary">
      <h3 className="font-bold">SegFormer Lesion Segmentation</h3>
      <p className="text-xs opacity-70">Source: {source} · Status: {summary?.status || "Unavailable"}</p>
      <p>Lesions: {available && summary?.has_lesions === true ? summary.lesion_classes_present?.join(", ") || "Summary unavailable" : available && summary?.has_lesions === false ? "None above configured thresholds" : "Unavailable"}</p>
      <p>Lesion area: {available ? probabilityPercent(summary?.lesion_ratio, 2) : "Unavailable"} · Pixels: {available && typeof summary?.lesion_pixels === "number" ? summary.lesion_pixels : "Unavailable"}</p>
      {available && Array.isArray(findings) && findings.filter(f => f.pixels > 0).map(f => (
        <p key={f.class}>{f.class}: {f.pixels} pixels · {probabilityPercent(f.area_fraction, 2)} area · maximum model probability {probabilityPercent(f.max_probability)}</p>
      ))}
      {summary?.thresholds && <p className="text-xs opacity-70">Thresholds: {Object.entries(summary.thresholds).map(([k, v]) => `${k}=${v}`).join(", ")}</p>}
      <p className="text-xs opacity-70">Area uses the model mask coordinate system and configured thresholds; it is not disease prevalence.</p>
    </section>
  );
}

const BRANCHES = [
  ["image_retfound", "RETFound image research scores (uncalibrated)"],
  ["clinical_tabular", "Clinical-only research scores (Age/Sex MLP, uncalibrated)"],
  ["multimodal_fusion", "Multimodal Fusion (exploratory late blend)"],
] as const;

export function CvdEvidence({ cvd }: { cvd?: CvdResult }) {
  return (
    <section className="space-y-4" aria-label="Separate CVD research branches">
      <h3 className="font-bold">Exploratory Cardiovascular Association Scores (Uncalibrated)</h3>
      {BRANCHES.map(([key, title]) => {
        const branch = cvd?.[key];
        const calculated = branch?.status === "CALCULATED";
        return (
          <section key={key} className="rounded-xl border border-current/15 p-3 space-y-2">
            <h4 className="font-semibold text-sm">{title}</h4>
            <p className="text-xs opacity-70">Status: {branch?.status || "UNAVAILABLE"} · Source: {sourceLabel(branch?.source, branch?.model)}</p>
            {calculated ? (
              <div className="grid grid-cols-3 gap-2 text-center">
                {["CVD", "CAD", "Stroke"].map(target => (
                  <div key={target}>
                    <p className="text-xs">{target}</p>
                    <p className="font-mono font-semibold">{probabilityPercent(branch.targets?.[target]?.score)}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm">Unavailable{branch?.reason ? ` — ${branch.reason}` : branch?.error ? ` — ${branch.error}` : ""}</p>
            )}
          </section>
        );
      })}
      <p className="text-xs opacity-70">{RESEARCH_NOTICE}</p>
    </section>
  );
}

export function ProvenanceEvidence({ result }: { result: PartialAnalysis }) {
  return (
    <section className="space-y-2 text-xs" aria-label="Model and visualization provenance">
      <h3 className="font-bold text-sm">Inference provenance</h3>
      {result.model_provenance ? Object.entries(result.model_provenance).map(([key, label]) => <p key={key}>{key}: {label}</p>) : <p>Model sources unavailable</p>}
      <details><summary className="cursor-pointer">Checkpoint and preprocessing metadata</summary><pre className="whitespace-pre-wrap break-all mt-2">{JSON.stringify(result.model_manifest || { status: "Unavailable" }, null, 2)}</pre></details>
      <details><summary className="cursor-pointer">Overlay source, coordinates and preprocessing</summary><pre className="whitespace-pre-wrap break-all mt-2">{JSON.stringify(result.visualization_provenance || { status: "Unavailable" }, null, 2)}</pre></details>
      <p>Grad-CAM explains model attention. Vessel visualization is image processing unless the supplied provenance identifies a verified trained vessel model.</p>
    </section>
  );
}
