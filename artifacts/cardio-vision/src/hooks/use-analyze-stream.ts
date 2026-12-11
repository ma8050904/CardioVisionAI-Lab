import { useCallback, useRef, useState } from "react";
import { getApiUrl } from "../lib/utils";
import type { CanonicalMedicalEvidence } from "../lib/canonical-evidence";

export type PartialAnalysis = {
  all_probs?: Record<string, number>;
  yolo_boxes?: {label: string; confidence: number; box: number[]}[] | null;
  gradcam_status?: string;
  yolo_status?: string;
  diagnosis?: string;
  confidence?: number;
  risk_percent?: number | null;
  risk_label?: string;
  gradcam_base64?: string;
  vessel_base64?: string;
  yolo_base64?: string;
  is_valid_retina?: boolean;
  explanation?: string;
  cardio_link?: string;
  advice?: string;
  report_id?: string;
  reportToken?: string;
  created_at?: string;
  canonical_evidence?: CanonicalMedicalEvidence;
  report_provenance?: Record<string, unknown>;
  is_local_synthesis?: boolean;
  llm_error?: string | null;
  local_ip?: string;
  gemini_detections?: Array<{
    label: string;
    confidence: number;
    box: [number, number, number, number];
    source: string;
  }>;
  sources?: Array<{ title: string; url: string }>;
  risk_calculations?: {
    ascvd_risk_10yr?: number;
    confidence_interval_lower?: number;
    confidence_interval_upper?: number;
    stage_progression_prob?: number;
    methodology?: string;
  };
  quality?: QualityResult;
  cvd_experimental?: CvdResult;
  segformer_base64?: string;
  segformer_findings?: SegmentationFinding[] | null;
  segformer_summary?: SegmentationSummary;
  segformer_status?: string;
  vessel_status?: string;
  model_provenance?: Record<string, string>;
  model_manifest?: Record<string, Record<string, unknown>>;
  visualization_provenance?: Record<string, Record<string, unknown>>;
  vascular_biomarkers?: VascularBiomarkers | null;
  research_disclaimer?: string;
};

export type VascularBiomarkers = {
  vad?: number | null;
  vld?: number | null;
  fractal_dimension_skeleton?: number | null;
  r_squared?: number | null;
  tortuosity_wmean?: number | null;
  tortuosity_median?: number | null;
  mean_caliber_fov_pct?: number | null;
  excluded_lesion_px?: number | null;
  trained_vessel_model?: boolean;
  avr?: {
    method?: string;
    status?: string;
    reason?: string | null;
    note?: string;
    avr?: number | null;
    crae_px?: number | null;
    crve_px?: number | null;
    artery_candidates?: number;
    vein_candidates?: number;
    zone_b_fov_fraction?: number | null;
    disc?: { x: number; y: number; diameter_px: number } | null;
    native_disc?: { x: number; y: number; diameter_px: number } | null;
    optic_disc_detection?: {
      model?: string;
      status?: string;
      reason?: string | null;
      mean_component_probability?: number | null;
      diameter_fraction_of_fundus?: number | null;
    } | null;
    [key: string]: unknown;
  } | null;
  [key: string]: unknown;
};

export type QualityResult = {
  status?: string;
  quality_label?: string;
  quality_index?: number;
  is_acceptable?: boolean;
  confidence?: number | null;
  mode?: string;
  eyeq_shadow_rejected?: boolean;
  quality_warning?: string | null;
  usability?: Record<string, unknown>;
  probabilities?: Record<string, number>;
};
export type SegmentationFinding = {
  class: string;
  pixels: number;
  max_probability: number;
  area_fraction: number;
};
export type SegmentationSummary = {
  status?: string;
  has_lesions?: boolean;
  lesion_pixels?: number | null;
  lesion_ratio?: number | null;
  lesion_classes_present?: string[];
  thresholds?: Record<string, number>;
};
export type FeatureContribution = {
  feature: string;
  label?: string;
  contribution: number;
  direction?: string;
};
export type CvdBranch = {
  status?: string;
  mode?: string;
  model?: string;
  source?: string | Record<string, unknown>;
  reason?: string;
  fallback_reason?: string;
  error?: string;
  is_experimental?: boolean;
  calibrated_clinical_risk?: boolean;
  time_horizon?: string;
  targets?: Record<
    string,
    {
      score?: number | null;
      score_pct?: number | null;
      raw_logit?: number | null;
      cal_logit?: number | null;
      clinical_score?: number | null;
      image_score?: number | null;
      description?: string;
      top_contributions?: FeatureContribution[];
    }
  >;
  top_contributions?: Record<string, FeatureContribution[]>;
  disclaimer?: string;
};
export type CvdResult = {
  status?: string;
  method?: string;
  target_predictions?: Record<string, number>;
  image_retfound?: CvdBranch;
  clinical_tabular?: CvdBranch;
  multimodal_fusion?: CvdBranch;
  clinical_inputs?: { age?: number | null; sex?: string | null };
  caveats?: string[];
};

export type AnalyzeStreamState = {
  partial: PartialAnalysis | null;
  hasLocal: boolean;
  hasInsights: boolean;
  isDone: boolean;
  isPending: boolean;
  error: string | null;
};

const initialState: AnalyzeStreamState = {
  partial: null,
  hasLocal: false,
  hasInsights: false,
  isDone: false,
  isPending: false,
  error: null,
};

type AnalyzeChunk =
  | ({ type: "local" } & PartialAnalysis)
  | ({ type: "insights" } & PartialAnalysis)
  | { type: "done"; reportToken: string }
  | { type: "error"; error: string };

export function useAnalyzeStream() {
  const [state, setState] = useState<AnalyzeStreamState>(initialState);
  const abortRef = useRef<AbortController | null>(null);
  const streamSeqRef = useRef(0);

  const reset = useCallback(() => {
    streamSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setState(initialState);
  }, []);

  const start = useCallback(
    async (
      input: { image_base64: string; lang?: string; is_from_phone?: boolean; age?: number; sex?: "male" | "female" },
      handlers?: {
        onLocal?: (p: PartialAnalysis) => void;
        onInsights?: (p: PartialAnalysis) => void;
        onDone?: (p: PartialAnalysis) => void;
        onError?: (msg: string) => void;
      },
    ) => {
      const seq = ++streamSeqRef.current;
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setState({ ...initialState, isPending: true });

      let merged: PartialAnalysis = {};
      let receivedDone = false;
      let lockedReportId: string | null = null;
      const apply = (chunk: PartialAnalysis) => {
        if (chunk.report_id) {
          if (lockedReportId && chunk.report_id !== lockedReportId) {
            return false; // Reject cross-session chunk mismatch
          }
          lockedReportId = chunk.report_id;
        }
        merged = { ...merged, ...chunk };
        return true;
      };

      try {
        // Get dynamic base URL for mobile support
        let baseUrl = getApiUrl();
        if (baseUrl && baseUrl.endsWith("/")) baseUrl = baseUrl.slice(0, -1);
        
        const res = await fetch(`${baseUrl}/api/cardio/analyze`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
          credentials: "omit",
          body: JSON.stringify(input),
          signal: ctrl.signal,
        });

        const contentType = res.headers.get("content-type") || "";
        if (!res.ok || !res.body || contentType.includes("text/html")) {
          const text = await res.text().catch(() => "");
          let msg = `Analysis failed (${res.status})`;
          if (contentType.includes("text/html")) {
            msg = "Analysis failed: server returned HTML instead of data stream (routing error)";
          } else {
            try {
              const j = JSON.parse(text);
              if (j && typeof j.error === "string") msg = j.error;
            } catch {
              /* ignore */
            }
          }
          throw new Error(msg);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        const handleLine = (line: string) => {
          if (seq !== streamSeqRef.current) return; // Stale stream guard
          const trimmed = line.trim();
          if (!trimmed) return;
          let chunk: AnalyzeChunk;
          try {
            chunk = JSON.parse(trimmed) as AnalyzeChunk;
          } catch {
            return;
          }

          if (chunk.type === "error") {
            throw new Error(chunk.error);
          }

          if (chunk.type === "local") {
            const { type: _t, ...rest } = chunk;
            void _t;
            if (!apply(rest)) return;
            setState((s) => ({ ...s, partial: { ...merged }, hasLocal: true }));
            handlers?.onLocal?.({ ...merged });
          } else if (chunk.type === "insights") {
            const { type: _t, ...rest } = chunk;
            void _t;
            if (!apply(rest)) return;
            setState((s) => ({ ...s, partial: { ...merged }, hasInsights: true }));
            handlers?.onInsights?.({ ...merged });
          } else if (chunk.type === "done") {
            apply({ reportToken: chunk.reportToken });
            receivedDone = true;
            setState((s) => ({ ...s, partial: { ...merged }, isDone: true, isPending: false }));
            handlers?.onDone?.({ ...merged });
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let nl;
          while ((nl = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, nl);
            buffer = buffer.slice(nl + 1);
            handleLine(line);
          }
        }
        if (buffer.trim()) handleLine(buffer);
        if (!receivedDone) throw new Error("Analysis stream ended before completion");
      } catch (err: unknown) {
        if ((err as { name?: string }).name === "AbortError") return;
        const msg = err instanceof Error ? err.message : "Analysis failed";
        setState((s) => ({ ...s, error: msg, isPending: false }));
        handlers?.onError?.(msg);
      }
    },
    [],
  );

  return { ...state, start, reset };
}
