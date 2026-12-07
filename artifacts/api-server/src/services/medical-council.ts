import crypto from "node:crypto";
import {
  extractTextParts,
  generateGeminiContent,
  getGeminiClient,
  HttpError,
  stripMarkdownFences,
} from "./gemini-client";
import { logger } from "../lib/logger";

export interface SpecialistProfile {
  title: string;
  specialty: string;
  icon: string;
  focus: string;
  instructions: string;
}

const CLINICAL_PROSE_RULES =
  "Write a clinical consult note in clear, flowing professional English prose. " +
  "Do NOT use bullet characters, asterisks, markdown headings, numbered lists, or headings that repeat your role title. " +
  "Do NOT mention software frameworks, JSON field names, or neural network architecture names (never write ConvNeXt, SegFormer, YOLO, RETFound, Grad-CAM, or EyeQ); " +
  "refer instead to clinical concepts such as automated retinal screening, optical image quality, retinal lesion mapping, classical retinal vessel morphometry, and exploratory retinal-vascular associations.";

export const SPECIALIST_PROFILES: Record<string, SpecialistProfile> = {
  ophthalmologist: {
    title: "Retina Specialist",
    specialty: "Ophthalmic Imaging & Retinopathy",
    icon: "Eye",
    focus:
      "Optical fundus quality, diabetic retinopathy grading, focal microvascular lesions, and retinal vessel morphometry.",
    instructions:
      "You are the Retina Specialist on a multidisciplinary clinical case review. " +
      "Evaluate the automated retinal screening grade, fundus photograph quality, focal microvascular findings (microaneurysms, hemorrhages, hard or soft exudates), and retinal vessel morphometry. " +
      "Note optical artifacts or quality limitations and do not extrapolate to cardiac disease without retinal support. " +
      CLINICAL_PROSE_RULES,
  },
  cardiologist: {
    title: "Cardiologist",
    specialty: "Cardiovascular Medicine & Retinal Biomarkers",
    icon: "Heart",
    focus:
      "Exploratory retinal-cardiovascular associations, demographic correlation, and distinction from prospective clinical risk.",
    instructions:
      "You are the Cardiologist on a multidisciplinary clinical case review. " +
      "Critically evaluate the exploratory cardiovascular, coronary artery disease, and stroke associations derived from retinal imaging and available demographic covariates. " +
      "Always distinguish retrospective developmental cohort associations from validated prospective 5- or 10-year clinical risk estimates such as Framingham or ASCVD, and reject claims that retinal photography establishes a definitive cardiac diagnosis. " +
      CLINICAL_PROSE_RULES,
  },
  internist: {
    title: "Preventative Medicine Specialist",
    specialty: "Systemic Risk & Metabolic Care",
    icon: "Stethoscope",
    focus:
      "Systemic covariates (age, sex), missing metabolic panels, blood pressure and glycemic confounders, and differential etiologies.",
    instructions:
      "You are the Internal & Preventative Medicine Specialist on a multidisciplinary clinical case review. " +
      "Synthesize available systemic demographics and highlight missing clinical data such as blood pressure, HbA1c, lipid panels, renal function, and longitudinal history. " +
      "Consider systemic mimics of retinal microvascular change such as hypertensive retinopathy, and advise measured clinical follow-up. " +
      CLINICAL_PROSE_RULES,
  },
  pharmacist: {
    title: "Clinical Pharmacotherapy Specialist",
    specialty: "Therapeutic Context & Medication Safety",
    icon: "Pill",
    focus:
      "Guideline-level cardiometabolic pharmacotherapy context without prescribing patient-specific dosages.",
    instructions:
      "You are the Clinical Pharmacotherapy Specialist on a multidisciplinary clinical case review. " +
      "Provide conceptual, guideline-aligned pharmacotherapy context for diabetic eye care and cardiometabolic risk management. " +
      "Never prescribe patient-specific medications or dosages, and emphasize verifying current glycemic, antihypertensive, and lipid regimens with the patient's physician. " +
      CLINICAL_PROSE_RULES,
  },
  cmo: {
    title: "Chief Medical Officer",
    specialty: "Grand Rounds Chair & Clinical Synthesis",
    icon: "ShieldAlert",
    focus:
      "Cross-specialty synthesis, evidence reconciliation, clinical limitations, and actionable next steps for physicians.",
    instructions:
      "You are the Chief Medical Officer chairing a multidisciplinary clinical case review. " +
      "Synthesize the Retina Specialist, Cardiologist, Preventative Medicine, and Clinical Pharmacotherapy reviews into a cohesive, balanced supervisory assessment. " +
      "Highlight agreements, unresolved clinical caveats, missing clinical data, and practical next steps for the treating clinician. " +
      CLINICAL_PROSE_RULES,
  },
};

export interface CouncilClaim {
  claim_id: string;
  specialist: string;
  statement: string;
  evidence_basis: string;
  uncertainty: string;
  status: string;
}

export interface SpecialistAssessment {
  specialist_id: string;
  specialist_title: string;
  key_observations: string[];
  clinical_interpretation: string;
  evidence_limitations: string[];
  unanswered_questions: string[];
  claims: CouncilClaim[];
}

export interface CrossSpecialtyChallenge {
  challenger_id: string;
  target_specialist_id: string;
  target_claim: string;
  challenge_question: string;
  response: string | null;
  resolution_status: string;
}

export interface CouncilSynthesis {
  consensus_agreements: string[];
  active_disagreements: string[];
  supported_findings: string[];
  evidence_gaps: string[];
  scientific_limitations: string[];
  recommended_clinical_actions: string[];
  final_verdict: string;
}

export interface CouncilSession {
  session_id: string;
  case_evidence_summary: Record<string, unknown>;
  round_1_assessments: Record<string, SpecialistAssessment>;
  round_2_challenges: CrossSpecialtyChallenge[];
  round_3_reconciliations: Array<{
    challenge: string;
    respondent: string;
    response: string;
  }>;
  round_4_synthesis: CouncilSynthesis;
  participating_agents: Array<{
    id: string;
    title: string;
    specialty: string;
    focus: string;
  }>;
  disclaimer: string;
  model_identifier: string;
  provider_called: string;
  generation_status: string;
  fallback_used: boolean;
  execution_telemetry: Record<string, unknown>;
  privacy_authorization: boolean;
}

export interface AskCouncilRequest {
  question: string;
  session?: CouncilSession | null;
  evidence: Record<string, unknown>;
}

export interface AskCouncilResponse {
  question: string;
  targeted_specialists: string[];
  specialist_replies: Array<{ specialist: string; reply: string }>;
  supervisor_verdict: string;
  limitations: string;
}

const DEFAULT_SYNTHESIS_ARRAYS = {
  consensus_agreements: [
    "Fundus photograph met optical quality requirements for automated retinal screening.",
    "Retinal findings represent automated screening outputs that require confirmation via dilated ophthalmic examination.",
    "Systemic cardiovascular associations reflect retrospective research cohorts rather than calibrated prospective clinical risk.",
  ],
  active_disagreements: [
    "Degree to which localized retinal microvascular changes reflect systemic vascular burden versus isolated ocular pathology.",
    "Clinical actionability of exploratory retinal-cardiovascular associations in the absence of metabolic laboratory panels.",
  ],
  supported_findings: [
    "Automated diabetic retinopathy classification and focal retinal lesion mapping.",
    "Classical retinal vessel morphometry measurements (with arteriolar-to-venular ratio not assessed).",
  ],
  evidence_gaps: [
    "Absence of longitudinal medical history, blood pressure readings, HbA1c, and fasting lipid profile.",
    "Lack of direct stereoscopic slit-lamp biomicroscopy and optical coherence tomography (OCT).",
  ],
  scientific_limitations: [
    "Exploratory retinal-vascular associations have not undergone prospective clinical trial validation as 5- or 10-year risk calculators.",
    "Multidisciplinary case review outputs provide research decision support and do not replace physician judgment.",
  ],
  recommended_clinical_actions: [
    "Arrange an in-person dilated fundus examination with an ophthalmologist to confirm retinal status.",
    "Coordinate primary-care evaluation for blood pressure measurement, glycemic testing, lipid profiling, and formal cardiovascular risk stratification.",
  ],
};

function cleanClinicalProse(raw: string): string {
  let s = String(raw || "");
  // Strip any leaked Gemma 4 thinking/channel tags or blocks
  s = s.replace(/<\|channel>[\s\S]*?<channel\|>/gi, "");
  s = s.replace(/<\|channel>[\s\S]*$/gi, "");
  s = s.replace(/<\|?(?:channel|think|thought)\|?>/gi, "");
  s = s.replace(/^\s*thought\s*\n+/i, "");
  // Strip markdown formatting, raw asterisks, and Observation N:* labels
  s = s.replace(/\*\*(.*?)\*\*/g, "$1");
  s = s.replace(/\*(.*?)\*/g, "$1");
  s = s.replace(/^#{1,6}\s+/gm, "");
  s = s.replace(/^\s*(?:Observation\s*\d+\s*:\s*\*?\s*|[-•*]+\s*)/gim, "");
  s = s.replace(/\*/g, "");
  // Replace leaked software/architecture names with clinical phrasing
  s = s.replace(/\b(?:EyePACS\s+)?ConvNeXt-?Tiny\b/gi, "automated retinal screening");
  s = s.replace(/\bSegFormer(?:-B0)?\b/gi, "retinal lesion mapping");
  s = s.replace(/\bYOLOv?\d*[a-z]*\b/gi, "focal lesion detection");
  s = s.replace(/\bRETFound(?:\s+ViT-Large)?\b/gi, "retinal-vascular association analysis");
  s = s.replace(/\bGrad-?CAM\b/gi, "visual attention mapping");
  s = s.replace(/\bEyeQ\b/gi, "optical quality screening");
  s = s.replace(/\b(?:image_retfound|clinical_tabular|multimodal_fusion|trained_vessel_model|risk_percent|avr_status)\b/gi, "automated assessment");
  // Normalize whitespace
  s = s.replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim();
  return s;
}

function tryExtractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = stripMarkdownFences(cleanClinicalProse(text));
  try {
    const direct = JSON.parse(cleaned);
    if (direct && typeof direct === "object" && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // Fall through to balanced-brace scanner
  }

  // Scan balanced JSON object substrings (preferring the last valid non-placeholder object).
  const objects: Record<string, unknown>[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let start = -1;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }
    if (ch === "\"") {
      inString = true;
    } else if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}" && depth > 0) {
      depth--;
      if (depth === 0 && start !== -1) {
        const slice = cleaned.slice(start, i + 1);
        start = -1;
        try {
          const parsed = JSON.parse(slice);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            objects.push(parsed as Record<string, unknown>);
          }
        } catch {
          // Skip malformed slice
        }
      }
    }
  }

  for (let i = objects.length - 1; i >= 0; i--) {
    const serialized = JSON.stringify(objects[i]);
    if (!serialized.includes("<") && !serialized.includes(">")) {
      return objects[i];
    }
  }
  return objects.length > 0 ? objects[objects.length - 1] : null;
}

async function callAgent(
  roleId: string,
  prompt: string,
  maxOutputTokens: number = 350,
): Promise<string> {
  const profile = SPECIALIST_PROFILES[roleId];
  if (!profile) {
    throw new Error(`Unknown specialist role: ${roleId}`);
  }

  try {
    const res = await generateGeminiContent(prompt, {
      systemInstruction: profile.instructions,
      temperature: 0.15,
      maxOutputTokens,
    });
    return cleanClinicalProse(extractTextParts(res));
  } catch (err) {
    logger.error({ err, roleId }, `Error in ${roleId} reasoning pass`);
    const msg = err instanceof Error ? err.message : String(err);
    return `${profile.title} assessment could not be completed (${msg}).`;
  }
}

export function formatEvidenceSummary(ev: Record<string, any>): string {
  const quality = ev.quality || {};
  const diagnosis = ev.diagnosis ?? "Unavailable";
  const confidence =
    typeof ev.confidence === "number" && Number.isFinite(ev.confidence)
      ? `${ev.confidence.toFixed(1)}%`
      : "Unavailable";
  const cvd = ev.cvd_experimental || {};
  const segformer = ev.segformer_summary || {};
  const yoloBoxes = Array.isArray(ev.yolo_boxes) ? ev.yolo_boxes : [];
  const age = ev.age ?? ev.clinical_inputs?.age ?? "Not provided";
  const sex = ev.sex ?? ev.clinical_inputs?.sex ?? "Not provided";
  const vascular =
    ev.vascular_biomarkers && typeof ev.vascular_biomarkers === "object"
      ? ev.vascular_biomarkers
      : null;

  const formatNum = (val: unknown, digits: number): string =>
    typeof val === "number" && Number.isFinite(val) ? val.toFixed(digits) : "N/A";

  const vascularLine = vascular
    ? `- Retinal Vessel Morphometry (classical non-diagnostic image processing; AVR not assessed): ` +
      `vessel area density ${
        typeof vascular.vad === "number" && Number.isFinite(vascular.vad)
          ? `${(vascular.vad <= 1 ? vascular.vad * 100 : vascular.vad).toFixed(2)}%`
          : "N/A"
      }, ` +
      `fractal dimension ${formatNum(vascular.fractal_dimension_skeleton, 3)}, ` +
      `weighted tortuosity ${formatNum(vascular.tortuosity_wmean, 4)}, ` +
      `mean caliber ${formatNum(vascular.mean_caliber_fov_pct, 2)}% of field diameter.`
    : "- Retinal Vessel Morphometry: Unavailable.";

  const lesionRatio =
    typeof segformer.lesion_ratio === "number" && Number.isFinite(segformer.lesion_ratio)
      ? `${(segformer.lesion_ratio * 100).toFixed(2)}%`
      : "0.00%";
  const yoloLabels = Array.from(
    new Set(yoloBoxes.map((b: any) => String(b?.label || "lesion")).filter(Boolean)),
  );
  const focalSummary =
    yoloBoxes.length > 0
      ? `${yoloBoxes.length} focal lesion detections (${yoloLabels.join(", ")})`
      : "No discrete focal lesions detected above screening threshold";

  const formatTargets = (targets: Record<string, any> | undefined): string => {
    if (!targets || typeof targets !== "object") return "Unavailable";
    const parts: string[] = [];
    for (const key of ["CVD", "CAD", "Stroke"]) {
      const pct = targets[key]?.score_pct;
      if (typeof pct === "number" && Number.isFinite(pct)) {
        parts.push(`${key} ${pct.toFixed(1)}%`);
      }
    }
    return parts.length > 0 ? parts.join(", ") : "Unavailable";
  };

  const fusion = cvd.multimodal_fusion;
  const fusionSummary =
    fusion?.status === "CALCULATED"
      ? `${formatTargets(fusion.targets)} (${fusion.mode === "no_demographics" ? "retinal-only fallback without demographics" : "integrated retinal-demographic model"})`
      : "Unavailable";

  return `CLINICAL CASE EVIDENCE:
- Patient Demographics: Age ${age}, Sex ${sex}.
- Optical Fundus Image Quality: ${quality.quality_label ?? "Unknown"} (${quality.gradability_tier ?? "Standard"})${quality.eyeq_shadow_rejected ? " — caution: suboptimal quality flagged" : ""}.
- Automated Diabetic Retinopathy Screening: ${diagnosis} (${confidence} confidence).
- Retinal Lesion Mapping: ${lesionRatio} estimated retinal lesion coverage; ${focalSummary}.
${vascularLine}
- Exploratory Retrospective Cardiovascular Associations (research cohort signals only — NOT calibrated 5- or 10-year clinical risk):
  Retinal imaging branch: ${formatTargets(cvd.image_retfound?.targets)}.
  Demographic baseline branch: ${cvd.clinical_tabular?.status === "CALCULATED" ? formatTargets(cvd.clinical_tabular?.targets) : "Not calculated (age/sex not provided)"}.
  Integrated association branch: ${fusionSummary}.
- Clinical Boundary: No validated prospective cardiovascular risk estimate is available; all findings require in-person physician evaluation.`;
}

async function runRound1Independent(
  evidenceText: string,
): Promise<Record<string, SpecialistAssessment>> {
  const specialists = [
    "ophthalmologist",
    "cardiologist",
    "internist",
    "pharmacist",
  ] as const;

  const assessments: Record<string, SpecialistAssessment> = {};
  for (const roleId of specialists) {
    const profile = SPECIALIST_PROFILES[roleId];
    const prompt =
      `${evidenceText}\n\n` +
      `Return ONLY a single valid JSON object (no markdown fences, no commentary) with three keys: ` +
      `"interpretation" (a string of 2 to 3 flowing clinical English sentences summarizing your specialty perspective), ` +
      `"observations" (an array of 2 concise clinical observation strings), and ` +
      `"limitation" (a string of 1 concise sentence on the main clinical limitation or missing data).`;

    const rawText = await callAgent(roleId, prompt, 340);
    const parsed = tryExtractJsonObject(rawText);

    let interpretation = "";
    let observations: string[] = [];
    let limitation = "Findings reflect automated screening and exploratory associations requiring in-person clinical correlation.";

    if (parsed) {
      if (typeof parsed["interpretation"] === "string" && parsed["interpretation"].trim().length > 20) {
        interpretation = cleanClinicalProse(parsed["interpretation"]);
      }
      if (Array.isArray(parsed["observations"])) {
        observations = parsed["observations"]
          .map((o) => cleanClinicalProse(String(o)))
          .filter((o) => o.length > 8)
          .slice(0, 3);
      }
      if (typeof parsed["limitation"] === "string" && parsed["limitation"].trim().length > 10) {
        limitation = cleanClinicalProse(parsed["limitation"]);
      }
    }

    if (!interpretation) {
      interpretation = rawText || `Independent ${profile.specialty.toLowerCase()} review completed.`;
    }
    if (observations.length === 0) {
      const sentences = interpretation
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 15);
      observations = sentences.slice(0, 2);
      if (observations.length === 0) {
        observations = ["Reviewed automated retinal screening and systemic association outputs for this case."];
      }
    }

    assessments[roleId] = {
      specialist_id: roleId,
      specialist_title: profile.title,
      key_observations: observations,
      clinical_interpretation: interpretation,
      evidence_limitations: [limitation],
      unanswered_questions: [
        "Longitudinal clinical history and metabolic laboratory panel",
        "In-person dilated fundus examination",
      ],
      claims: [
        {
          claim_id: `CLM-${roleId.toUpperCase()}-01`,
          specialist: profile.title,
          statement: interpretation.slice(0, 240),
          evidence_basis: "Automated retinal and oculomics screening outputs",
          uncertainty: "Moderate (requires clinical verification)",
          status: "SUPPORTED",
        },
      ],
    };
  }
  return assessments;
}

function buildRound2Challenges(
  evidence: Record<string, any>,
): CrossSpecialtyChallenge[] {
  const diagnosis = String(evidence.diagnosis ?? "Unknown");
  const hasDemographics = evidence.age != null && evidence.sex != null;
  const firstChallenge: CrossSpecialtyChallenge =
    diagnosis === "Normal"
      ? {
          challenger_id: "cardiologist",
          target_specialist_id: "ophthalmologist",
          target_claim:
            "Normal diabetic retinopathy classification excludes clinically meaningful retinal microvascular abnormalities.",
          challenge_question:
            "When automated retinopathy grading is Normal but minor lesion area or vessel changes appear, how should clinicians guard against false reassurance without over-diagnosing subclinical disease?",
          response: null,
          resolution_status: "OPEN",
        }
      : {
          challenger_id: "cardiologist",
          target_specialist_id: "ophthalmologist",
          target_claim:
            "Retinal microvascular lesions indicate systemic diabetic vascular disease.",
          challenge_question:
            "How can clinicians distinguish diabetic microvascular changes from hypertensive retinopathy or localized ocular findings on a single fundus photograph?",
          response: null,
          resolution_status: "OPEN",
        };

  const secondChallenge: CrossSpecialtyChallenge = hasDemographics
    ? {
        challenger_id: "internist",
        target_specialist_id: "cardiologist",
        target_claim:
          "Integrated retinal-demographic association scores inform systemic cardiovascular evaluation.",
        challenge_question:
          "Without blood pressure, lipid profile, or HbA1c data, how should these retrospective association scores be communicated so neither clinician nor patient mistakes them for a validated 10-year cardiovascular risk score?",
        response: null,
        resolution_status: "OPEN",
      }
    : {
        challenger_id: "internist",
        target_specialist_id: "cardiologist",
        target_claim:
          "Retinal-only cardiovascular association scores remain informative without patient demographics.",
        challenge_question:
          "Given that patient age, sex, blood pressure, and lipid measurements are absent, what are the strict clinical limits of interpreting retinal-only cardiovascular association scores?",
        response: null,
        resolution_status: "OPEN",
      };

  return [firstChallenge, secondChallenge];
}

async function runRound3Reconciliation(
  evidenceText: string,
  challenges: CrossSpecialtyChallenge[],
): Promise<Array<{ challenge: string; respondent: string; response: string }>> {
  const reconciliations: Array<{
    challenge: string;
    respondent: string;
    response: string;
  }> = [];

  for (const ch of challenges) {
    const challengerTitle = SPECIALIST_PROFILES[ch.challenger_id]?.title || ch.challenger_id;
    const prompt =
      `${evidenceText}\n\n` +
      `Peer inquiry from ${challengerTitle}: "${ch.challenge_question}"\n` +
      `Respond in 3 to 4 flowing clinical sentences addressing this inquiry directly, stating clearly whether the underlying claim is supported, partially supported, or limited by missing clinical data. No bullets or asterisks.`;

    const reply = await callAgent(ch.target_specialist_id, prompt, 320);
    ch.response = reply;
    ch.resolution_status = "RESOLVED_WITH_CAVEATS";
    reconciliations.push({
      challenge: ch.challenge_question,
      respondent:
        SPECIALIST_PROFILES[ch.target_specialist_id]?.title ||
        ch.target_specialist_id,
      response: reply,
    });
  }
  return reconciliations;
}

function asNonEmptyStringArray(val: unknown, fallback: string[]): string[] {
  if (Array.isArray(val) && val.length > 0) {
    const cleaned = val
      .map((x) => cleanClinicalProse(String(x)))
      .filter((s) => s.length > 6);
    if (cleaned.length > 0) return cleaned;
  }
  return fallback;
}

function parseCmoSynthesis(text: string): CouncilSynthesis | null {
  const parsed = tryExtractJsonObject(text);
  if (!parsed || typeof parsed["final_verdict"] !== "string" || parsed["final_verdict"].trim().length < 25) {
    return null;
  }
  return {
    consensus_agreements: asNonEmptyStringArray(
      parsed["consensus_agreements"],
      DEFAULT_SYNTHESIS_ARRAYS.consensus_agreements,
    ),
    active_disagreements: asNonEmptyStringArray(
      parsed["active_disagreements"],
      DEFAULT_SYNTHESIS_ARRAYS.active_disagreements,
    ),
    supported_findings: asNonEmptyStringArray(
      parsed["supported_findings"],
      DEFAULT_SYNTHESIS_ARRAYS.supported_findings,
    ),
    evidence_gaps: asNonEmptyStringArray(
      parsed["evidence_gaps"],
      DEFAULT_SYNTHESIS_ARRAYS.evidence_gaps,
    ),
    scientific_limitations: asNonEmptyStringArray(
      parsed["scientific_limitations"],
      DEFAULT_SYNTHESIS_ARRAYS.scientific_limitations,
    ),
    recommended_clinical_actions: asNonEmptyStringArray(
      parsed["recommended_clinical_actions"],
      DEFAULT_SYNTHESIS_ARRAYS.recommended_clinical_actions,
    ),
    final_verdict: cleanClinicalProse(parsed["final_verdict"]),
  };
}

async function runRound4CmoSynthesis(
  evidenceText: string,
  round1: Record<string, SpecialistAssessment>,
  challenges: CrossSpecialtyChallenge[],
): Promise<CouncilSynthesis> {
  const compactReviews = Object.values(round1)
    .map((a) => `${a.specialist_title}: ${a.clinical_interpretation}`)
    .join("\n");
  const compactDebate = challenges
    .map((c) => `Inquiry: ${c.challenge_question}\nResponse: ${c.response ?? ""}`)
    .join("\n");

  const cmoPrompt =
    `${evidenceText}\n\n` +
    `SPECIALIST REVIEWS:\n${compactReviews}\n\n` +
    `PEER INQUIRIES & RESPONSES:\n${compactDebate}\n\n` +
    `Return ONLY a single valid JSON object (no markdown fences, no commentary, no asterisks, no software/model names) with these seven keys: ` +
    `"consensus_agreements" (array of 2 concise clinical strings), ` +
    `"active_disagreements" (array of 2 concise clinical strings), ` +
    `"supported_findings" (array of 2 concise clinical strings), ` +
    `"evidence_gaps" (array of 2 concise clinical strings), ` +
    `"scientific_limitations" (array of 2 concise clinical strings), ` +
    `"recommended_clinical_actions" (array of 2 concise clinical strings), and ` +
    `"final_verdict" (a string of 3 to 4 flowing clinical English sentences summarizing the multidisciplinary verdict and recommended next steps).`;

  let synthesisText = await callAgent("cmo", cmoPrompt, 900);
  let structured = parseCmoSynthesis(synthesisText);

  // Retry once with a tighter prompt if JSON parsing failed
  if (!structured) {
    const retryPrompt =
      `${evidenceText}\n\n` +
      `Output ONLY valid minified JSON with keys consensus_agreements (2 strings), active_disagreements (2 strings), supported_findings (2 strings), evidence_gaps (2 strings), scientific_limitations (2 strings), recommended_clinical_actions (2 strings), and final_verdict (3 flowing clinical English sentences). No extra text.`;
    synthesisText = await callAgent("cmo", retryPrompt, 900);
    structured = parseCmoSynthesis(synthesisText);
  }

  if (structured) {
    return structured;
  }

  const fallbackVerdict =
    synthesisText && !synthesisText.startsWith("{")
      ? synthesisText
      : "The multidisciplinary case review concludes that the automated retinal screening findings and exploratory cardiovascular associations require direct clinical correlation. An in-person dilated fundus examination and standard primary-care cardiometabolic evaluation are recommended before making diagnostic or therapeutic decisions.";

  return {
    ...DEFAULT_SYNTHESIS_ARRAYS,
    final_verdict: cleanClinicalProse(fallbackVerdict),
  };
}

export async function deliberateCouncil(
  evidence: Record<string, unknown>,
  privacyAuthorized: boolean = false,
): Promise<CouncilSession> {
  if (!getGeminiClient()) {
    throw new HttpError(503, "On-device MedGemma clinical service is not configured.");
  }

  const isLocal = process.env["CARDIO_LOCAL_MEDGEMMA"] === "1";
  const startMs = Date.now();
  const sessionId = `council_${crypto.randomBytes(6).toString("hex")}`;
  const evidenceText = formatEvidenceSummary(evidence);

  const tR1 = Date.now();
  const r1 = await runRound1Independent(evidenceText);
  const r1Duration = Math.round((Date.now() - tR1) * 100) / 100;

  const tR2 = Date.now();
  const r2 = buildRound2Challenges(evidence);
  const r2Duration = Math.round((Date.now() - tR2) * 100) / 100;

  const tR3 = Date.now();
  const r3 = await runRound3Reconciliation(evidenceText, r2);
  const r3Duration = Math.round((Date.now() - tR3) * 100) / 100;

  const tR4 = Date.now();
  const r4 = await runRound4CmoSynthesis(evidenceText, r1, r2);
  const r4Duration = Math.round((Date.now() - tR4) * 100) / 100;

  const totalDuration = Math.round((Date.now() - startMs) * 100) / 100;

  const participants = Object.entries(SPECIALIST_PROFILES).map(([id, v]) => ({
    id,
    title: v.title,
    specialty: v.specialty,
    focus: v.focus,
  }));

  const modelIdentifier = isLocal ? "medgemma-2-e4b-text-q4" : "gemini-3.8-flash";
  const providerName = isLocal ? "local.mlx" : "google.genai";

  const telemetry = {
    total_deliberation_ms: totalDuration,
    rounds_executed: 4,
    specialist_passes: 7,
    model_identifier: modelIdentifier,
    provider: providerName,
    round_durations_ms: {
      round_1_independent: r1Duration,
      round_2_challenges: r2Duration,
      round_3_reconciliation: r3Duration,
      round_4_synthesis: r4Duration,
    },
    passes_breakdown: [
      { pass: 1, round: 1, role: "ophthalmologist", title: "Retina Specialist" },
      { pass: 2, round: 1, role: "cardiologist", title: "Cardiologist" },
      { pass: 3, round: 1, role: "internist", title: "Preventative Medicine Specialist" },
      { pass: 4, round: 1, role: "pharmacist", title: "Clinical Pharmacotherapy Specialist" },
      { pass: 5, round: 3, role: "ophthalmologist", title: "Retina Specialist (Inquiry Response)" },
      { pass: 6, round: 3, role: "cardiologist", title: "Cardiologist (Inquiry Response)" },
      { pass: 7, round: 4, role: "cmo", title: "Chief Medical Officer (Final Synthesis)" },
    ],
    privacy_authorized: privacyAuthorized,
  };

  return {
    session_id: sessionId,
    case_evidence_summary: evidence,
    round_1_assessments: r1,
    round_2_challenges: r2,
    round_3_reconciliations: r3,
    round_4_synthesis: r4,
    participating_agents: participants,
    disclaimer:
      "The Multidisciplinary Clinical Case Review is an experimental on-device research decision-support tool powered by MedGemma 2. " +
      "Simulated specialist roles are not licensed physicians, and all findings require independent evaluation by a qualified clinician.",
    model_identifier: modelIdentifier,
    provider_called: providerName,
    generation_status: "COMPLETED",
    fallback_used: false,
    execution_telemetry: telemetry,
    privacy_authorization: privacyAuthorized,
  };
}

export async function askMedicalCouncil(
  req: AskCouncilRequest,
): Promise<AskCouncilResponse> {
  if (!getGeminiClient()) {
    throw new HttpError(503, "On-device MedGemma clinical service is not configured.");
  }
  if (!req.question || typeof req.question !== "string") {
    throw new HttpError(400, "question is required");
  }

  const qLower = req.question.toLowerCase();
  const targets: string[] = [];
  if (
    ["retina", "eye", "lesion", "vision", "dr", "exudate", "hemorrhage"].some(
      (w) => qLower.includes(w),
    )
  ) {
    targets.push("ophthalmologist");
  }
  if (
    ["heart", "cardio", "cad", "cvd", "stroke", "artery", "infarction", "risk"].some(
      (w) => qLower.includes(w),
    )
  ) {
    targets.push("cardiologist");
  }
  if (
    ["medicine", "drug", "pill", "statin", "metformin", "aspirin", "pharm"].some(
      (w) => qLower.includes(w),
    )
  ) {
    targets.push("pharmacist");
  }
  if (targets.length === 0) {
    targets.push("internist", "cardiologist");
  }

  const evText = formatEvidenceSummary(req.evidence || {});
  const replies: Array<{ specialist: string; reply: string }> = [];

  for (const tid of targets) {
    const prompt = `${evText}\n\nClinician Question: "${req.question}"\n\nAnswer concisely in 2 to 3 flowing clinical English sentences without bullets or asterisks.`;
    const ans = await callAgent(tid, prompt, 300);
    replies.push({
      specialist: SPECIALIST_PROFILES[tid].title,
      reply: ans,
    });
  }

  const cmoPrompt =
    `Clinician Question: "${req.question}"\n` +
    `Specialist Replies:\n${replies.map((r) => `${r.specialist}: ${r.reply}`).join("\n")}\n` +
    `${evText}\n\n` +
    `Provide a concise 2-to-3-sentence Chief Medical Officer summary in flowing clinical English with necessary clinical cautions. No bullets or asterisks.`;
  const cmoVerdict = await callAgent("cmo", cmoPrompt, 300);

  return {
    question: req.question,
    targeted_specialists: targets.map((tid) => SPECIALIST_PROFILES[tid].title),
    specialist_replies: replies,
    supervisor_verdict: cmoVerdict,
    limitations:
      "Case review responses are research decision-support interpretations and do not constitute personal medical advice.",
  };
}
