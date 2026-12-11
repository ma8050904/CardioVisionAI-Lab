/**
 * CardioVisionAI — Medical Content Sanitizer & Structured Report Parser
 * Cleans model text of technical artifacts, leaked reasoning tags, raw probabilities,
 * and software/architecture names so clinician-facing text reads as clean medical prose.
 */

export function sanitizeMedicalText(text: string | undefined | null): string {
  if (!text) return "";
  let clean = String(text);

  // 0. Remove leaked Gemma 4 thinking/channel tags or blocks
  clean = clean.replace(/<\|channel>[\s\S]*?<channel\|>/gi, "");
  clean = clean.replace(/<\|channel>[\s\S]*$/gi, "");
  clean = clean.replace(/<\|?(?:channel|think|thought)\|?>/gi, "");
  clean = clean.replace(/^\s*thought\s*\n+/i, "");

  // 1. Remove SHA-256 hashes and checkpoint filenames
  clean = clean.replace(/\(?\bSHA-?256:?\s*[a-f0-9]{12,64}\)?/gi, "");
  clean = clean.replace(/\bsha256:[a-f0-9]+\b/gi, "");
  clean = clean.replace(/\(?\bcheckpoint:?\s*[^)]*\.(pt|pth)[^)]*\)?/gi, "");
  clean = clean.replace(/\(checkpoint:[^)]*\)/gi, "");
  clean = clean.replace(/\(\s*checkpoint:?\s*\)/gi, "");
  clean = clean.replace(/\b(via|from|at|load|using)?\s*checkpoint:?\s+[a-zA-Z0-9_\-\.]+\.(pt|pth)\b/gi, "");
  clean = clean.replace(/\b(best_primary|final_adapter|best_adapter|model|weights)\.(pt|pth)\b/gi, "");
  clean = clean.replace(/\b[a-zA-Z0-9_\-]+\.(pt|pth)\b/gi, "");

  // 2. Remove local filesystem paths
  clean = clean.replace(/\b(at|from|in|to|path:?)\s+(\/Users\/[^\s,\)]+|\/runs\/[^\s,\)]+|\/pretrained\/[^\s,\)]+)/gi, "");
  clean = clean.replace(/(\/Users\/[^\s,\)]+|\/runs\/[^\s,\)]+|\/pretrained\/[^\s,\)]+)/g, "");

  // 3. Remove raw Markdown syntax, stray asterisks, and Observation N:* prefixes
  clean = clean.replace(/^#{1,6}\s+/gm, "");
  clean = clean.replace(/^[-*_]{3,}\s*$/gm, "");
  clean = clean.replace(/^\s*Observation\s*\d+\s*:\s*\*?\s*/gim, "");
  clean = clean.replace(/\*\*(.*?)\*\*/g, "$1");
  clean = clean.replace(/\*(.*?)\*/g, "$1");
  clean = clean.replace(/\*/g, "");

  // 4. Remove leaked JSON keys and architecture/model names in clinical prose
  clean = clean.replace(/\[Model[- ]Generated Evidence Summary[^\]]*\]\s*/gi, "");
  clean = clean.replace(/\[Model Evidence Summary[^\]]*\]\s*/gi, "");
  clean = clean.replace(/\b(?:EyePACS\s+)?ConvNeXt-?Tiny\b/gi, "automated retinal screening");
  clean = clean.replace(/\bSegFormer(?:-B0)?\b/gi, "retinal lesion mapping");
  clean = clean.replace(/\bYOLOv?\d*[a-z]*\b/gi, "focal lesion detection");
  clean = clean.replace(/\bRETFound(?:\s+ViT-Large)?\b/gi, "retinal-vascular association analysis");
  clean = clean.replace(/\bGrad-?CAM\b/gi, "visual attention mapping");
  clean = clean.replace(/\bEyeQ\b/gi, "optical quality assessment");
  clean = clean.replace(/\b(?:image_retfound|clinical_tabular|multimodal_fusion|trained_vessel_model|risk_percent|avr_status)\b/gi, "automated assessment");

  // 5. Clean up broken punctuation, dangling prepositions, and whitespace
  clean = clean.replace(/\(\s*;\s*input variables:[^)]*\)/gi, "");
  clean = clean.replace(/\(\s*;\s*/g, "(");
  clean = clean.replace(/\(\s*\)/g, "");
  clean = clean.replace(/,\s*,/g, ",");
  clean = clean.replace(/\b(via|at|from|with)\s*,\s*/gi, "");
  clean = clean.replace(/\b(via|at|from)\s+([.,;:])/gi, "$2");
  clean = clean.replace(/\s{2,}/g, " ");
  clean = clean.replace(/\s+([.,;:])/g, "$1");
  clean = clean.replace(/^\s*[\-•]\s*$/gm, "");

  return clean.trim();
}

/**
 * Strips raw markdown syntax completely for clean text presentation or TTS.
 */
export function stripMarkdown(text: string | undefined | null): string {
  if (!text) return "";
  let clean = sanitizeMedicalText(text);
  clean = clean.replace(/_{1,2}(.*?)_{1,2}/g, "$1");
  clean = clean.replace(/^\s*[-•]\s+/gm, "");
  clean = clean.replace(/\s+/g, " ").trim();
  return clean;
}

export interface StructuredMedicalSections {
  retinalFindings: string;
  cardiovascularFindings: string;
  importantObservations: string;
  limitations: string;
  suggestedFollowUp: string;
}

export function isUnavailableOrError(text: string | undefined | null): boolean {
  if (!text) return true;
  const trimmed = text.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  return (
    lower.includes("unable to generate") ||
    lower.includes("تعذر توليد") ||
    lower.includes("error calling") ||
    lower.includes("llm_unavailable") ||
    lower.includes("upstream error") ||
    lower.includes("quota exceeded") ||
    lower.includes("resource_exhausted") ||
    trimmed === "Unavailable" ||
    trimmed === "غير متاح"
  );
}

export interface ModelEvidenceInputs {
  gradcam_status?: string | null;
  gradcam_base64?: string | null;
  yolo_boxes?: Array<{ label?: string; confidence?: number; box?: any }> | null;
  yolo_status?: string | null;
  segformer_summary?: any;
  quality?: any;
  vascular_biomarkers?: any;
  canonical_evidence?: any;
}

export function parseStructuredMedicalReport(
  explanation?: string | null,
  cardioLink?: string | null,
  advice?: string | null,
  diagnosis?: string | null,
  confidence?: number | null,
  cvdExperimental?: any,
  evidence?: ModelEvidenceInputs
): StructuredMedicalSections {
  const cleanExp = sanitizeMedicalText(explanation);
  const cleanCardio = sanitizeMedicalText(cardioLink);
  const cleanAdvice = sanitizeMedicalText(advice);

  const expFailed = isUnavailableOrError(cleanExp);
  const cardioFailed = isUnavailableOrError(cleanCardio);
  const adviceFailed = isUnavailableOrError(cleanAdvice);

  // 1. Retinal Findings
  let retinalFindings = cleanExp;
  if (expFailed && diagnosis) {
    const confStr = (confidence || 0).toFixed(1);
    const qLabel = evidence?.quality?.quality_label || "acceptable";

    const lesionParts: string[] = [];
    if (evidence?.segformer_summary?.lesion_ratio) {
      const pct = (evidence.segformer_summary.lesion_ratio * 100).toFixed(2);
      lesionParts.push(`${pct}% estimated retinal lesion coverage`);
    }
    if (evidence?.yolo_boxes && evidence.yolo_boxes.length > 0) {
      const labels = Array.from(new Set(evidence.yolo_boxes.map((b) => String(b.label || "lesion").toLowerCase())));
      lesionParts.push(`focal microvascular findings including ${labels.join(", ")}`);
    }
    const lesionText =
      lesionParts.length > 0
        ? lesionParts.join(" alongside ")
        : "no discrete focal retinal lesions above screening thresholds";

    const avrNote = (() => {
      const avr = evidence?.canonical_evidence?.vascular_biomarkers?.avr ?? evidence?.vascular_biomarkers?.avr;
      if (!avr) return "";
      if (avr.status === "measured" && typeof avr.avr === "number" && Number.isFinite(avr.avr)) {
        return ` Knudtson Zone B AVR was measured at ${avr.avr.toFixed(3)} (no validated clinical reference range supplied).`;
      }
      if (avr.status) {
        return ` Knudtson Zone B AVR abstained (${avr.status}${avr.reason ? ` — ${avr.reason}` : ""}).`;
      }
      return "";
    })();

    retinalFindings = `Automated diabetic retinopathy screening classified the fundus photograph in the ${diagnosis} category with ${confStr}% confidence. Optical image quality was assessed as ${qLabel}, and retinal lesion mapping identified ${lesionText}.${avrNote}`;
  } else if (!retinalFindings && !diagnosis) {
    retinalFindings = "No abnormal retinal findings noted in automated fundus evaluation.";
  }

  // 2. Systemic Cardiovascular Associations
  let cardiovascularFindings = cleanCardio;
  if (cardioFailed && cvdExperimental) {
    const targets = cvdExperimental.targets || cvdExperimental.image_retfound?.targets || {};
    const preds = cvdExperimental.target_predictions || {};
    const cvdScore = targets.CVD?.score_pct ?? (targets.cvd?.score_pct ?? (preds.cvd != null ? (preds.cvd * (preds.cvd <= 1 ? 100 : 1)).toFixed(1) : "N/A"));
    const cadScore = targets.CAD?.score_pct ?? (targets.cad?.score_pct ?? (preds.cad != null ? (preds.cad * (preds.cad <= 1 ? 100 : 1)).toFixed(1) : "N/A"));
    const strokeScore = targets.Stroke?.score_pct ?? (targets.stroke?.score_pct ?? (preds.stroke != null ? (preds.stroke * (preds.stroke <= 1 ? 100 : 1)).toFixed(1) : "N/A"));
    const fusion = cvdExperimental.multimodal_fusion;
    const fusionCvd = fusion?.status === "CALCULATED" ? fusion.targets?.CVD?.score_pct : undefined;
    const fusionNote = fusionCvd != null ? ` Integrated retinal-demographic association score for cardiovascular disease was ${fusionCvd}%.` : "";
    cardiovascularFindings = `Exploratory retrospective retinal-vascular analysis yielded association scores of ${cvdScore}% for cardiovascular disease, ${cadScore}% for coronary artery disease, and ${strokeScore}% for stroke.${fusionNote} These values represent retrospective research cohort associations rather than validated prospective 5- or 10-year cardiovascular risk estimates or clinical diagnoses.`;
  } else if (!cardiovascularFindings && !cvdExperimental) {
    cardiovascularFindings = "Exploratory systemic cardiovascular association indicators are currently unavailable for this examination.";
  }

  // 3. Image Analysis Notes
  const observationParts: string[] = [];
  if (evidence?.gradcam_status === "ok" || evidence?.gradcam_base64) {
    observationParts.push("Visual attention overlays highlight fundus regions contributing most strongly to the automated retinopathy classification; they serve as an interpretability aid rather than confirmation of tissue pathology.");
  }
  if (evidence?.yolo_boxes && evidence.yolo_boxes.length > 0) {
    const labels = Array.from(new Set(evidence.yolo_boxes.map((b) => String(b.label || "lesion").toLowerCase())));
    observationParts.push(`Focal lesion localization marked ${evidence.yolo_boxes.length} candidate finding(s) (${labels.join(", ")}).`);
  }
  if (evidence?.segformer_summary?.lesion_ratio) {
    observationParts.push(`Retinal lesion area mapping covered ${(evidence.segformer_summary.lesion_ratio * 100).toFixed(2)}% of the examined field.`);
  }
  const avrObj = evidence?.canonical_evidence?.vascular_biomarkers?.avr ?? evidence?.vascular_biomarkers?.avr;
  if (avrObj) {
    if (avrObj.status === "measured" && typeof avrObj.avr === "number" && Number.isFinite(avrObj.avr)) {
      const crae = typeof avrObj.crae_px === "number" ? `${avrObj.crae_px.toFixed(2)} px` : "N/A";
      const crve = typeof avrObj.crve_px === "number" ? `${avrObj.crve_px.toFixed(2)} px` : "N/A";
      observationParts.push(
        `Knudtson Zone B AVR measured at ${avrObj.avr.toFixed(3)} (CRAE ${crae}, CRVE ${crve}; ${avrObj.artery_candidates ?? 0} arteries / ${avrObj.vein_candidates ?? 0} veins; no validated clinical reference range supplied).`
      );
    } else if (avrObj.status) {
      observationParts.push(
        `Knudtson Zone B AVR abstained (${avrObj.status}${avrObj.reason ? ` — ${avrObj.reason}` : ""}).`
      );
    }
  }
  const importantObservations =
    observationParts.length > 0
      ? observationParts.join(" ")
      : "Automated retinal attention and vascular overlays are provided to aid clinical review and do not replace direct slit-lamp examination.";

  // 4. Limitations of This Assessment
  const limitations =
    "All cardiovascular indicators represent exploratory retrospective associations derived from developmental research cohorts. They do not provide prospective 5- or 10-year risk estimates (such as Framingham or ASCVD) and cannot establish a clinical diagnosis without in-person physician evaluation and laboratory testing.";

  // 5. Recommendations
  const suggestedFollowUp = adviceFailed
    ? "A dilated ophthalmic examination by an eye care specialist is recommended to confirm retinal findings, accompanied by routine primary-care review of blood pressure, lipid profile, and glycemic control."
    : cleanAdvice;

  return {
    retinalFindings,
    cardiovascularFindings,
    importantObservations,
    limitations,
    suggestedFollowUp,
  };
}
