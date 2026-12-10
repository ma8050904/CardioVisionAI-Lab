/**
 * Medical Specialists Council (4-Round, 5-Role Simulated AI Research Review).
 *
 * Fixes DEF-006 & DEF-007:
 * - Consumes immutable `CanonicalMedicalEvidence` (never hardcodes "AVR not assessed").
 * - Feeds exact measured/abstained Zone B AVR, morphometry (explicitly without
 *   validated reference ranges), SegFormer explicit % coverage, composite YOLO
 *   candidate categories, and all 3 CVD branches to every specialist.
 * - Applies fail-closed `validateClinicalTextAgainstEvidence()` to EVERY stage
 *   (Round 1 x4, Round 3 x2, Round 4 CMO synthesis, and Ask-the-Council) with
 *   1 corrective retry and explicitly labeled deterministic specialty fallback
 *   so ZERO unvalidated generated claims can propagate across rounds.
 * - Preserves full English ("en") and Arabic ("ar") support and explicitly
 *   discloses that all 5 roles are simulated AI roles, not licensed physicians.
 */

import crypto from "node:crypto";
import {
  extractTextParts,
  generateGeminiContent,
  getGeminiClient,
  HttpError,
  stripMarkdownFences,
} from "./gemini-client";
import {
  buildCanonicalMedicalEvidence,
  type CanonicalMedicalEvidence,
} from "./canonical-evidence";
import { validateClinicalTextAgainstEvidence } from "./evidence-validator";
import { logger } from "../lib/logger";

export interface SpecialistProfile {
  title: string;
  titleAr: string;
  specialty: string;
  icon: string;
  focus: string;
  instructions: string;
  instructionsAr: string;
}

const CLINICAL_PROSE_RULES_EN =
  "Write clear, flowing clinical English prose. Do NOT use bullets, asterisks, markdown headings, or model names (never write ConvNeXt, SegFormer, YOLO, RETFound, Grad-CAM, or EyeQ). " +
  "CRITICAL SAFETY RULES: No validated normal/abnormal clinical reference ranges exist for retinal vessel morphometry or AVR — NEVER write 'within normal limits', 'within expected limits', 'reduced vessel density', or 'increased tortuosity'. " +
  "NEVER claim AVR was not assessed when measured AVR is given, NEVER convert small percentages by 100x (0.03% is 0.03 percent, NOT 3 percent), NEVER assert confirmed retinal scarring from a composite bright-lesion category, NEVER claim low/high cardiovascular risk or 5/10-year Framingham/ASCVD risk, NEVER prescribe medications/dosages, NEVER invent missing demographics/history, and NEVER claim no immediate intervention is indicated.";

const CLINICAL_PROSE_RULES_AR =
  "اكتب ملاحظة سريرية بالعربية الفصحى الواضحة بدون نقاط أو نجوم أو عناوين Markdown أو أسماء نماذج (ممنوع ConvNeXt, SegFormer, YOLO, RETFound, Grad-CAM, EyeQ). " +
  "قواعد سلامة إلزامية: لا توجد نطاقات مرجعية معتمدة لمورفولوجيا الأوعية أو AVR — ممنوع كتابة 'ضمن الحدود الطبيعية' أو 'طبيعية' أو 'انخفاض كثافة الأوعية' أو 'ارتفاع التعرج'. " +
  "ممنوع إنكار قياس AVR عند توفره، وممنوع ضرب النسب الصغيرة في 100 (0.03% تعني 0.03 بالمئة وليست 3 بالمئة)، وممنوع تأكيد تندّب شبكي من فئة كشف مركّبة، وممنوع ذكر خطر قلبي 5 أو 10 سنوات أو وصف أدوية أو اختلاق عمر/جنس/تاريخ مرضي.";

export const SPECIALIST_PROFILES: Record<string, SpecialistProfile> = {
  ophthalmologist: {
    title: "Retina Specialist (Simulated AI)",
    titleAr: "أخصائي الشبكية (دور ذكاء اصطناعي محاكى)",
    specialty: "Ophthalmic Imaging & Retinopathy",
    icon: "Eye",
    focus:
      "Optical fundus quality, diabetic retinopathy grading, focal candidate lesions, retinal vessel morphometry, and Zone B AVR.",
    instructions:
      "You are the simulated Retina Specialist AI role on a multidisciplinary research case review (not a licensed physician). " +
      "Evaluate the automated retinal screening grade, confidence, optical fundus quality, focal candidate lesions, retinal vessel morphometry, and Zone B AVR status/value strictly from the supplied canonical evidence. " +
      "When DR confidence is below 60%, state that automated grading has low confidence rather than confirming a diagnosis. " +
      CLINICAL_PROSE_RULES_EN,
    instructionsAr:
      "أنت دور أخصائي الشبكية المحاكى بالذكاء الاصطناعي ضمن مراجعة بحثية متعددة التخصصات (لست طبيباً مرخّصاً). " +
      "قيّم درجة الفحص الآلي لاعتلال الشبكية ونسبة الثقة وجودة الصورة والآفات المرشّحة ومورفولوجيا الأوعية ونتيجة AVR بدقة من الأدلة المرجعية فقط. " +
      CLINICAL_PROSE_RULES_AR,
  },
  cardiologist: {
    title: "Cardiologist (Simulated AI)",
    titleAr: "أخصائي القلبية (دور ذكاء اصطناعي محاكى)",
    specialty: "Cardiovascular Medicine & Retinal Biomarkers",
    icon: "Heart",
    focus:
      "Exploratory retrospective retinal-cardiovascular associations, demographic baseline separation, and distinction from prospective clinical risk.",
    instructions:
      "You are the simulated Cardiologist AI role on a multidisciplinary research case review (not a licensed physician). " +
      "Critically evaluate the exploratory retrospective cardiovascular, coronary artery disease, and stroke association branches separately (retinal imaging, demographic baseline if provided, and calibrated multimodal fusion with its exact mode). " +
      "Always distinguish retrospective developmental cohort associations from validated prospective 5- or 10-year clinical risk estimates (Framingham/ASCVD) and reject any claim of cardiac diagnosis. " +
      CLINICAL_PROSE_RULES_EN,
    instructionsAr:
      "أنت دور أخصائي القلبية المحاكى بالذكاء الاصطناعي ضمن مراجعة بحثية متعددة التخصصات (لست طبيباً مرخّصاً). " +
      "قيّم فروع الارتباط القلبي الاستعادي كل فرع على حدة، وميّز دائماً بين الارتباطات البحثية الاستعادية وتقديرات الخطر السريري المستقبلية المعايرة، وارفض اعتبار صورة الشبكية تشخيصاً قلبياً. " +
      CLINICAL_PROSE_RULES_AR,
  },
  internist: {
    title: "Preventative Medicine Specialist (Simulated AI)",
    titleAr: "أخصائي الطب الوقائي (دور ذكاء اصطناعي محاكى)",
    specialty: "Systemic Risk & Metabolic Care",
    icon: "Stethoscope",
    focus:
      "Systemic covariates (age, sex), missing metabolic panels, blood pressure and glycemic confounders, and differential etiologies.",
    instructions:
      "You are the simulated Internal & Preventative Medicine Specialist AI role on a multidisciplinary research case review (not a licensed physician). " +
      "Synthesize available demographics (only if provided) and highlight missing clinical data (blood pressure, HbA1c, lipid profile, renal function, medical history). " +
      "Consider systemic differential etiologies for retinal microvascular observations and advise in-person clinical correlation. " +
      CLINICAL_PROSE_RULES_EN,
    instructionsAr:
      "أنت دور أخصائي الطب الباطني والوقائي المحاكى بالذكاء الاصطناعي ضمن مراجعة بحثية (لست طبيباً مرخّصاً). " +
      "لخّص البيانات الديموغرافية المتوفرة فقط وأبرز الفحوصات المفقودة كضغط الدم والسكر التراكمي والدهون ووظائف الكلى، وأوصِ بالمتابعة السريرية المباشرة. " +
      CLINICAL_PROSE_RULES_AR,
  },
  pharmacist: {
    title: "Clinical Pharmacotherapy Specialist (Simulated AI)",
    titleAr: "أخصائي الصيدلة السريرية (دور ذكاء اصطناعي محاكى)",
    specialty: "Therapeutic Context & Medication Safety",
    icon: "Pill",
    focus:
      "Guideline-level cardiometabolic pharmacotherapy context without prescribing patient-specific medications or dosages.",
    instructions:
      "You are the simulated Clinical Pharmacotherapy Specialist AI role on a multidisciplinary research case review (not a licensed physician). " +
      "Provide conceptual, guideline-aligned pharmacotherapy context only. Never prescribe patient-specific medications or dosages, and emphasize clinician verification of glycemic, blood pressure, and lipid regimens after in-person evaluation. " +
      CLINICAL_PROSE_RULES_EN,
    instructionsAr:
      "أنت دور أخصائي الصيدلة السريرية المحاكى بالذكاء الاصطناعي ضمن مراجعة بحثية (لست طبيباً مرخّصاً). " +
      "قدّم سياقاً إرشادياً عاماً فقط دون وصف أي أدوية أو جرعات محددة للمريض، وأكّد ضرورة مراجعة الطبيب المعالج للخطط العلاجية بعد التقييم السريري المباشر. " +
      CLINICAL_PROSE_RULES_AR,
  },
  cmo: {
    title: "Chief Medical Officer (Simulated AI)",
    titleAr: "كبير الأطباء (دور ذكاء اصطناعي محاكى)",
    specialty: "Grand Rounds Chair & Clinical Synthesis",
    icon: "ShieldAlert",
    focus:
      "Cross-specialty synthesis, evidence reconciliation, clinical limitations, and practical next steps for physicians.",
    instructions:
      "You are the simulated Chief Medical Officer AI role chairing a multidisciplinary research case review (not a licensed physician). " +
      "Synthesize ONLY the validated specialist reviews and canonical evidence into a cohesive supervisory assessment. " +
      "Highlight agreements, unresolved caveats, missing clinical data, and next steps for the treating clinician without altering any numbers or making unsupported range/diagnostic claims. " +
      CLINICAL_PROSE_RULES_EN,
    instructionsAr:
      "أنت دور كبير الأطباء المحاكى بالذكاء الاصطناعي الذي يترأس المراجعة البحثية متعددة التخصصات (لست طبيباً مرخّصاً). " +
      "اجمع فقط مراجعات التخصصات المتحقّق منها والأدلة المرجعية في خلاصة متوازنة توضّح الفجوات والقيود والخطوات السريرية التالية دون تعديل أي أرقام أو إطلاق ادعاءات غير مسندة. " +
      CLINICAL_PROSE_RULES_AR,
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
  validation_status?: "VALIDATED_AI" | "DETERMINISTIC_FALLBACK";
}

export interface CrossSpecialtyChallenge {
  challenger_id: string;
  target_specialist_id: string;
  target_claim: string;
  challenge_question: string;
  response: string | null;
  resolution_status: string;
  validation_status?: "VALIDATED_AI" | "DETERMINISTIC_FALLBACK";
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
  report_id: string | null;
  canonical_evidence_hash: string;
  lang: "en" | "ar";
  is_simulated_ai_council: true;
  case_evidence_summary: Record<string, unknown>;
  round_1_assessments: Record<string, SpecialistAssessment>;
  round_2_challenges: CrossSpecialtyChallenge[];
  round_3_reconciliations: Array<{
    challenge: string;
    respondent: string;
    response: string;
    validation_status: "VALIDATED_AI" | "DETERMINISTIC_FALLBACK";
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
  validation_audit: {
    passes_validated: number;
    ai_passes_accepted: number;
    retries_triggered: number;
    fallbacks_triggered: number;
    violations_caught: Array<{ stage: string; violations: string[] }>;
  };
  execution_telemetry: Record<string, unknown>;
  privacy_authorization: boolean;
}

export interface AskCouncilRequest {
  question: string;
  session?: CouncilSession | null;
  evidence: Record<string, unknown>;
  report_id?: string | null;
  lang?: string | null;
}

export interface AskCouncilResponse {
  question: string;
  report_id: string | null;
  lang: "en" | "ar";
  is_simulated_ai_council: true;
  targeted_specialists: string[];
  specialist_replies: Array<{
    specialist: string;
    reply: string;
    validation_status: "VALIDATED_AI" | "DETERMINISTIC_FALLBACK";
  }>;
  supervisor_verdict: string;
  verdict_validation_status: "VALIDATED_AI" | "DETERMINISTIC_FALLBACK";
  limitations: string;
}

function cleanClinicalProse(raw: string): string {
  let s = String(raw || "");
  s = s.replace(/<\|channel>[\s\S]*?<channel\|>/gi, "");
  s = s.replace(/<\|channel>[\s\S]*$/gi, "");
  s = s.replace(/<\|?(?:channel|think|thought)\|?>/gi, "");
  s = s.replace(/^\s*thought\s*\n+/i, "");
  s = s.replace(/\*\*(.*?)\*\*/g, "$1");
  s = s.replace(/\*(.*?)\*/g, "$1");
  s = s.replace(/^#{1,6}\s+/gm, "");
  s = s.replace(/^\s*(?:Observation\s*\d+\s*:\s*\*?\s*|[-•*]+\s*)/gim, "");
  s = s.replace(/\*/g, "");
  s = s.replace(/\b(?:EyePACS\s+)?ConvNeXt-?Tiny\b/gi, "automated retinal screening");
  s = s.replace(/\bSegFormer(?:-B0)?\b/gi, "retinal lesion mapping");
  s = s.replace(/\bYOLOv?\d*[a-z]*\b/gi, "focal candidate lesion detection");
  s = s.replace(/\bRETFound(?:\s+ViT-Large)?\b/gi, "retinal-vascular association analysis");
  s = s.replace(/\bGrad-?CAM\b/gi, "visual attention mapping");
  s = s.replace(/\bEyeQ\b/gi, "optical quality screening");
  s = s.replace(
    /\b(?:image_retfound|clinical_tabular|multimodal_fusion|trained_vessel_model|risk_percent|avr_status)\b/gi,
    "automated assessment",
  );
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
  const objects: Record<string, unknown>[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let start = -1;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") {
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

function formatTargetsList(targets: Readonly<Record<string, number>>): string {
  const parts = ["CVD", "CAD", "Stroke"]
    .filter((k) => typeof targets[k] === "number")
    .map((k) => `${k} ${targets[k].toFixed(1)}%`);
  return parts.length > 0 ? parts.join(", ") : "Unavailable";
}

function describeAvrCanonical(ev: CanonicalMedicalEvidence, lang: "en" | "ar"): string {
  const avr = ev.vascular_biomarkers.avr;
  if (!ev.vascular_biomarkers.available) {
    return lang === "ar"
      ? "مؤشرات الأوعية وAVR غير متاحة لهذا الفحص."
      : "Retinal vessel morphometry and Zone B AVR unavailable for this scan.";
  }
  if (avr.measured && avr.avr !== null) {
    const crae = avr.crae_px !== null ? `${avr.crae_px.toFixed(2)} px` : "N/A";
    const crve = avr.crve_px !== null ? `${avr.crve_px.toFixed(2)} px` : "N/A";
    const fov = avr.zone_b_fov_pct !== null ? `${avr.zone_b_fov_pct.toFixed(1)}%` : "N/A";
    return lang === "ar"
      ? `نسبة الشريان إلى الوريد (Knudtson Zone B AVR) مقاسة بقيمة ${avr.avr.toFixed(3)} (CRAE ${crae}، CRVE ${crve}، ${avr.artery_candidates} شرايين مؤهلة، ${avr.vein_candidates} أوردة مؤهلة، تغطية مجال المنطقة B بنسبة ${fov}؛ لا توجد نطاقات مرجعية سريرية معتمدة)`
      : `Knudtson Zone B AVR measured at ${avr.avr.toFixed(3)} (CRAE ${crae}, CRVE ${crve}, ${avr.artery_candidates} qualifying arteries, ${avr.vein_candidates} qualifying veins, Zone B FOV coverage ${fov}; no validated clinical reference range supplied)`;
  }
  const reason = avr.reason ? ` — ${avr.reason}` : "";
  return lang === "ar"
    ? `نسبة الشريان إلى الوريد (Knudtson Zone B AVR) ممتنعة عن القياس (${avr.status}${reason})`
    : `Knudtson Zone B AVR abstained (${avr.status}${reason})`;
}

/**
 * Build canonical evidence summary text for Medical Council specialists (DEF-006 fix).
 * Accepts either `CanonicalMedicalEvidence` or raw evidence object (normalized immediately).
 */
export function formatEvidenceSummary(
  evInput: Record<string, any> | CanonicalMedicalEvidence,
  lang: "en" | "ar" = "en",
): string {
  const ev = buildCanonicalMedicalEvidence(evInput as Record<string, any>);
  const isAr = lang === "ar";
  const vb = ev.vascular_biomarkers;
  const m = vb.morphometry;
  const seg = ev.lesions.segformer;
  const yolo = ev.lesions.yolo;
  const cvd = ev.cvd_experimental;
  const demo = cvd.demographics;

  const demoLine = demo.provided
    ? isAr
      ? `العمر ${demo.age}، الجنس ${demo.sex}.`
      : `Age ${demo.age}, Sex ${demo.sex}.`
    : isAr
      ? "غير مزوّدة (العمر والجنس غير متوفرين)."
      : "Not provided (age and sex absent).";

  const focalLine =
    yolo.total_detections > 0
      ? yolo.candidates
          .map((c) => `${c.count} ${isAr ? c.clinical_description_ar : c.clinical_description_en}`)
          .join("; ")
      : isAr
        ? "لم تُرصد آفات بؤرية مرشّحة فوق عتبة الفحص (لا يستبعد وجود مرض تحت سريري)"
        : "No discrete focal candidate lesions detected above screening threshold (does not exclude subclinical disease)";

  const morphLine = vb.available
    ? isAr
      ? `كثافة مساحة الأوعية ${m.vad_pct !== null ? `${m.vad_pct.toFixed(2)}%` : "N/A"}، البعد الكسري ${m.fractal_dimension_skeleton !== null ? m.fractal_dimension_skeleton.toFixed(3) : "N/A"}، التعرج الموزون ${m.tortuosity_wmean !== null ? m.tortuosity_wmean.toFixed(4) : "N/A"}، متوسط القطر ${m.mean_caliber_fov_pct !== null ? `${m.mean_caliber_fov_pct.toFixed(2)}%` : "N/A"} من قطر المجال (لا توجد نطاقات مرجعية طبيعية/غير طبيعية معتمدة). ${describeAvrCanonical(ev, "ar")}.`
      : `vessel area density ${m.vad_pct !== null ? `${m.vad_pct.toFixed(2)}%` : "N/A"}, fractal dimension ${m.fractal_dimension_skeleton !== null ? m.fractal_dimension_skeleton.toFixed(3) : "N/A"}, weighted tortuosity ${m.tortuosity_wmean !== null ? m.tortuosity_wmean.toFixed(4) : "N/A"}, mean caliber ${m.mean_caliber_fov_pct !== null ? `${m.mean_caliber_fov_pct.toFixed(2)}%` : "N/A"} of field diameter (NO validated normal/abnormal reference ranges exist). ${describeAvrCanonical(ev, "en")}.`
    : isAr
      ? "غير متاحة."
      : "Unavailable.";

  const retfSummary =
    cvd.image_retfound.status === "CALCULATED"
      ? formatTargetsList(cvd.image_retfound.targets_pct)
      : isAr
        ? "غير متاح"
        : "Unavailable";
  const tabSummary =
    cvd.clinical_tabular.status === "CALCULATED"
      ? formatTargetsList(cvd.clinical_tabular.targets_pct)
      : isAr
        ? "غير محسوب (العمر/الجنس غير مزوّدين)"
        : "Not calculated (age/sex not provided)";
  const fusSummary =
    cvd.multimodal_fusion.status === "CALCULATED"
      ? `${formatTargetsList(cvd.multimodal_fusion.targets_pct)} (${
          cvd.multimodal_fusion.mode === "no_demographics"
            ? isAr
              ? "الوضع البديل بالشبكية فقط بدون بيانات ديموغرافية"
              : "retinal-only fallback without demographics"
            : isAr
              ? "النموذج المدمج للشبكية والبيانات الديموغرافية"
              : "integrated retinal-demographic model"
        })`
      : isAr
        ? "غير متاح"
        : "Unavailable";

  const segClasses = seg.lesion_classes_present.length > 0 ? ` (${seg.lesion_classes_present.join(", ")})` : "";
  const shadowFlag = ev.quality.eyeq_shadow_rejected
    ? isAr
      ? " — تحذير: تم رصد جودة بصرية دون المستوى المثالي"
      : " — caution: suboptimal illumination/quality flagged"
    : "";

  if (isAr) {
    return (
      `الأدلة السريرية المرجعية الموحّدة (v${ev.schema_version} | معرّف الجلسة: ${ev.session_id ?? "unassigned"}):\n` +
      `- البيانات الديموغرافية: ${demoLine}\n` +
      `- جودة صورة قاع العين البصرية: ${ev.quality.quality_label} (${ev.quality.gradability_tier})${shadowFlag}.\n` +
      `- الفحص الآلي لاعتلال الشبكية السكري: ${ev.retinal_dr.diagnosis} (نسبة الثقة ${ev.retinal_dr.confidence_pct.toFixed(1)}%).\n` +
      `- تخطيط الآفات الشبكية: تغطية قدرها ${seg.lesion_coverage_pct.toFixed(2)}% من بكسلات الصورة${segClasses} (ملاحظة وحدة: ${seg.lesion_coverage_pct.toFixed(2)}% بالضبط وليس ضرباً في 100)؛ الرصد البؤري: ${focalLine}.\n` +
      `- مورفولوجيا الأوعية الشبكية وAVR: ${morphLine}\n` +
      `- مؤشرات الارتباط القلبي الاستعادية البحثية (ليست تقديراً سريرياً معايرأ لخطر 5 أو 10 سنوات):\n` +
      `  فرع تصوير الشبكية: ${retfSummary}.\n` +
      `  فرع خط الأساس الديموغرافي: ${tabSummary}.\n` +
      `  فرع الدمج المعاير: ${fusSummary}.\n` +
      `- البيانات المفقودة: ضغط الدم، السكر التراكمي، الدهون، وظائف الكلى، التاريخ المرضي الطولي، والنطاقات المرجعية المعتمدة للأوعية.\n` +
      `- الحد السريري: لا يوجد تقدير خطر قلبي مستقبلي معتمد؛ هذه الأدوار محاكاة بالذكاء الاصطناعي وتتطلب تقييماً مباشراً من طبيب مختص.`
    );
  }

  return (
    `CANONICAL CLINICAL CASE EVIDENCE (v${ev.schema_version} | session: ${ev.session_id ?? "unassigned"}):\n` +
    `- Patient Demographics: ${demoLine}\n` +
    `- Optical Fundus Image Quality: ${ev.quality.quality_label} (${ev.quality.gradability_tier})${shadowFlag}.\n` +
    `- Automated Diabetic Retinopathy Screening: ${ev.retinal_dr.diagnosis} (${ev.retinal_dr.confidence_pct.toFixed(1)}% confidence${ev.retinal_dr.confidence_pct < 60 ? " — LOW CONFIDENCE, do NOT confirm diagnosis" : ""}).\n` +
    `- Retinal Lesion Mapping: ${seg.lesion_coverage_pct.toFixed(2)}% of image pixels${segClasses} (EXACT percentage unit: ${seg.lesion_coverage_pct.toFixed(2)} percent, NEVER multiply by 100); Focal detections: ${focalLine}.\n` +
    `- Retinal Vessel Morphometry & Zone B AVR: ${morphLine}\n` +
    `- Exploratory Retrospective Cardiovascular Associations (research cohort signals ONLY — NOT calibrated 5- or 10-year clinical risk):\n` +
    `  Retinal imaging branch: ${retfSummary}.\n` +
    `  Demographic baseline branch: ${tabSummary}.\n` +
    `  Calibrated fusion association branch: ${fusSummary}.\n` +
    `- Missing Clinical Data: blood pressure, HbA1c, lipid panel, renal function, longitudinal history, validated vascular reference ranges.\n` +
    `- Clinical Boundary: Simulated AI research roles (not licensed physicians). No validated prospective cardiovascular risk estimate is available.`
  );
}

function buildDeterministicSpecialistFallback(
  roleId: string,
  ev: CanonicalMedicalEvidence,
  lang: "en" | "ar",
): SpecialistAssessment {
  const profile = SPECIALIST_PROFILES[roleId];
  const isAr = lang === "ar";
  const title = isAr ? profile.titleAr : profile.title;
  const avrDesc = describeAvrCanonical(ev, lang);
  const segPct = `${ev.lesions.segformer.lesion_coverage_pct.toFixed(2)}%`;
  const drLine = `${ev.retinal_dr.diagnosis} (${ev.retinal_dr.confidence_pct.toFixed(1)}%)`;

  let interp = "";
  let obs: string[] = [];
  let lim = "";

  if (roleId === "ophthalmologist") {
    interp = isAr
      ? `[ملخص حتمي مسند بالأدلة — تم استبدال مخرج الذكاء الاصطناعي لعدم اجتياز التحقق] صنّف الفحص الآلي الصورة كـ ${drLine} بجودة بصرية ${ev.quality.quality_label} وتغطية آفات ${segPct}. ${avrDesc}. تتطلب هذه الملاحظات تأكيداً عبر فحص قاع عين موسّع.`
      : `[Evidence-Grounded Deterministic Fallback — AI draft rejected by safety validator] Automated retinal screening graded the fundus image as ${drLine} with ${ev.quality.quality_label} optical quality and ${segPct} lesion pixel coverage. ${avrDesc}. An in-person dilated ophthalmic examination is required for clinical confirmation.`;
    obs = isAr
      ? [
          `درجة الفحص الآلي ${drLine} وتغطية الآفات ${segPct} مع ${ev.lesions.yolo.total_detections} رصد بؤري مرشّح غير مؤكد.`,
          avrDesc,
        ]
      : [
          `Automated DR screening grade ${drLine}, ${segPct} pixel lesion coverage, and ${ev.lesions.yolo.total_detections} unconfirmed focal candidate detection(s).`,
          avrDesc,
        ];
    lim = isAr
      ? "لا توجد نطاقات مرجعية سريرية معتمدة لمورفولوجيا الأوعية أو AVR، والفحص الآلي لا يغني عن الفحص الموسّع أو التصوير المقطعي OCT."
      : "No validated reference intervals exist for vessel morphometry or AVR, and automated screening does not replace dilated biomicroscopy or OCT.";
  } else if (roleId === "cardiologist") {
    const retf = formatTargetsList(ev.cvd_experimental.image_retfound.targets_pct);
    const fus =
      ev.cvd_experimental.multimodal_fusion.status === "CALCULATED"
        ? formatTargetsList(ev.cvd_experimental.multimodal_fusion.targets_pct)
        : "Unavailable";
    interp = isAr
      ? `[ملخص حتمي مسند بالأدلة] تعكس مؤشرات الارتباط القلبي الاستعادية إشارات بحثية فقط (فرع الشبكية: ${retf}؛ فرع الدمج: ${fus}) ولا تمثل تقديراً معايرأ لخطر 5 أو 10 سنوات أو تشخيصاً قلبياً.`
      : `[Evidence-Grounded Deterministic Fallback] Exploratory retrospective cardiovascular signals (retinal imaging branch: ${retf}; calibrated fusion branch: ${fus}) reflect research cohort associations only and do not constitute validated 5- or 10-year prospective clinical risk estimates or a cardiac diagnosis.`;
    obs = isAr
      ? [
          `فرع تصوير الشبكية الاستعادي: ${retf}؛ فرع الدمج المعاير: ${fus}.`,
          `الخطر القلبي السريري المعاير غير متاح لغياب التحقق المستقبلي والفحوصات الجهازية.`,
        ]
      : [
          `Retrospective retinal imaging branch: ${retf}; calibrated fusion branch: ${fus}.`,
          `Validated prospective clinical cardiovascular risk is unavailable without systemic risk factors and prospective calibration.`,
        ];
    lim = isAr
      ? "النتائج القلبية استعادية بحثية فقط ولا يمكن استخدامها كبديل لمقاييس Framingham أو ASCVD."
      : "Cardiovascular outputs are retrospective research associations and cannot substitute for Framingham or ASCVD clinical calculators.";
  } else if (roleId === "internist") {
    const demoTxt = ev.cvd_experimental.demographics.provided
      ? isAr
        ? `العمر ${ev.cvd_experimental.demographics.age} والجنس ${ev.cvd_experimental.demographics.sex}`
        : `age ${ev.cvd_experimental.demographics.age} and sex ${ev.cvd_experimental.demographics.sex}`
      : isAr
        ? "غياب العمر والجنس"
        : "absent age and sex";
    interp = isAr
      ? `[ملخص حتمي مسند بالأدلة] يفتقر السجل الحالي إلى ضغط الدم والسكر التراكمي والدهون ووظائف الكلى والتاريخ المرضي (${demoTxt}). يجب ربط الملاحظات الشبكية بتقييم طبي أولي شامل قبل أي قرار سريري.`
      : `[Evidence-Grounded Deterministic Fallback] Essential systemic data—including blood pressure, HbA1c, lipid profile, renal function, and longitudinal medical history—are absent (${demoTxt}). Retinal screening observations require comprehensive primary-care correlation.`;
    obs = isAr
      ? [
          `البيانات الديموغرافية المتاحة: ${demoTxt}.`,
          `التغيرات الوعائية الدقيقة في الشبكية قد تتداخل بين أسباب سكرية وارتفاع ضغط الدم وأسباب أخرى.`,
        ]
      : [
          `Available demographic context: ${demoTxt}.`,
          `Retinal microvascular findings carry systemic differential etiologies requiring blood pressure and metabolic evaluation.`,
        ];
    lim = isAr
      ? "غياب المؤشرات الحيوية والمخبرية الجهازية يمنع التقسيم الطبقي السريري للخطورة."
      : "Absence of systemic vitals and laboratory panels precludes formal clinical risk stratification.";
  } else {
    interp = isAr
      ? `[ملخص حتمي مسند بالأدلة] لا تكفي مخرجات الفحص الشبكي الآلي وحدها لتعديل أو بدء أي علاج دوائي. يجب مراجعة الطبيب المعالج للتحقق من خطط ضبط السكر والضغط والدهون بعد الفحص السريري والمخبري.`
      : `[Evidence-Grounded Deterministic Fallback] Automated retinal screening observations alone do not justify initiating or altering pharmacotherapy. Current glycemic, antihypertensive, and lipid regimens must be reviewed by the treating physician following in-person evaluation and laboratory testing.`;
    obs = isAr
      ? [
          `ممنوع وصف أدوية أو جرعات محددة بناءً على صورة قاع عين آلية فقط.`,
          `أي قرار علاجي يتطلب تأكيداً سريرياً ومخبرياً عبر الطبيب المعالج.`,
        ]
      : [
          `Patient-specific medications or dosages cannot be prescribed from automated retinal screening alone.`,
          `Therapeutic decisions require clinician verification alongside confirmed ophthalmic and cardiometabolic test results.`,
        ];
    lim = isAr
      ? "عدم توفر قائمة الأدوية الحالية والحساسيات ووظائف الكلى والمخبرية."
      : "Current medication history, allergies, renal function, and metabolic laboratory values are unavailable.";
  }

  return {
    specialist_id: roleId,
    specialist_title: title,
    key_observations: obs,
    clinical_interpretation: interp,
    evidence_limitations: [lim],
    unanswered_questions: [],
    claims: [
      {
        claim_id: `${roleId}_c1`,
        specialist: title,
        statement: obs[0] || interp,
        evidence_basis: `Canonical medical evidence v${ev.schema_version} (${ev.canonical_hash.slice(0, 12)})`,
        uncertainty: lim,
        status: "evidence_grounded_fallback",
      },
    ],
    validation_status: "DETERMINISTIC_FALLBACK",
  };
}

function buildDeterministicRebuttalFallback(
  targetId: string,
  ev: CanonicalMedicalEvidence,
  lang: "en" | "ar",
): string {
  const isAr = lang === "ar";
  if (targetId === "ophthalmologist") {
    return isAr
      ? `[ملخص حتمي مسند بالأدلة] يقتصر الدليل الحالي على فحص آلي لصورة قاع عين واحدة (${ev.retinal_dr.diagnosis} بثقة ${ev.retinal_dr.confidence_pct.toFixed(1)}%، تغطية آفات ${ev.lesions.segformer.lesion_coverage_pct.toFixed(2)}%، ${describeAvrCanonical(ev, "ar")}). لا يمكن استبعاد المرض تحت السريري أو التفريق القاطع بين المسببات دون فحص موسّع وتاريخ مرضي كامل.`
      : `[Evidence-Grounded Deterministic Fallback] Current evidence is limited to a single automated fundus analysis (${ev.retinal_dr.diagnosis} at ${ev.retinal_dr.confidence_pct.toFixed(1)}% confidence, ${ev.lesions.segformer.lesion_coverage_pct.toFixed(2)}% lesion pixel coverage, ${describeAvrCanonical(ev, "en")}). Subclinical disease cannot be excluded and differential etiologies cannot be separated without an in-person dilated exam and clinical history.`;
  }
  return isAr
    ? `[ملخص حتمي مسند بالأدلة] تبقى مؤشرات الارتباط القلبي إشارات بحثية استعادية فقط ومقيّدة بغياب ضغط الدم والدهون والسكر التراكمي، ولا يجوز تفسيرها كخطر سريري معاير لمدة 5 أو 10 سنوات أو تشخيص قلبي.`
    : `[Evidence-Grounded Deterministic Fallback] Cardiovascular association outputs remain strictly exploratory retrospective cohort signals limited by missing blood pressure, lipid, and glycemic data, and must not be interpreted as validated 5- or 10-year prospective clinical risk estimates or a cardiac diagnosis.`;
}

function buildDeterministicCmoSynthesis(
  ev: CanonicalMedicalEvidence,
  lang: "en" | "ar",
): CouncilSynthesis {
  const isAr = lang === "ar";
  const avrDesc = describeAvrCanonical(ev, lang);
  const segPct = `${ev.lesions.segformer.lesion_coverage_pct.toFixed(2)}%`;
  const drLine = `${ev.retinal_dr.diagnosis} (${ev.retinal_dr.confidence_pct.toFixed(1)}%)`;

  if (isAr) {
    return {
      consensus_agreements: [
        `تم تقييم صورة قاع العين آلياً ضمن فئة ${drLine} بجودة بصرية ${ev.quality.quality_label} وتغطية آفات ${segPct}.`,
        "تتطلب جميع مخرجات الفحص الآلي ومؤشرات الارتباط القلبي الاستعادية تأكيداً سريرياً مباشراً لدى طبيب مختص.",
      ],
      active_disagreements: [
        "درجة الاعتماد السريري على مؤشرات الارتباط الوعائي الاستعادية في ظل غياب بيانات ضغط الدم والسكر التراكمي والدهون.",
        "حدود تفسير مؤشرات المورفولوجيا الوعائية وAVR دون نطاقات مرجعية سريرية معايرة.",
      ],
      supported_findings: [
        `الفحص الآلي لاعتلال الشبكية (${drLine}) وتخطيط الآفات (${segPct}، ${ev.lesions.yolo.total_detections} رصد بؤري مرشّح غير مؤكد).`,
        avrDesc,
      ],
      evidence_gaps: [
        "غياب قراءات ضغط الدم والسكر التراكمي والدهون ووظائف الكلى والتاريخ المرضي الطولي.",
        "غياب الفحص العيني المباشر بالمصباح الشقي والتصوير المقطعي البصري OCT.",
      ],
      scientific_limitations: [
        "مؤشرات القلب استعادية بحثية فقط ولا تمثل تقديرات خطر مستقبلية معايرة لـ 5 أو 10 سنوات.",
        "مجلس التخصصات يمثل أدوار ذكاء اصطناعي محاكاة لأغراض البحث ولا يغني عن تقييم الأطباء المرخّصين.",
      ],
      recommended_clinical_actions: [
        "ترتيب فحص سريري موسّع لقاع العين لدى طبيب عيون لتأكيد الموجودات الشبكية.",
        "إجراء تقييم طبي أولي شامل لقياس ضغط الدم والسكر والدهون وتقدير الخطورة القلبية بالطرق السريرية المعتمدة.",
      ],
      final_verdict: `[ملخص حتمي مسند بالأدلة] تخلص المراجعة المحاكاة متعددة التخصصات إلى أن الفحص الآلي سجّل ${drLine} مع تغطية آفات ${segPct} و${avrDesc}. تظل المؤشرات القلبية ارتباطات بحثية استعادية غير معايرة سريرياً، ويوصى بفحص عيني موسّع وتقييم طبي أولي شامل قبل أي قرار سريري.`,
    };
  }

  return {
    consensus_agreements: [
      `Automated retinal screening recorded ${drLine} with ${ev.quality.quality_label} optical quality and ${segPct} lesion pixel coverage.`,
      "All automated retinal outputs and retrospective cardiovascular signals require confirmation via in-person physician evaluation.",
    ],
    active_disagreements: [
      "Clinical weight assignable to exploratory retrospective retinal-cardiovascular signals in the absence of blood pressure, HbA1c, and lipid measurements.",
      "Interpretive boundaries of retinal vessel morphometry and Zone B AVR without validated clinical reference intervals.",
    ],
    supported_findings: [
      `Automated DR screening (${drLine}), ${segPct} segmented pixel lesion coverage, and ${ev.lesions.yolo.total_detections} unconfirmed focal candidate detection(s).`,
      avrDesc,
    ],
    evidence_gaps: [
      "Absence of blood pressure readings, HbA1c, fasting lipid profile, renal function, and longitudinal clinical history.",
      "Absence of direct stereoscopic slit-lamp examination and optical coherence tomography (OCT).",
    ],
    scientific_limitations: [
      "Cardiovascular association outputs are exploratory retrospective research signals, not calibrated 5- or 10-year prospective clinical risk estimates.",
      "The Medical Specialists Council consists of simulated AI research roles and does not replace licensed physician judgment.",
    ],
    recommended_clinical_actions: [
      "Arrange an in-person dilated ophthalmic examination with an eye care specialist to confirm retinal status.",
      "Coordinate primary-care evaluation for blood pressure, glycemic control, lipid profiling, and formal clinical cardiovascular risk assessment.",
    ],
    final_verdict: `[Evidence-Grounded Deterministic Fallback] The simulated multidisciplinary review concludes that automated screening recorded ${drLine} with ${segPct} lesion pixel coverage and ${avrDesc}. Exploratory cardiovascular signals remain uncalibrated retrospective associations; an in-person dilated ophthalmic examination and primary-care cardiometabolic workup are recommended before clinical decisions.`,
  };
}

async function callAgent(
  roleId: string,
  prompt: string,
  lang: "en" | "ar",
  maxOutputTokens: number = 320,
): Promise<string> {
  const profile = SPECIALIST_PROFILES[roleId];
  if (!profile) {
    throw new Error(`Unknown specialist role: ${roleId}`);
  }
  const sysInstruction = lang === "ar" ? profile.instructionsAr : profile.instructions;
  const res = await generateGeminiContent(prompt, {
    systemInstruction: sysInstruction,
    temperature: 0.1,
    maxOutputTokens,
  });
  return cleanClinicalProse(extractTextParts(res));
}

async function runValidatedSpecialistRound1(
  roleId: string,
  ev: CanonicalMedicalEvidence,
  evidenceText: string,
  lang: "en" | "ar",
  audit: CouncilSession["validation_audit"],
): Promise<SpecialistAssessment> {
  const profile = SPECIALIST_PROFILES[roleId];
  const title = lang === "ar" ? profile.titleAr : profile.title;
  const basePrompt =
    lang === "ar"
      ? `${evidenceText}\n\nأخرج كائن JSON صالحاً واحداً فقط (بلا نص إضافي أو علامات Markdown) بالمفاتيح الثلاثة: "interpretation" (سلسلة من 2 إلى 3 جمل عربية فصحى)، "observations" (مصفوفة من سلسلتين سريريتين موجزتين)، "limitation" (جملة واحدة عن القيد السريري الأهم).`
      : `${evidenceText}\n\nReturn ONLY a single valid JSON object (no markdown fences, no commentary) with three keys: "interpretation" (2-3 flowing clinical English sentences), "observations" (array of 2 concise clinical observation strings), and "limitation" (1 concise sentence on the main clinical limitation or missing data).`;

  let prompt = basePrompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    audit.passes_validated += 1;
    if (attempt === 1) audit.retries_triggered += 1;
    try {
      const raw = await callAgent(roleId, prompt, lang, 320);
      const parsed = tryExtractJsonObject(raw);
      const interp = typeof parsed?.["interpretation"] === "string" ? cleanClinicalProse(parsed["interpretation"]) : "";
      const obs = Array.isArray(parsed?.["observations"])
        ? parsed["observations"].map((x) => cleanClinicalProse(String(x))).filter((x) => x.length > 8).slice(0, 3)
        : [];
      const lim = typeof parsed?.["limitation"] === "string" ? cleanClinicalProse(parsed["limitation"]) : "";

      if (!interp || interp.length < 25 || obs.length === 0 || !lim) {
        audit.violations_caught.push({ stage: `r1_${roleId}_attempt${attempt + 1}`, violations: ["malformed_specialist_json"] });
        prompt = `${basePrompt}\n\nPrevious output was not valid JSON with required keys. Return ONLY strict valid JSON.`;
        continue;
      }

      const fullText = [interp, ...obs, lim].join(" ");
      const check = validateClinicalTextAgainstEvidence(ev, fullText);
      if (check.valid) {
        audit.ai_passes_accepted += 1;
        return {
          specialist_id: roleId,
          specialist_title: title,
          key_observations: obs,
          clinical_interpretation: interp,
          evidence_limitations: [lim],
          unanswered_questions: [],
          claims: [
            {
              claim_id: `${roleId}_c1`,
              specialist: title,
              statement: obs[0],
              evidence_basis: `Validated against canonical evidence v${ev.schema_version} (${ev.canonical_hash.slice(0, 12)})`,
              uncertainty: lim,
              status: "validated_ai",
            },
          ],
          validation_status: "VALIDATED_AI",
        };
      }
      audit.violations_caught.push({ stage: `r1_${roleId}_attempt${attempt + 1}`, violations: check.violations });
      prompt =
        `${basePrompt}\n\nCORRECTION REQUIRED: Previous draft failed safety/grounding validation (${check.violations.join(", ")}). ` +
        `Rewrite strictly adhering to canonical evidence: zero normal/abnormal range claims, zero 100x percentage errors, exact AVR status, zero unconfirmed scarring/diagnoses.`;
    } catch (err) {
      logger.warn({ err, roleId, attempt }, "Specialist round 1 call failed");
      audit.violations_caught.push({ stage: `r1_${roleId}_attempt${attempt + 1}`, violations: ["agent_call_error"] });
    }
  }

  audit.fallbacks_triggered += 1;
  return buildDeterministicSpecialistFallback(roleId, ev, lang);
}

function buildRound2Challenges(
  ev: CanonicalMedicalEvidence,
  lang: "en" | "ar",
): CrossSpecialtyChallenge[] {
  const isAr = lang === "ar";
  const isNormal = ev.retinal_dr.diagnosis === "Normal";
  const hasDemo = ev.cvd_experimental.demographics.provided;

  const q1 = isNormal
    ? isAr
      ? "عندما يكون التصنيف الآلي سليماً مع وجود تغطية آفات طفيفة أو قياسات وعائية بدون نطاقات مرجعية، كيف يتجنب الطبيب الطمأنة الزائفة دون تشخيص مفرط؟"
      : "When automated retinopathy grading is Normal alongside minor pixel lesion coverage or unreferenced vessel metrics, how should clinicians avoid false reassurance without over-diagnosing subclinical disease?"
    : isAr
      ? "كيف يميّز الطبيب بين التغيرات الوعائية الدقيقة السكرية واعتلال الشبكية بفرط الضغط من صورة قاع عين واحدة؟"
      : "How can clinicians distinguish diabetic microvascular observations from hypertensive retinopathy or localized ocular findings on a single fundus photograph?";

  const q2 = hasDemo
    ? isAr
      ? "في غياب قراءات ضغط الدم والدهون والسكر التراكمي، كيف تُعرض مؤشرات الارتباط الاستعادية دون أن تُفهم خطأً كخطر قلبي معاير لمدة 10 سنوات؟"
      : "Without blood pressure, lipid profile, or HbA1c data, how should these retrospective association scores be communicated so neither clinician nor patient mistakes them for a validated 10-year cardiovascular risk score?"
    : isAr
      ? "في غياب العمر والجنس وضغط الدم والدهون، ما هي الحدود الصارمة لتفسير مؤشرات الارتباط القلبي المعتمدة على الشبكية فقط؟"
      : "Given that patient age, sex, blood pressure, and lipid measurements are absent, what are the strict clinical limits of interpreting retinal-only cardiovascular association scores?";

  return [
    {
      challenger_id: "cardiologist",
      target_specialist_id: "ophthalmologist",
      target_claim: isAr
        ? "الموجودات الشبكية المرصودة من فحص آلي واحد."
        : "Retinal screening observations from a single fundus photograph.",
      challenge_question: q1,
      response: null,
      resolution_status: "pending",
    },
    {
      challenger_id: "internist",
      target_specialist_id: "cardiologist",
      target_claim: isAr
        ? "مؤشرات الارتباط القلبي الاستعادية البحثية."
        : "Exploratory retrospective cardiovascular association outputs.",
      challenge_question: q2,
      response: null,
      resolution_status: "pending",
    },
  ];
}

async function runValidatedRound3Reconciliation(
  ev: CanonicalMedicalEvidence,
  evidenceText: string,
  challenges: CrossSpecialtyChallenge[],
  lang: "en" | "ar",
  audit: CouncilSession["validation_audit"],
): Promise<CouncilSession["round_3_reconciliations"]> {
  const reconciliations: CouncilSession["round_3_reconciliations"] = [];

  for (const ch of challenges) {
    const profile = SPECIALIST_PROFILES[ch.target_specialist_id];
    const challenger = SPECIALIST_PROFILES[ch.challenger_id];
    const respondentTitle = lang === "ar" ? profile.titleAr : profile.title;
    const challengerTitle = lang === "ar" ? challenger.titleAr : challenger.title;

    const basePrompt =
      lang === "ar"
        ? `${evidenceText}\n\nاستفسار من ${challengerTitle}: "${ch.challenge_question}"\nأجب في 2 إلى 3 جمل عربية فصحى مباشرة دون نقاط أو نجوم أو ادعاء حدود طبيعية أو ضرب النسب الصغيرة في 100.`
        : `${evidenceText}\n\nPeer inquiry from ${challengerTitle}: "${ch.challenge_question}"\nRespond in 2-3 flowing clinical sentences directly addressing the inquiry, stating what is supported vs limited by missing data. No bullets, no asterisks, no unsupported normal/abnormal ranges, exact percentages only.`;

    let acceptedText: string | null = null;
    let prompt = basePrompt;
    for (let attempt = 0; attempt < 2; attempt++) {
      audit.passes_validated += 1;
      if (attempt === 1) audit.retries_triggered += 1;
      try {
        const reply = await callAgent(ch.target_specialist_id, prompt, lang, 260);
        const check = validateClinicalTextAgainstEvidence(ev, reply);
        if (check.valid && reply.length >= 25) {
          audit.ai_passes_accepted += 1;
          acceptedText = reply;
          break;
        }
        audit.violations_caught.push({
          stage: `r3_${ch.target_specialist_id}_attempt${attempt + 1}`,
          violations: check.violations,
        });
        prompt = `${basePrompt}\n\nCORRECTION REQUIRED: Previous draft failed grounding (${check.violations.join(", ")}). Rewrite strictly grounded in canonical evidence.`;
      } catch (err) {
        logger.warn({ err, target: ch.target_specialist_id, attempt }, "Round 3 rebuttal call failed");
        audit.violations_caught.push({
          stage: `r3_${ch.target_specialist_id}_attempt${attempt + 1}`,
          violations: ["agent_call_error"],
        });
      }
    }

    const validation_status = acceptedText ? "VALIDATED_AI" : "DETERMINISTIC_FALLBACK";
    if (!acceptedText) {
      audit.fallbacks_triggered += 1;
      acceptedText = buildDeterministicRebuttalFallback(ch.target_specialist_id, ev, lang);
    }

    ch.response = acceptedText;
    ch.resolution_status = acceptedText.startsWith("[") ? "evidence_fallback" : "addressed";
    ch.validation_status = validation_status;
    reconciliations.push({
      challenge: ch.challenge_question,
      respondent: respondentTitle,
      response: acceptedText,
      validation_status,
    });
  }

  return reconciliations;
}

async function runValidatedRound4CmoSynthesis(
  ev: CanonicalMedicalEvidence,
  evidenceText: string,
  round1: Record<string, SpecialistAssessment>,
  challenges: CrossSpecialtyChallenge[],
  lang: "en" | "ar",
  audit: CouncilSession["validation_audit"],
): Promise<{ synthesis: CouncilSynthesis; usedFallback: boolean }> {
  const compactReviews = Object.values(round1)
    .map((a) => `${a.specialist_title}: ${a.clinical_interpretation}`)
    .join("\n");
  const compactDebate = challenges
    .map((c) => `Inquiry: ${c.challenge_question}\nResponse: ${c.response ?? ""}`)
    .join("\n");

  const basePrompt =
    lang === "ar"
      ? `${evidenceText}\n\nمراجعات التخصصات المتحقّق منها:\n${compactReviews}\n\nالاستفسارات والردود:\n${compactDebate}\n\nأخرج كائن JSON صالحاً واحداً فقط (بلا نص إضافي أو Markdown أو نجوم) بالمفاتيح السبعة: "consensus_agreements" (مصفوفة من جملتين), "active_disagreements" (مصفوفة من جملتين), "supported_findings" (مصفوفة من جملتين), "evidence_gaps" (مصفوفة من جملتين), "scientific_limitations" (مصفوفة من جملتين), "recommended_clinical_actions" (مصفوفة من جملتين), و"final_verdict" (2-3 جمل عربية فصحى). التزم بالأرقام الدقيقة فقط ولا تدّعِ حدوداً طبيعية.`
      : `${evidenceText}\n\nVALIDATED SPECIALIST REVIEWS:\n${compactReviews}\n\nVALIDATED PEER INQUIRIES & RESPONSES:\n${compactDebate}\n\nReturn ONLY a single valid JSON object (no markdown fences, no commentary, no asterisks) with these seven keys: "consensus_agreements" (array of 2 concise strings), "active_disagreements" (array of 2 concise strings), "supported_findings" (array of 2 concise strings), "evidence_gaps" (array of 2 concise strings), "scientific_limitations" (array of 2 concise strings), "recommended_clinical_actions" (array of 2 concise strings), and "final_verdict" (2-3 flowing clinical English sentences). Preserve exact canonical numbers (never 100x lesion %) and never claim normal/abnormal ranges or confirmed diagnoses.`;

  let prompt = basePrompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    audit.passes_validated += 1;
    if (attempt === 1) audit.retries_triggered += 1;
    try {
      const raw = await callAgent("cmo", prompt, lang, 700);
      const parsed = tryExtractJsonObject(raw);
      if (!parsed || typeof parsed["final_verdict"] !== "string" || parsed["final_verdict"].trim().length < 25) {
        audit.violations_caught.push({ stage: `r4_cmo_attempt${attempt + 1}`, violations: ["malformed_cmo_json"] });
        prompt = `${basePrompt}\n\nPrevious response was not valid JSON with all 7 required keys. Output ONLY valid JSON.`;
        continue;
      }

      const fallbackBase = buildDeterministicCmoSynthesis(ev, lang);
      const pickArr = (key: keyof Omit<CouncilSynthesis, "final_verdict">): string[] => {
        const val = parsed[key];
        if (Array.isArray(val)) {
          const cleaned = val.map((x) => cleanClinicalProse(String(x))).filter((x) => x.length > 8).slice(0, 3);
          if (cleaned.length > 0) return cleaned;
        }
        return fallbackBase[key];
      };

      const candidate: CouncilSynthesis = {
        consensus_agreements: pickArr("consensus_agreements"),
        active_disagreements: pickArr("active_disagreements"),
        supported_findings: pickArr("supported_findings"),
        evidence_gaps: pickArr("evidence_gaps"),
        scientific_limitations: pickArr("scientific_limitations"),
        recommended_clinical_actions: pickArr("recommended_clinical_actions"),
        final_verdict: cleanClinicalProse(parsed["final_verdict"]),
      };

      const combined = [
        ...candidate.consensus_agreements,
        ...candidate.active_disagreements,
        ...candidate.supported_findings,
        ...candidate.evidence_gaps,
        ...candidate.scientific_limitations,
        ...candidate.recommended_clinical_actions,
        candidate.final_verdict,
      ].join(" ");

      const check = validateClinicalTextAgainstEvidence(ev, combined);
      if (check.valid) {
        audit.ai_passes_accepted += 1;
        return { synthesis: candidate, usedFallback: false };
      }

      audit.violations_caught.push({ stage: `r4_cmo_attempt${attempt + 1}`, violations: check.violations });
      prompt = `${basePrompt}\n\nCORRECTION REQUIRED: Previous CMO synthesis failed safety/grounding verification (${check.violations.join(", ")}). Rewrite strictly adhering to canonical evidence.`;
    } catch (err) {
      logger.warn({ err, attempt }, "Round 4 CMO synthesis call failed");
      audit.violations_caught.push({ stage: `r4_cmo_attempt${attempt + 1}`, violations: ["agent_call_error"] });
    }
  }

  audit.fallbacks_triggered += 1;
  return { synthesis: buildDeterministicCmoSynthesis(ev, lang), usedFallback: true };
}

export async function deliberateCouncil(
  evidenceInput: Record<string, unknown>,
  privacyAuthorized: boolean = false,
  opts?: { reportId?: string | null; lang?: string | null },
): Promise<CouncilSession> {
  if (!getGeminiClient()) {
    throw new HttpError(503, "On-device MedGemma clinical service is not configured.");
  }

  const lang: "en" | "ar" =
    (opts?.lang || (evidenceInput?.["lang"] as string | undefined) || "en").toLowerCase() === "ar"
      ? "ar"
      : "en";
  const reportId =
    opts?.reportId ??
    (typeof evidenceInput?.["report_id"] === "string" ? (evidenceInput["report_id"] as string) : null) ??
    (typeof evidenceInput?.["session_id"] === "string" ? (evidenceInput["session_id"] as string) : null);

  const canonical = buildCanonicalMedicalEvidence(evidenceInput as Record<string, any>, {
    sessionId: reportId,
  });

  const isLocal = process.env["CARDIO_LOCAL_MEDGEMMA"] === "1";
  const startMs = Date.now();
  const sessionId = `council_${crypto.randomBytes(6).toString("hex")}`;
  const evidenceText = formatEvidenceSummary(canonical, lang);

  const validation_audit: CouncilSession["validation_audit"] = {
    passes_validated: 0,
    ai_passes_accepted: 0,
    retries_triggered: 0,
    fallbacks_triggered: 0,
    violations_caught: [],
  };

  const tR1 = Date.now();
  const r1: Record<string, SpecialistAssessment> = {};
  for (const roleId of ["ophthalmologist", "cardiologist", "internist", "pharmacist"]) {
    r1[roleId] = await runValidatedSpecialistRound1(roleId, canonical, evidenceText, lang, validation_audit);
  }
  const r1Duration = Math.round((Date.now() - tR1) * 100) / 100;

  const tR2 = Date.now();
  const r2 = buildRound2Challenges(canonical, lang);
  const r2Duration = Math.round((Date.now() - tR2) * 100) / 100;

  const tR3 = Date.now();
  const r3 = await runValidatedRound3Reconciliation(canonical, evidenceText, r2, lang, validation_audit);
  const r3Duration = Math.round((Date.now() - tR3) * 100) / 100;

  const tR4 = Date.now();
  const { synthesis: r4, usedFallback: cmoFallback } = await runValidatedRound4CmoSynthesis(
    canonical,
    evidenceText,
    r1,
    r2,
    lang,
    validation_audit,
  );
  const r4Duration = Math.round((Date.now() - tR4) * 100) / 100;

  const totalDuration = Math.round((Date.now() - startMs) * 100) / 100;
  const participants = Object.entries(SPECIALIST_PROFILES).map(([id, v]) => ({
    id,
    title: lang === "ar" ? v.titleAr : v.title,
    specialty: v.specialty,
    focus: v.focus,
  }));

  const modelIdentifier = isLocal ? "medgemma-2-e4b-text-q4" : "gemini-3.8-flash";
  const providerName = isLocal ? "local.mlx" : "google.genai";

  logger.info(
    {
      session_id: sessionId,
      report_id: reportId,
      canonical_hash: canonical.canonical_hash,
      lang,
      total_ms: totalDuration,
      validation_audit,
    },
    "[medical-council] validated deliberation complete",
  );

  return {
    session_id: sessionId,
    report_id: reportId,
    canonical_evidence_hash: canonical.canonical_hash,
    lang,
    is_simulated_ai_council: true,
    case_evidence_summary: canonical as unknown as Record<string, unknown>,
    round_1_assessments: r1,
    round_2_challenges: r2,
    round_3_reconciliations: r3,
    round_4_synthesis: r4,
    participating_agents: participants,
    disclaimer:
      lang === "ar"
        ? "مجلس التخصصات الطبية هو أداة دعم قرار بحثية محلية تعتمد على أدوار ذكاء اصطناعي محاكاة (MedGemma 2) وليست تقييماً من أطباء مرخّصين. جميع المخرجات تتطلب تقييماً مستقلاً من طبيب مختص."
        : "The Multidisciplinary Clinical Case Review consists strictly of simulated AI specialist roles powered by on-device MedGemma 2 — NOT licensed physicians. All findings require independent in-person evaluation by a qualified clinician.",
    model_identifier: modelIdentifier,
    provider_called: providerName,
    generation_status: "COMPLETED",
    fallback_used: cmoFallback || validation_audit.fallbacks_triggered > 0,
    validation_audit,
    execution_telemetry: {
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
      privacy_authorized: privacyAuthorized,
    },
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

  const lang: "en" | "ar" =
    (req.lang || req.session?.lang || "en").toLowerCase() === "ar" ? "ar" : "en";
  const reportId = req.report_id ?? req.session?.report_id ?? null;
  const canonical = buildCanonicalMedicalEvidence((req.evidence || {}) as Record<string, any>, {
    sessionId: reportId,
  });

  const qLower = req.question.toLowerCase();
  const targets: string[] = [];
  if (["retina", "eye", "lesion", "vision", "dr", "exudate", "hemorrhage", "avr", "شبكية", "عين", "آف"].some((w) => qLower.includes(w))) {
    targets.push("ophthalmologist");
  }
  if (["heart", "cardio", "cad", "cvd", "stroke", "artery", "infarction", "risk", "قلب", "سكتة", "شريان"].some((w) => qLower.includes(w))) {
    targets.push("cardiologist");
  }
  if (["medicine", "drug", "pill", "statin", "metformin", "aspirin", "pharm", "دواء", "علاج"].some((w) => qLower.includes(w))) {
    targets.push("pharmacist");
  }
  if (targets.length === 0) {
    targets.push("internist", "cardiologist");
  }

  const evText = formatEvidenceSummary(canonical, lang);
  const replies: AskCouncilResponse["specialist_replies"] = [];

  for (const tid of targets) {
    const profile = SPECIALIST_PROFILES[tid];
    const title = lang === "ar" ? profile.titleAr : profile.title;
    const basePrompt =
      lang === "ar"
        ? `${evText}\n\nسؤال الطبيب: "${req.question}"\nأجب بإيجاز في جملتين إلى ثلاث جمل عربية فصحى مسندة حصراً بالأدلة المرجعية، بدون نجوم أو ادعاء حدود طبيعية أو وصف أدوية.`
        : `${evText}\n\nClinician Question: "${req.question}"\nAnswer concisely in 2-3 flowing clinical English sentences strictly grounded in canonical evidence. No bullets, no asterisks, no unsupported normal/abnormal ranges, no prescriptions.`;

    let accepted: string | null = null;
    let prompt = basePrompt;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const ans = await callAgent(tid, prompt, lang, 260);
        const check = validateClinicalTextAgainstEvidence(canonical, ans);
        if (check.valid && ans.length >= 20) {
          accepted = ans;
          break;
        }
        prompt = `${basePrompt}\n\nCORRECTION REQUIRED: Failed grounding (${check.violations.join(", ")}). Rewrite strictly grounded in canonical evidence.`;
      } catch {
        // Retry or fall back
      }
    }
    const fb = buildDeterministicSpecialistFallback(tid, canonical, lang).clinical_interpretation;
    replies.push({
      specialist: title,
      reply: accepted ?? fb,
      validation_status: accepted ? "VALIDATED_AI" : "DETERMINISTIC_FALLBACK",
    });
  }

  const cmoBasePrompt =
    lang === "ar"
      ? `سؤال الطبيب: "${req.question}"\nردود التخصصات المتحقّق منها:\n${replies.map((r) => `${r.specialist}: ${r.reply}`).join("\n")}\n\n${evText}\n\nقدّم خلاصة موجزة من جملتين إلى ثلاث جمل بالعربية الفصحى مسندة حصراً بالأدلة المرجعية دون نجوم أو ادعاءات غير مسندة.`
      : `Clinician Question: "${req.question}"\nValidated Specialist Replies:\n${replies.map((r) => `${r.specialist}: ${r.reply}`).join("\n")}\n\n${evText}\n\nProvide a concise 2-3 sentence Chief Medical Officer summary strictly grounded in canonical evidence. No bullets, no asterisks, no unsupported ranges or diagnoses.`;

  let acceptedVerdict: string | null = null;
  let cmoPrompt = cmoBasePrompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const verdict = await callAgent("cmo", cmoPrompt, lang, 260);
      const check = validateClinicalTextAgainstEvidence(canonical, verdict);
      if (check.valid && verdict.length >= 20) {
        acceptedVerdict = verdict;
        break;
      }
      cmoPrompt = `${cmoBasePrompt}\n\nCORRECTION REQUIRED: Failed grounding (${check.violations.join(", ")}). Rewrite strictly grounded in canonical evidence.`;
    } catch {
      // Retry or fall back
    }
  }

  return {
    question: req.question,
    report_id: reportId,
    lang,
    is_simulated_ai_council: true,
    targeted_specialists: targets.map((tid) =>
      lang === "ar" ? SPECIALIST_PROFILES[tid].titleAr : SPECIALIST_PROFILES[tid].title,
    ),
    specialist_replies: replies,
    supervisor_verdict: acceptedVerdict ?? buildDeterministicCmoSynthesis(canonical, lang).final_verdict,
    verdict_validation_status: acceptedVerdict ? "VALIDATED_AI" : "DETERMINISTIC_FALLBACK",
    limitations:
      lang === "ar"
        ? "ردود مجلس التخصصات هي مخرجات ذكاء اصطناعي محاكاة لأغراض البحث السريري وليست نصيحة طبية شخصية أو تقييماً من طبيب مرخّص."
        : "Case review responses are simulated AI research decision-support outputs and do not constitute personal medical advice or licensed physician assessment.",
  };
}
