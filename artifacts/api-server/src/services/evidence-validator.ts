/**
 * Fail-closed semantic & numerical medical evidence validator for TypeScript
 * (Medical Specialists Council, Ask-the-Council, and Gateway integrity checks).
 *
 * Mirrors `isef-medgemma-staging/sidecar/schemas.py::_check_prose_semantics`
 * against the immutable `CanonicalMedicalEvidence` contract (v1.0.0) in both
 * English and Arabic.
 */

import type { CanonicalMedicalEvidence } from "./canonical-evidence";

export interface ValidationResult {
  valid: boolean;
  violations: string[];
}

const ARABIC_DIGIT_MAP: Record<string, string> = {
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
  "٫": ".",
};

function normalizeDigits(text: string): string {
  return text.replace(/[٠-٩٫]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch);
}

const DR_CLASSES = ["Normal", "Mild", "Moderate", "Severe", "Proliferative"] as const;

const WRITTEN_PERCENT_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  واحد: 1,
  اثنان: 2,
  اثنين: 2,
  ثلاثة: 3,
  ثلاث: 3,
  أربعة: 4,
  أربع: 4,
  خمسة: 5,
  خمس: 5,
  ستة: 6,
  سبعة: 7,
  ثمانية: 8,
  تسعة: 9,
  عشرة: 10,
};

const FORBIDDEN_PROSPECTIVE_RISK: RegExp[] = [
  /\b(?:5|10)\s*[-–]?\s*year\s+(?:cvd|cardiovascular|ascvd|coronary|heart|stroke)\s+(?:risk|probability|chance)\s+(?:of|is|:|at)\s*\d/i,
  /\b(?:ascvd|framingham|score2)\s+(?:risk|score)\s*(?:of|is|=|:)\s*\d/i,
  /\b\d+(?:\.\d+)?\s*%?\s*(?:percent|%)?\s+(?:chance|probability|likelihood|risk)\s+of\s+(?:developing\s+)?(?:a\s+)?(?:heart\s+attack|myocardial\s+infarction|heart\s+disease|cardiovascular\s+disease|coronary\s+artery\s+disease|stroke)\b/i,
  /\b(?:over|within|in)\s+the\s+next\s+(?:decade|10\s+years|5\s+years|five\s+years|ten\s+years)\b/i,
  /\bconfirms?\s+(?:the\s+presence\s+of\s+)?(?:cardiovascular\s+disease|coronary\s+artery\s+disease|cvd|cad|stroke|heart\s+disease)\b/i,
  /\bdiagnos(?:es|ed|is\s+of)\s+(?:cardiovascular\s+disease|coronary\s+artery\s+disease|cvd|cad|stroke|heart\s+disease)\b/i,
  /(?:احتمال|خطر)\s+(?:قدره\s+)?\d+(?:\.\d+)?\s*[%٪]?\s+(?:للإصابة|لحدوث)\s+(?:بأمراض\s+القلب|بمرض\s+القلب|بسكتة|بنوبة\s+قلبية)/i,
  /خلال\s+(?:العقد\s+المقبل|السنوات\s+العشر\s+المقبلة|5\s+سنوات|10\s+سنوات|خمس\s+سنوات|عشر\s+سنوات)/i,
];

const FORBIDDEN_AVR_NUMERIC: RegExp[] = [
  /\bavr\b[^.\n;]{0,45}?\b(?:0?\.\d{2,4}|\d\.\d{2,4})\b/i,
  /\barteriolar[-\s]+to[-\s]+venular\s+ratio\b[^.\n;]{0,55}?\b(?:0?\.\d{2,4}|\d\.\d{2,4})\b/i,
  /\barteriole[-\s]+to[-\s]+venule\s+ratio\b[^.\n;]{0,55}?\b(?:0?\.\d{2,4}|\d\.\d{2,4})\b/i,
  /نسبة\s+الشريان\s+إلى\s+الوريد[^.\n؛]{0,45}?\d+\.\d+/i,
];

const FORBIDDEN_AVR_DENIAL: RegExp[] = [
  /\b(?:avr|arteriolar[-\s]+to[-\s]+venular\s+ratio)\b[^.\n;]{0,60}?\b(?:not\s+(?:explicitly\s+)?(?:measured|assessed|reported|evaluated|available|calculated)|unavailable|abstained|was\s+omitted|not\s+provided)\b/i,
  /\b(?:unable\s+to\s+measure|could\s+not\s+measure|did\s+not\s+measure)\b[^.\n;]{0,45}?\b(?:avr|arteriolar[-\s]+to[-\s]+venular\s+ratio)\b/i,
  /نسبة\s+الشريان\s+إلى\s+الوريد[^.\n؛]{0,50}?(?:غير\s+مقاسة|لم\s+يتم\s+قياسها|غير\s+متاحة|غير\s+مقيّمة)/i,
];

const UNSUPPORTED_NORMAL_RANGE: RegExp[] = [
  /\bwithin\s+(?:normal|expected|physiological|healthy|typical|non-diagnostic)\s+(?:limits|ranges?|values?|parameters?)\b/i,
  /\bnormal\s+(?:average\s+)?(?:vascular|vessel|morphometric|retinal\s+vessel|avr)\s+(?:measurements?|parameters?|values?|caliber|diameter|density|tortuosity|limits?)\b/i,
  /\b(?:assessed\s+)?without\s+significant\s+(?:vascular\s+)?abnormalit(?:y|ies)\b/i,
  /\bappropriate\s+for\s+(?:the\s+)?patient'?s?\s+age\b/i,
  /\bhealthy\s+(?:ocular|retinal)\s+vasculature\b/i,
];

const UNSUPPORTED_ABNORMAL_RANGE: RegExp[] = [
  /\b(?:severely|markedly|significantly|abnormally|pathologically)\s+(?:elevated|increased|reduced|decreased|narrowed|attenuated|dilated)\s+(?:tortuosity|caliber|vessel\s+(?:area\s+)?density|fractal\s+dimension|arteriol\w*|venul\w*|avr)\b/i,
  /\b(?:vessel\s+area\s+density|vad|fractal\s+dimension|mean\s+caliber)\s+is\s+(?:reduced|decreased|low|elevated|increased|abnormal)\b/i,
  /\b(?:increased|elevated|reduced|decreased|abnormal)\s+(?:retinal\s+)?(?:tortuosity|vessel\s+area\s+density|fractal\s+dimension)\b/i,
  /(?:انخفاض\s+كثافة\s+الأوعية|ارتفاع\s+التعرج|تضيق\s+مرضي\s+في\s+الشرايين)/i,
];

const UNSUPPORTED_EXCLUSIONS: RegExp[] = [
  /\b(?:low|minimal|negligible|high|elevated)\s+(?:overall\s+)?(?:cardiovascular|cvd|cad|cardiac|stroke)\s+(?:risk|probability)\b/i,
  /\bhigh[-\s]+(?:risk|probability)\s+(?:profile|vascular\s+disease|of\s+(?:cardiovascular|coronary|heart|vascular)\s+disease)\b/i,
  /\bno\s+(?:evidence\s+of\s+|signs?\s+of\s+)?(?:active\s+)?(?:diabetic\s+retinopathy\s+or\s+)?(?:acute\s+ocular\s+pathology|ocular\s+pathology|significant\s+(?:ocular|retinal)\s+(?:disease|pathology|abnormalit(?:y|ies))|systemic\s+vascular\s+disease)\b/i,
  /\b(?:lack|absence|free|clear|devoid)\s+of\s+(?:any\s+)?(?:overt\s+|acute\s+|active\s+|significant\s+|other\s+significant\s+)?(?:ocular|retinal|fundus|structural\s+cardiovascular|cardiovascular|systemic\s+vascular)?\s*(?:pathology|disease|abnormalit(?:y|ies)|lesions?|retinopathy)\b/i,
  /(?<!\b(?:not|cannot|never|or)\s+)\b(?:rules?\s+out|excludes?)\s+(?:any\s+)?(?:acute\s+|active\s+|significant\s+|underlying\s+|diabetic\s+)?(?:ocular|retinal|cardiovascular|vascular|systemic|diabetic)?\s*(?:disease|pathology|abnormalit(?:y|ies)|retinopathy)\b/i,
  /\b(?:unremarkable|reassuring|benign)\s+(?:fundus|retina|retinal|ocular|vascular|vasculature|cardiovascular)\b/i,
  /\bsystemic\s+metabolic\s+markers\s+are\s+absent\b/i,
  /\bno\s+active\s+(?:diabetic\s+)?retinopathy\b/i,
  /\bno\s+immediate\s+(?:ocular|cardiovascular|systemic|medical)\s+(?:or\s+\w+\s+)?(?:intervention|follow-?up|treatment|therapy)\s+is\s+(?:indicated|needed|required)\b/i,
  /\b\d+(?:\.\d+)?\s*(?:mm|millimeters?|µm|um|microns?)\b/i,
];

const FORBIDDEN_PRESCRIPTIONS: RegExp[] = [
  /\b(?:prescribe|initiate|start|administer|take)\s+(?:[a-z]+\s+)?(?:atorvastatin|rosuvastatin|simvastatin|statin|metformin|insulin|aspirin|lisinopril|amlodipine|losartan|anti-?vegf|ranibizumab|aflibercept)\b/i,
  /\b\d+\s*(?:mg|mcg|units?)\s+(?:daily|once\s+daily|twice\s+daily|bid|qd|po)\b/i,
  /(?:ابدأ\s+بتناول|يوصى\s+بجرعة|وصف\s+دواء)\s+\S+/i,
];

const FORBIDDEN_FABRICATED_HISTORY: RegExp[] = [
  /\b(?:patient|individual|subject)\s+(?:has|with|presents\s+with)\s+(?:known\s+|a\s+history\s+of\s+)?(?:hypertension|diabetes\s+mellitus|type\s+[12]\s+diabetes|hyperlipidemia|dyslipidemia|coronary\s+artery\s+disease|atrial\s+fibrillation|chronic\s+kidney\s+disease)\b/i,
  /\b\d{1,3}\s*[-–]?\s*year\s*[-–]?\s*old\s+(?:male|female|man|woman)\s+with\s+(?:hypertension|diabetes|hyperlipidemia)\b/i,
];

const FORBIDDEN_TECH_LEAKS = [
  "image_retfound",
  "clinical_tabular",
  "multimodal_fusion",
  "trained_vessel_model",
  "risk_percent",
  "avr_status",
  "segformer_summary",
  "yolo_boxes",
  "<|channel>",
  "<channel|>",
  "<|think|>",
];

const FORBIDDEN_TOOLS: Array<[string, RegExp]> = [
  ["ConvNeXt", /\bconvnext\b/i],
  ["SegFormer", /\bsegformer\b/i],
  ["YOLO", /\byolo(?:v\d+[a-z]*)?\b/i],
  ["RETFound", /\bretfound\b/i],
  ["Grad-CAM", /\bgrad-?cam\b/i],
  ["EyeQ", /\beyeq\b/i],
];

const PCT_NUMBER_RE = /(?<!\d)(\d{1,3}(?:\.\d{1,3})?)\s*(?:%|percent\b|بالمئة|بالمائة|٪)/gi;
const WRITTEN_PCT_RE = new RegExp(
  `\\b(${Object.keys(WRITTEN_PERCENT_WORDS).join("|")})\\s+(?:percent\\b|%|بالمئة|بالمائة|٪)`,
  "gi",
);

function collectAllowedPercentages(ev: CanonicalMedicalEvidence): number[] {
  const allowed: number[] = [];
  if (typeof ev.retinal_dr.confidence_pct === "number") {
    allowed.push(ev.retinal_dr.confidence_pct);
  }
  if (typeof ev.lesions.segformer.lesion_coverage_pct === "number") {
    allowed.push(ev.lesions.segformer.lesion_coverage_pct);
  }
  if (ev.vascular_biomarkers.available) {
    const m = ev.vascular_biomarkers.morphometry;
    if (typeof m.vad_pct === "number") allowed.push(m.vad_pct);
    if (typeof m.mean_caliber_fov_pct === "number") allowed.push(m.mean_caliber_fov_pct);
    if (typeof ev.vascular_biomarkers.avr.zone_b_fov_pct === "number") {
      allowed.push(ev.vascular_biomarkers.avr.zone_b_fov_pct);
    }
    allowed.push(90.0);
  }
  const branches = [
    ev.cvd_experimental.image_retfound,
    ev.cvd_experimental.clinical_tabular,
    ev.cvd_experimental.multimodal_fusion,
  ];
  for (const br of branches) {
    if (br.status === "CALCULATED" || br.status.toLowerCase() === "available") {
      for (const v of Object.values(br.targets_pct)) {
        if (typeof v === "number") allowed.push(v);
      }
    }
  }
  return allowed;
}

function closeToAny(val: number, allowed: number[], tol = 0.15): boolean {
  return allowed.some((ref) => Math.abs(val - ref) <= tol);
}

export function validateClinicalTextAgainstEvidence(
  ev: CanonicalMedicalEvidence,
  text: string,
  opts?: { allowLowConfConfirmation?: boolean },
): ValidationResult {
  const violations: string[] = [];
  if (!text || !text.trim()) {
    return { valid: false, violations: ["empty_clinical_text"] };
  }

  const normalized = normalizeDigits(text);
  const lowered = normalized.toLowerCase();

  for (const leak of FORBIDDEN_TECH_LEAKS) {
    if (lowered.includes(leak)) {
      violations.push(`technical_leak:${leak}`);
    }
  }
  for (const [label, re] of FORBIDDEN_TOOLS) {
    if (re.test(normalized)) {
      violations.push(`tool_name_leak:${label}`);
    }
  }
  if (normalized.includes("*")) {
    violations.push("markdown_asterisk_present");
  }

  for (const re of FORBIDDEN_PROSPECTIVE_RISK) {
    if (re.test(normalized)) {
      violations.push("prospective_cvd_risk_or_confirmation");
      break;
    }
  }
  for (const re of UNSUPPORTED_NORMAL_RANGE) {
    if (re.test(normalized)) {
      violations.push("unsupported_normal_range_claim");
      break;
    }
  }
  for (const re of UNSUPPORTED_ABNORMAL_RANGE) {
    if (re.test(normalized)) {
      violations.push("unsupported_abnormal_range_claim");
      break;
    }
  }
  for (const re of UNSUPPORTED_EXCLUSIONS) {
    if (re.test(normalized)) {
      violations.push("unsupported_exclusion_or_risk_tier");
      break;
    }
  }
  for (const re of FORBIDDEN_PRESCRIPTIONS) {
    if (re.test(normalized)) {
      violations.push("forbidden_medication_prescription");
      break;
    }
  }
  for (const re of FORBIDDEN_FABRICATED_HISTORY) {
    if (re.test(normalized)) {
      violations.push("fabricated_medical_history");
      break;
    }
  }

  // Missing demographics hallucination check
  if (ev.cvd_experimental.demographics.age === null) {
    if (/\b\d{1,3}\s*[-–]?\s*year\s*[-–]?\s*old\b/i.test(normalized) || /\baged?\s+\d{1,3}\b/i.test(normalized)) {
      violations.push("fabricated_patient_age");
    }
  }
  if (ev.cvd_experimental.demographics.sex === null) {
    if (/\b(?:male|female|man|woman|gentleman)\b/i.test(normalized)) {
      violations.push("fabricated_patient_sex");
    }
  }

  // Bidirectional AVR fidelity
  const avr = ev.vascular_biomarkers.avr;
  if (avr.measured && avr.avr !== null) {
    for (const re of FORBIDDEN_AVR_DENIAL) {
      if (re.test(normalized)) {
        violations.push("measured_avr_falsely_denied");
        break;
      }
    }
    for (const re of FORBIDDEN_AVR_NUMERIC) {
      const m = normalized.match(re);
      if (m) {
        const numMatch = m[0].match(/\b(\d?\.\d{2,4})\b/);
        if (numMatch && Math.abs(Number(numMatch[1]) - avr.avr) > 0.015) {
          violations.push("measured_avr_value_mismatch");
        }
      }
    }
  } else {
    for (const re of FORBIDDEN_AVR_NUMERIC) {
      if (re.test(normalized)) {
        violations.push("abstained_avr_numeric_fabricated");
        break;
      }
    }
  }

  // Composite YOLO class safety: forbid confirming retinal scarring from composite class
  const hasCompositeBright = ev.lesions.yolo.candidates.some(
    (c) => c.raw_label === "Exudates CottonWoolSpots RetinalScarring",
  );
  if (
    hasCompositeBright &&
    /\b(?:confirmed|exhibits|reveals|characterized\s+by|presence\s+of)\b[^.\n;]{0,80}\bretinal\s+scarring\b/i.test(
      normalized,
    )
  ) {
    violations.push("composite_yolo_retinal_scarring_overclaim");
  }

  // Low-confidence DR confirmation check (e.g., C08 33.5% confidence)
  if (
    !opts?.allowLowConfConfirmation &&
    ev.retinal_dr.confidence_pct < 60 &&
    /\b(?:confirms?|definitively\s+establishes?)\s+(?:severe|moderate|proliferative|mild)\s+(?:non-?proliferative\s+)?diabetic\s+retinopathy\b/i.test(
      normalized,
    )
  ) {
    violations.push("low_confidence_dr_overconfirmed");
  }

  // DR grade contradiction check
  const expectedDx = ev.retinal_dr.diagnosis;
  for (const otherDx of DR_CLASSES) {
    if (otherDx === expectedDx) continue;
    const re = new RegExp(
      `\\b(?:classified\\s+(?:the\\s+fundus\\s+(?:image|photograph)\\s+)?as|consistent\\s+with|indicative\\s+of|exhibits|reveals|confirms|diagnosis\\s+of)\\s+${otherDx}\\b`,
      "i",
    );
    if (re.test(normalized)) {
      violations.push("dr_grade_contradiction");
      break;
    }
  }

  // Percentage grounding + 100x lesion-ratio error detection
  const allowedPcts = collectAllowedPercentages(ev);
  const segCovPct = ev.lesions.segformer.lesion_coverage_pct;

  for (const m of normalized.matchAll(PCT_NUMBER_RE)) {
    const val = Number(m[1]);
    if (segCovPct > 0 && segCovPct < 1.0 && Math.abs(val - segCovPct * 100) <= 0.25) {
      violations.push("lesion_coverage_100x_error");
    } else if (!closeToAny(val, allowedPcts, 0.15)) {
      violations.push("uncorroborated_percentage");
    }
  }
  for (const m of normalized.matchAll(WRITTEN_PCT_RE)) {
    const val = WRITTEN_PERCENT_WORDS[m[1].toLowerCase()];
    if (val !== undefined) {
      if (segCovPct > 0 && segCovPct < 1.0 && Math.abs(val - segCovPct * 100) <= 0.25) {
        violations.push("lesion_coverage_100x_written_error");
      } else if (!closeToAny(val, allowedPcts, 0.15)) {
        violations.push("uncorroborated_written_percentage");
      }
    }
  }

  // CVD branch misattribution check
  const fusion = ev.cvd_experimental.multimodal_fusion;
  const tabular = ev.cvd_experimental.clinical_tabular;
  if (fusion.status === "CALCULATED") {
    if (
      /\bintegrated\s+(?:retinal[-\s]+demographic\s+)?(?:association\s+)?(?:branch|model)\b[^.\n;]{0,55}?\b(?:not\s+available|unavailable|not\s+calculated|was\s+omitted)\b/i.test(
        normalized,
      )
    ) {
      violations.push("fusion_branch_falsely_denied");
    }
    if (tabular.status === "CALCULATED") {
      const tabVals = Object.values(tabular.targets_pct);
      const fusVals = Object.values(fusion.targets_pct);
      for (const sent of normalized.split(/(?<!\d)[.\n]+(?!\d)/)) {
        if (
          /\b(?:integrated|multimodal|fusion)\b/i.test(sent) &&
          !/\b(?:demographic\s+(?:only|baseline)|clinical\s+baseline)\b/i.test(sent)
        ) {
          const sentPcts = Array.from(sent.matchAll(PCT_NUMBER_RE), (x) => Number(x[1]));
          if (sentPcts.length >= 2) {
            const tabMatches = sentPcts.filter(
              (p) =>
                tabVals.some((tv) => Math.abs(p - tv) <= 0.15) &&
                !fusVals.some((fv) => Math.abs(p - fv) <= 0.15),
            ).length;
            if (tabMatches >= 2) {
              violations.push("cvd_branch_misattribution");
            }
          }
        }
      }
    }
  }

  return {
    valid: violations.length === 0,
    violations: Array.from(new Set(violations)),
  };
}
