/**
 * Structural Claim-Level Grounding for the Medical Specialists Council (DEF-007).
 *
 * Every specialist role (Retina Specialist, Cardiologist, Preventative Medicine,
 * Clinical Pharmacotherapy, Chief Medical Officer) and interactive Ask-the-Council
 * call selects ONLY typed, evidence-conditioned claim IDs via constrained JSON
 * (`native_json_fsm`). Every claim ID is formally verified against
 * `CanonicalMedicalEvidence` preconditions before deterministic English rendering
 * and secondary prose validation (`validateClinicalTextAgainstEvidence`), making
 * 100x percentage errors, AVR denials, normal-range fabrications, and propagation
 * of rejected claims structurally impossible.
 */

import type { CanonicalMedicalEvidence } from "./canonical-evidence";

export interface CouncilClaimSpec {
  id: string;
  evidence_ref: string;
  predicate: (ev: CanonicalMedicalEvidence) => boolean;
  render: (ev: CanonicalMedicalEvidence) => string;
  shortObs: (ev: CanonicalMedicalEvidence) => string;
}

function hasCompositeYolo(ev: CanonicalMedicalEvidence): boolean {
  return ev.lesions.yolo.candidates.some((c) => c.is_composite_category);
}

function fmtBranch(targets: Record<string, number>): string {
  const parts: string[] = [];
  for (const k of ["CVD", "CAD", "Stroke"] as const) {
    if (typeof targets[k] === "number") {
      parts.push(`${k} ${targets[k].toFixed(1)}%`);
    }
  }
  return parts.length > 0 ? parts.join(", ") : "unavailable";
}

export function describeAvrFact(ev: CanonicalMedicalEvidence): string {
  const avr = ev.vascular_biomarkers.avr;
  if (avr.measured && avr.avr !== null) {
    const crae = avr.crae_px !== null ? `${avr.crae_px.toFixed(2)} px` : "N/A";
    const crve = avr.crve_px !== null ? `${avr.crve_px.toFixed(2)} px` : "N/A";
    const fov = avr.zone_b_fov_pct !== null ? `${avr.zone_b_fov_pct.toFixed(1)}%` : "N/A";
    return `Knudtson Zone B AVR was measured at ${avr.avr.toFixed(3)} (CRAE ${crae}, CRVE ${crve}, ${avr.artery_candidates} qualifying arteries, ${avr.vein_candidates} qualifying veins, Zone B FOV coverage ${fov}; no validated clinical reference range supplied)`;
  }
  const reason = avr.reason ? ` — ${avr.reason}` : "";
  return `Knudtson Zone B AVR intentionally abstained (${avr.status}${reason})`;
}

// ── Role 1: Retina Specialist (ophthalmologist) ──
export const RETINA_CLAIMS: Record<string, CouncilClaimSpec> = {
  RET_DR_NORMAL: {
    id: "RET_DR_NORMAL",
    evidence_ref: "retinal_dr.diagnosis",
    predicate: (ev) => ev.retinal_dr.diagnosis === "Normal",
    render: (ev) =>
      `Automated diabetic retinopathy screening classified this fundus photograph as Normal with ${ev.retinal_dr.confidence_pct.toFixed(1)}% model confidence, which remains an algorithmic screening output requiring dilated ophthalmic confirmation.`,
    shortObs: (ev) => `Automated DR grade: Normal (${ev.retinal_dr.confidence_pct.toFixed(1)}% confidence; screening only).`,
  },
  RET_DR_MILD: {
    id: "RET_DR_MILD",
    evidence_ref: "retinal_dr.diagnosis",
    predicate: (ev) => ev.retinal_dr.diagnosis === "Mild",
    render: (ev) =>
      `Automated diabetic retinopathy screening classified this fundus photograph as Mild diabetic retinopathy with ${ev.retinal_dr.confidence_pct.toFixed(1)}% model confidence, warranting in-person ophthalmic confirmation.`,
    shortObs: (ev) => `Automated DR grade: Mild (${ev.retinal_dr.confidence_pct.toFixed(1)}% confidence).`,
  },
  RET_DR_MODERATE: {
    id: "RET_DR_MODERATE",
    evidence_ref: "retinal_dr.diagnosis",
    predicate: (ev) => ev.retinal_dr.diagnosis === "Moderate",
    render: (ev) =>
      `Automated diabetic retinopathy screening classified this fundus photograph as Moderate diabetic retinopathy with ${ev.retinal_dr.confidence_pct.toFixed(1)}% model confidence, indicating referable-level screening findings that require specialist confirmation.`,
    shortObs: (ev) => `Automated DR grade: Moderate (${ev.retinal_dr.confidence_pct.toFixed(1)}% confidence; referable screening signal).`,
  },
  RET_DR_SEVERE: {
    id: "RET_DR_SEVERE",
    evidence_ref: "retinal_dr.diagnosis",
    predicate: (ev) => ev.retinal_dr.diagnosis === "Severe",
    render: (ev) =>
      `Automated diabetic retinopathy screening classified this fundus photograph as Severe diabetic retinopathy with ${ev.retinal_dr.confidence_pct.toFixed(1)}% model confidence, warranting prompt retinal specialist evaluation rather than standalone algorithmic diagnosis.`,
    shortObs: (ev) => `Automated DR grade: Severe (${ev.retinal_dr.confidence_pct.toFixed(1)}% confidence; prompt specialist confirmation needed).`,
  },
  RET_DR_PROLIF: {
    id: "RET_DR_PROLIF",
    evidence_ref: "retinal_dr.diagnosis",
    predicate: (ev) => ev.retinal_dr.diagnosis === "Proliferative",
    render: (ev) =>
      `Automated diabetic retinopathy screening classified this fundus photograph as Proliferative diabetic retinopathy with ${ev.retinal_dr.confidence_pct.toFixed(1)}% model confidence, warranting urgent retinal specialist confirmation.`,
    shortObs: (ev) => `Automated DR grade: Proliferative (${ev.retinal_dr.confidence_pct.toFixed(1)}% confidence; urgent specialist evaluation needed).`,
  },
  RET_DR_LOW_CONF: {
    id: "RET_DR_LOW_CONF",
    evidence_ref: "retinal_dr.confidence_pct",
    predicate: (ev) => ev.retinal_dr.confidence_pct < 60.0,
    render: (ev) =>
      `Automated classification confidence is low (${ev.retinal_dr.confidence_pct.toFixed(1)}%), indicating substantial model uncertainty that precludes diagnostic confirmation without direct clinical examination.`,
    shortObs: (ev) => `Low automated DR confidence (${ev.retinal_dr.confidence_pct.toFixed(1)}%) requires direct specialist review.`,
  },
  RET_QUAL_GOOD: {
    id: "RET_QUAL_GOOD",
    evidence_ref: "quality.quality_label",
    predicate: (ev) => ev.quality.quality_label === "Good" && !ev.quality.eyeq_shadow_rejected,
    render: () => `Optical quality monitoring rated the fundus photograph as Good for automated screening.`,
    shortObs: () => `Optical image quality rated Good.`,
  },
  RET_QUAL_WARN: {
    id: "RET_QUAL_WARN",
    evidence_ref: "quality.quality_label",
    predicate: (ev) => ev.quality.quality_label !== "Good" || ev.quality.eyeq_shadow_rejected,
    render: (ev) =>
      `Optical quality assessment (${ev.quality.quality_label}${ev.quality.eyeq_shadow_rejected ? ", illumination/contrast caution" : ""}) flagged image limitations requiring cautious interpretation and potential repeat photography.`,
    shortObs: (ev) => `Optical quality limitation (${ev.quality.quality_label}) requires cautious interpretation.`,
  },
  RET_SEG_POS: {
    id: "RET_SEG_POS",
    evidence_ref: "lesions.segformer.lesion_coverage_pct",
    predicate: (ev) => ev.lesions.segformer.lesion_coverage_pct > 0,
    render: (ev) => {
      const cls = ev.lesions.segformer.lesion_classes_present.join(", ") || "unspecified class";
      return `Pixel-level lesion area mapping covered ${ev.lesions.segformer.lesion_coverage_pct.toFixed(2)}% of image pixels (${cls}).`;
    },
    shortObs: (ev) =>
      `Pixel-level lesion coverage: ${ev.lesions.segformer.lesion_coverage_pct.toFixed(2)}% of image pixels (${ev.lesions.segformer.lesion_classes_present.join(", ") || "unspecified"}).`,
  },
  RET_SEG_ZERO: {
    id: "RET_SEG_ZERO",
    evidence_ref: "lesions.segformer.lesion_coverage_pct",
    predicate: (ev) => ev.lesions.segformer.lesion_coverage_pct === 0,
    render: () =>
      `Pixel-level lesion area mapping estimated 0.00% of image pixels above segmentation thresholds, which does not exclude subclinical retinal pathology.`,
    shortObs: () => `Pixel-level lesion coverage: 0.00% of image pixels above threshold (does not exclude subclinical disease).`,
  },
  RET_YOLO_POS: {
    id: "RET_YOLO_POS",
    evidence_ref: "lesions.yolo.total_detections",
    predicate: (ev) => ev.lesions.yolo.total_detections > 0,
    render: (ev) => {
      const summary = ev.lesions.yolo.candidates
        .map((c) => `${c.count} ${c.clinical_description_en}`)
        .join("; ");
      return `Focal candidate detection flagged ${ev.lesions.yolo.total_detections} unconfirmed region(s): ${summary}.`;
    },
    shortObs: (ev) => `Focal candidate detection flagged ${ev.lesions.yolo.total_detections} unconfirmed screening region(s).`,
  },
  RET_YOLO_COMP: {
    id: "RET_YOLO_COMP",
    evidence_ref: "lesions.yolo.candidates",
    predicate: hasCompositeYolo,
    render: () =>
      `Composite focal detection labels aggregate multiple candidate bright or red lesion types and cannot independently confirm retinal scarring without specialist examination.`,
    shortObs: () => `Composite focal labels do not independently confirm retinal scarring.`,
  },
  RET_YOLO_ZERO: {
    id: "RET_YOLO_ZERO",
    evidence_ref: "lesions.yolo.total_detections",
    predicate: (ev) => ev.lesions.yolo.total_detections === 0,
    render: () =>
      `No discrete focal candidate lesions exceeded automated screening thresholds; empty detections do not exclude early or non-DR retinal disease.`,
    shortObs: () => `0 focal candidate regions above threshold (does not exclude subclinical pathology).`,
  },
  RET_MORPH_UNREF: {
    id: "RET_MORPH_UNREF",
    evidence_ref: "vascular_biomarkers.morphometry",
    predicate: (ev) => ev.vascular_biomarkers.available,
    render: (ev) => {
      const m = ev.vascular_biomarkers.morphometry;
      const vad = m.vad_pct !== null ? `${m.vad_pct.toFixed(2)}%` : "N/A";
      const fd = m.fractal_dimension_skeleton !== null ? m.fractal_dimension_skeleton.toFixed(3) : "N/A";
      const tort = m.tortuosity_wmean !== null ? m.tortuosity_wmean.toFixed(4) : "N/A";
      const cal = m.mean_caliber_fov_pct !== null ? `${m.mean_caliber_fov_pct.toFixed(2)}%` : "N/A";
      return `Non-diagnostic retinal vessel morphometry recorded vessel area density ${vad}, skeleton fractal dimension ${fd}, weighted tortuosity ${tort}, and mean caliber ${cal} of field diameter without validated clinical reference intervals.`;
    },
    shortObs: (ev) => {
      const m = ev.vascular_biomarkers.morphometry;
      return `Unreferenced vessel morphometry: VAD ${m.vad_pct !== null ? `${m.vad_pct.toFixed(2)}%` : "N/A"}, D0 ${m.fractal_dimension_skeleton !== null ? m.fractal_dimension_skeleton.toFixed(3) : "N/A"}, tortuosity ${m.tortuosity_wmean !== null ? m.tortuosity_wmean.toFixed(4) : "N/A"}.`;
    },
  },
  RET_AVR_MEASURED: {
    id: "RET_AVR_MEASURED",
    evidence_ref: "vascular_biomarkers.avr",
    predicate: (ev) => ev.vascular_biomarkers.avr.measured && ev.vascular_biomarkers.avr.avr !== null,
    render: (ev) => `${describeAvrFact(ev)}.`,
    shortObs: (ev) => `Knudtson Zone B AVR measured at ${ev.vascular_biomarkers.avr.avr!.toFixed(3)} (no validated reference range).`,
  },
  RET_AVR_ABST_FOV: {
    id: "RET_AVR_ABST_FOV",
    evidence_ref: "vascular_biomarkers.avr",
    predicate: (ev) => !ev.vascular_biomarkers.avr.measured && ev.vascular_biomarkers.avr.status === "insufficient_zone_b_coverage",
    render: (ev) => `${describeAvrFact(ev)}.`,
    shortObs: (ev) => `Zone B AVR abstained (insufficient Zone B FOV coverage: ${ev.vascular_biomarkers.avr.zone_b_fov_pct?.toFixed(1) ?? "N/A"}% < 90.0%).`,
  },
  RET_AVR_ABST_VES: {
    id: "RET_AVR_ABST_VES",
    evidence_ref: "vascular_biomarkers.avr",
    predicate: (ev) => !ev.vascular_biomarkers.avr.measured && ev.vascular_biomarkers.avr.status === "insufficient_vessels",
    render: (ev) => `${describeAvrFact(ev)}.`,
    shortObs: () => `Zone B AVR abstained (insufficient qualifying arterioles or venules).`,
  },
  RET_AVR_ABST_OTH: {
    id: "RET_AVR_ABST_OTH",
    evidence_ref: "vascular_biomarkers.avr",
    predicate: (ev) =>
      !ev.vascular_biomarkers.avr.measured &&
      ev.vascular_biomarkers.avr.status !== "insufficient_zone_b_coverage" &&
      ev.vascular_biomarkers.avr.status !== "insufficient_vessels",
    render: (ev) => `${describeAvrFact(ev)}.`,
    shortObs: (ev) => `Zone B AVR abstained (${ev.vascular_biomarkers.avr.status}).`,
  },
};

// ── Role 2: Cardiologist (cardiologist) ──
export const CARDIOLOGY_CLAIMS: Record<string, CouncilClaimSpec> = {
  CARD_RETFOUND_BRANCH: {
    id: "CARD_RETFOUND_BRANCH",
    evidence_ref: "cvd_experimental.image_retfound",
    predicate: (ev) =>
      ev.cvd_experimental.image_retfound.status === "CALCULATED" ||
      ev.cvd_experimental.image_retfound.status.toLowerCase() === "available",
    render: (ev) =>
      `The retinal imaging research branch recorded exploratory retrospective association scores of ${fmtBranch(ev.cvd_experimental.image_retfound.targets_pct)}.`,
    shortObs: (ev) => `Retinal imaging branch (exploratory): ${fmtBranch(ev.cvd_experimental.image_retfound.targets_pct)}.`,
  },
  CARD_DEMO_BRANCH: {
    id: "CARD_DEMO_BRANCH",
    evidence_ref: "cvd_experimental.clinical_tabular",
    predicate: (ev) => ev.cvd_experimental.clinical_tabular.status === "CALCULATED" && ev.cvd_experimental.demographics.provided,
    render: (ev) => {
      const d = ev.cvd_experimental.demographics;
      return `The separate demographic-only baseline branch (age ${d.age}, ${d.sex}) recorded ${fmtBranch(ev.cvd_experimental.clinical_tabular.targets_pct)} and must be kept distinct from the integrated retinal-demographic branch.`;
    },
    shortObs: (ev) => `Demographic baseline branch: ${fmtBranch(ev.cvd_experimental.clinical_tabular.targets_pct)}.`,
  },
  CARD_DEMO_ABSENT: {
    id: "CARD_DEMO_ABSENT",
    evidence_ref: "cvd_experimental.demographics",
    predicate: (ev) => !ev.cvd_experimental.demographics.provided,
    render: () =>
      `Patient age and biological sex were not provided, so the demographic clinical baseline branch was not calculated.`,
    shortObs: () => `Demographic baseline branch not calculated (age/sex absent).`,
  },
  CARD_FUSION_FULL: {
    id: "CARD_FUSION_FULL",
    evidence_ref: "cvd_experimental.multimodal_fusion",
    predicate: (ev) => ev.cvd_experimental.multimodal_fusion.status === "CALCULATED" && ev.cvd_experimental.multimodal_fusion.mode === "full",
    render: (ev) =>
      `The calibrated multimodal retinal-demographic branch produced exploratory association scores of ${fmtBranch(ev.cvd_experimental.multimodal_fusion.targets_pct)}.`,
    shortObs: (ev) => `Calibrated multimodal branch (full): ${fmtBranch(ev.cvd_experimental.multimodal_fusion.targets_pct)}.`,
  },
  CARD_FUSION_IMG_ONLY: {
    id: "CARD_FUSION_IMG_ONLY",
    evidence_ref: "cvd_experimental.multimodal_fusion",
    predicate: (ev) => ev.cvd_experimental.multimodal_fusion.status === "CALCULATED" && ev.cvd_experimental.multimodal_fusion.mode === "no_demographics",
    render: (ev) =>
      `The calibrated multimodal branch operated in retinal-only fallback mode without demographics, recording ${fmtBranch(ev.cvd_experimental.multimodal_fusion.targets_pct)}.`,
    shortObs: (ev) => `Calibrated multimodal branch (retinal-only fallback): ${fmtBranch(ev.cvd_experimental.multimodal_fusion.targets_pct)}.`,
  },
  CARD_NO_PROSPECTIVE_RISK: {
    id: "CARD_NO_PROSPECTIVE_RISK",
    evidence_ref: "cvd_experimental.risk_percent",
    predicate: (ev) => ev.invariants.risk_percent === null,
    render: () =>
      `All cardiovascular outputs represent uncalibrated retrospective developmental cohort associations rather than validated 5- or 10-year prospective clinical risk estimates (such as Framingham or ASCVD) and cannot establish or exclude cardiovascular disease.`,
    shortObs: () => `Retrospective research associations only; validated prospective CVD risk is unavailable.`,
  },
  CARD_AVR_MEASURED: {
    id: "CARD_AVR_MEASURED",
    evidence_ref: "vascular_biomarkers.avr",
    predicate: (ev) => ev.vascular_biomarkers.avr.measured && ev.vascular_biomarkers.avr.avr !== null,
    render: (ev) =>
      `Measured Knudtson Zone B AVR (${ev.vascular_biomarkers.avr.avr!.toFixed(3)}) is an unreferenced microvascular research measurement and cannot be classified into clinical cardiovascular risk tiers without validated reference ranges.`,
    shortObs: (ev) => `Measured Zone B AVR (${ev.vascular_biomarkers.avr.avr!.toFixed(3)}) lacks clinical CVD risk cutoffs.`,
  },
  CARD_AVR_ABSTAINED: {
    id: "CARD_AVR_ABSTAINED",
    evidence_ref: "vascular_biomarkers.avr",
    predicate: (ev) => !ev.vascular_biomarkers.avr.measured,
    render: (ev) =>
      `Zone B AVR abstained (${ev.vascular_biomarkers.avr.status}), so microvascular arteriolar-to-venular ratio is unavailable for cardiovascular correlation.`,
    shortObs: (ev) => `Zone B AVR abstained (${ev.vascular_biomarkers.avr.status}).`,
  },
};

// ── Role 3: Preventative Medicine (internist) ──
export const INTERNIST_CLAIMS: Record<string, CouncilClaimSpec> = {
  INT_DEMO_PRESENT: {
    id: "INT_DEMO_PRESENT",
    evidence_ref: "cvd_experimental.demographics",
    predicate: (ev) => ev.cvd_experimental.demographics.provided,
    render: (ev) =>
      `Supplied demographic context is limited to age ${ev.cvd_experimental.demographics.age} and biological sex (${ev.cvd_experimental.demographics.sex}), which is insufficient for comprehensive systemic risk stratification on its own.`,
    shortObs: (ev) => `Demographics supplied: age ${ev.cvd_experimental.demographics.age}, ${ev.cvd_experimental.demographics.sex}.`,
  },
  INT_DEMO_MISSING: {
    id: "INT_DEMO_MISSING",
    evidence_ref: "cvd_experimental.demographics",
    predicate: (ev) => !ev.cvd_experimental.demographics.provided,
    render: () =>
      `Patient age and biological sex were not provided, preventing demographic baseline calculation and full clinical contextualization.`,
    shortObs: () => `Age and biological sex were not provided.`,
  },
  INT_MISSING_LABS: {
    id: "INT_MISSING_LABS",
    evidence_ref: "cvd_experimental.risk_percent",
    predicate: () => true,
    render: () =>
      `Essential systemic parameters — including blood pressure measurements, HbA1c, fasting lipid panel, renal function, smoking history, and medical diagnoses — were not provided and must be obtained in primary care.`,
    shortObs: () => `Missing systemic clinical parameters (BP, HbA1c, lipids, renal panel, medical history).`,
  },
  INT_DIFFERENTIAL_CONTEXT: {
    id: "INT_DIFFERENTIAL_CONTEXT",
    evidence_ref: "retinal_dr.diagnosis",
    predicate: () => true,
    render: (ev) =>
      `Automated retinal screening (${ev.retinal_dr.diagnosis}, ${ev.retinal_dr.confidence_pct.toFixed(1)}% confidence; ${ev.lesions.segformer.lesion_coverage_pct.toFixed(2)}% lesion pixel coverage) and vascular morphometry must be correlated with direct systemic evaluation to assess glycemic and vascular confounders.`,
    shortObs: (ev) => `Retinal screening (${ev.retinal_dr.diagnosis}, ${ev.lesions.segformer.lesion_coverage_pct.toFixed(2)}% pixel coverage) requires systemic clinical correlation.`,
  },
  INT_AVR_STATUS: {
    id: "INT_AVR_STATUS",
    evidence_ref: "vascular_biomarkers.avr",
    predicate: () => true,
    render: (ev) =>
      ev.vascular_biomarkers.avr.measured && ev.vascular_biomarkers.avr.avr !== null
        ? `Knudtson Zone B AVR was measured at ${ev.vascular_biomarkers.avr.avr.toFixed(3)}, but no validated systemic clinical reference interval is supplied to label it normal or abnormal.`
        : `Knudtson Zone B AVR abstained (${ev.vascular_biomarkers.avr.status}), limiting microvascular caliber assessment from this photograph.`,
    shortObs: (ev) =>
      ev.vascular_biomarkers.avr.measured && ev.vascular_biomarkers.avr.avr !== null
        ? `Zone B AVR ${ev.vascular_biomarkers.avr.avr.toFixed(3)} recorded without validated clinical reference intervals.`
        : `Zone B AVR abstained (${ev.vascular_biomarkers.avr.status}).`,
  },
};

// ── Role 4: Clinical Pharmacotherapy (pharmacist) ──
export const PHARMACIST_CLAIMS: Record<string, CouncilClaimSpec> = {
  PHARM_NO_RX_BOUNDARY: {
    id: "PHARM_NO_RX_BOUNDARY",
    evidence_ref: "cvd_experimental.risk_percent",
    predicate: () => true,
    render: () =>
      `No patient-specific medications, drug initiations, or dosage adjustments can be recommended from an automated retinal screening photograph alone; therapeutic decisions require licensed clinician evaluation.`,
    shortObs: () => `No patient-specific medication or dosage recommendations permitted from screening output.`,
  },
  PHARM_MISSING_MED_HISTORY: {
    id: "PHARM_MISSING_MED_HISTORY",
    evidence_ref: "cvd_experimental.demographics",
    predicate: () => true,
    render: () =>
      `Current medication lists, allergies, renal and hepatic function, and cardiometabolic lab panels were not supplied, preventing any medication safety or interaction review.`,
    shortObs: () => `Current medications, allergies, and organ function labs were not supplied.`,
  },
  PHARM_CONCEPTUAL_REVIEW: {
    id: "PHARM_CONCEPTUAL_REVIEW",
    evidence_ref: "retinal_dr.diagnosis",
    predicate: () => true,
    render: (ev) =>
      `Once direct ophthalmic confirmation of the ${ev.retinal_dr.diagnosis} screening output and primary-care laboratory testing are completed, the treating clinician can review overall glycemic, blood pressure, and lipid management per clinical guidelines.`,
    shortObs: () => `Treating clinician should reconcile cardiometabolic therapy only after in-person labs and dilated exam.`,
  },
  PHARM_OPHTHALMIC_CONFIRM: {
    id: "PHARM_OPHTHALMIC_CONFIRM",
    evidence_ref: "lesions.yolo.total_detections",
    predicate: () => true,
    render: (ev) =>
      ev.lesions.yolo.total_detections > 0 || ev.lesions.segformer.lesion_coverage_pct > 0
        ? `Any ocular therapeutic evaluation related to flagged retinal screening regions (${ev.lesions.segformer.lesion_coverage_pct.toFixed(2)}% pixel coverage; ${ev.lesions.yolo.total_detections} unconfirmed candidate detection(s)) requires direct ophthalmologist assessment.`
        : `Absence of flagged screening lesions does not modify existing clinician-prescribed ophthalmic or systemic therapies without an in-person examination.`,
    shortObs: () => `Ocular or systemic therapy changes require direct physician examination.`,
  },
};

export const ROLE_CLAIM_BANKS: Record<string, Record<string, CouncilClaimSpec>> = {
  ophthalmologist: RETINA_CLAIMS,
  cardiologist: CARDIOLOGY_CLAIMS,
  internist: INTERNIST_CLAIMS,
  pharmacist: PHARMACIST_CLAIMS,
};

export const COUNCIL_LIMITATIONS: Record<string, { predicate: (ev: CanonicalMedicalEvidence) => boolean; text: (ev: CanonicalMedicalEvidence) => string }> = {
  LIM_NO_DIAGNOSIS: {
    predicate: () => true,
    text: () => "Automated screening outputs cannot establish or exclude a clinical ophthalmic or cardiovascular diagnosis without in-person physician evaluation.",
  },
  LIM_NO_VASC_REF: {
    predicate: (ev) => ev.vascular_biomarkers.available,
    text: () => "No population-validated clinical reference ranges exist in this workstation for retinal vessel morphometry or Knudtson Zone B AVR.",
  },
  LIM_RETROSPECTIVE_CVD: {
    predicate: () => true,
    text: () => "Cardiovascular association scores are retrospective developmental cohort signals, not validated 5- or 10-year prospective clinical risk estimates.",
  },
  LIM_MISSING_LABS: {
    predicate: () => true,
    text: () => "Blood pressure, HbA1c, lipid panel, renal function, current medications, and medical history were not provided.",
  },
  LIM_LOW_DR_CONF: {
    predicate: (ev) => ev.retinal_dr.confidence_pct < 60.0,
    text: (ev) => `Automated DR confidence is low (${ev.retinal_dr.confidence_pct.toFixed(1)}%), requiring direct specialist review of the fundus photograph.`,
  },
  LIM_AVR_ABSTAINED: {
    predicate: (ev) => !ev.vascular_biomarkers.avr.measured,
    text: (ev) => `Zone B AVR abstained (${ev.vascular_biomarkers.avr.status}), so arteriolar-to-venular ratio is unavailable for this image.`,
  },
  LIM_COMPOSITE_YOLO: {
    predicate: hasCompositeYolo,
    text: () => "Composite focal candidate categories aggregate multiple lesion types and cannot confirm retinal scarring without clinical examination.",
  },
  LIM_SIMULATED_AI: {
    predicate: () => true,
    text: () => "All Medical Specialists Council roles are simulated on-device AI perspectives and do not replace licensed physicians.",
  },
};

export const CMO_CONSENSUS_SPECS: Record<string, { predicate: (ev: CanonicalMedicalEvidence) => boolean; text: (ev: CanonicalMedicalEvidence) => string }> = {
  CON_DR_SCREEN: {
    predicate: () => true,
    text: (ev) =>
      `Automated retinal screening classified the fundus image as ${ev.retinal_dr.diagnosis} (${ev.retinal_dr.confidence_pct.toFixed(1)}% confidence, optical quality: ${ev.quality.quality_label}) with ${ev.lesions.segformer.lesion_coverage_pct.toFixed(2)}% segmented lesion pixel coverage and ${ev.lesions.yolo.total_detections} unconfirmed focal candidate detection(s).`,
  },
  CON_AVR_STATUS: {
    predicate: () => true,
    text: (ev) => `${describeAvrFact(ev)}.`,
  },
  CON_CVD_RETROSPECTIVE: {
    predicate: () => true,
    text: (ev) => {
      const f = ev.cvd_experimental.multimodal_fusion;
      const modeDesc = f.mode === "full" ? "integrated retinal-demographic" : "retinal-only fallback";
      return `Exploratory cardiovascular indicators (retinal branch: ${fmtBranch(ev.cvd_experimental.image_retfound.targets_pct)}; calibrated ${modeDesc} branch: ${fmtBranch(f.targets_pct)}) represent retrospective research associations only, not prospective clinical risk.`;
    },
  },
  CON_DILATED_CONFIRM: {
    predicate: () => true,
    text: () => "All automated retinal and cardiovascular research signals require in-person physician evaluation before clinical decisions.",
  },
  CON_LOW_CONF_CAUTION: {
    predicate: (ev) => ev.retinal_dr.confidence_pct < 60.0,
    text: (ev) => `Low automated DR confidence (${ev.retinal_dr.confidence_pct.toFixed(1)}%) requires heightened caution and direct retinal specialist confirmation.`,
  },
};

export const CMO_DISAGREEMENT_SPECS: Record<string, { predicate: (ev: CanonicalMedicalEvidence) => boolean; text: (ev: CanonicalMedicalEvidence) => string }> = {
  DIS_RETRO_CVD_WEIGHT: {
    predicate: () => true,
    text: () => "Clinical weight assignable to exploratory retrospective retinal-cardiovascular signals in the absence of blood pressure, HbA1c, and lipid measurements.",
  },
  DIS_UNREF_MORPH: {
    predicate: (ev) => ev.vascular_biomarkers.available,
    text: () => "Interpretive boundaries of quantitative retinal vessel morphometry and Zone B AVR without population-validated clinical reference intervals.",
  },
  DIS_YOLO_DR_DISCORD: {
    predicate: (ev) => ev.retinal_dr.diagnosis === "Normal" && ev.lesions.yolo.total_detections > 0,
    text: (ev) => `Discordance between Normal DR grade (${ev.retinal_dr.confidence_pct.toFixed(1)}%) and ${ev.lesions.yolo.total_detections} unconfirmed focal candidate detection(s) warrants direct fundus inspection.`,
  },
  DIS_LOW_CONF_UNCERTAINTY: {
    predicate: (ev) => ev.retinal_dr.confidence_pct < 60.0,
    text: (ev) => `Model uncertainty reflected by low automated DR confidence (${ev.retinal_dr.confidence_pct.toFixed(1)}%) limits reliance on the predicted grade.`,
  },
  DIS_COMPOSITE_LABEL: {
    predicate: hasCompositeYolo,
    text: () => "Composite bright/red focal candidate labels cannot differentiate exudates, cotton-wool spots, and retinal scarring without direct slit-lamp/OCT review.",
  },
  DIS_AVR_ABSTENTION: {
    predicate: (ev) => !ev.vascular_biomarkers.avr.measured,
    text: (ev) => `Absence of numeric Zone B AVR due to protocol abstention (${ev.vascular_biomarkers.avr.status}) limits vascular caliber evaluation.`,
  },
};

export const CMO_GAP_SPECS: Record<string, { predicate: (ev: CanonicalMedicalEvidence) => boolean; text: (ev: CanonicalMedicalEvidence) => string }> = {
  GAP_SYSTEMIC_LABS: {
    predicate: () => true,
    text: () => "Missing blood pressure readings, HbA1c, fasting lipid panel, renal function, smoking status, and longitudinal clinical history.",
  },
  GAP_DIRECT_EXAM: {
    predicate: () => true,
    text: () => "Missing in-person dilated stereoscopic slit-lamp examination and optical coherence tomography (OCT).",
  },
  GAP_DEMOGRAPHICS: {
    predicate: (ev) => !ev.cvd_experimental.demographics.provided,
    text: () => "Missing patient age and biological sex required for the separate demographic clinical baseline and full multimodal branch.",
  },
  GAP_MED_HISTORY: {
    predicate: () => true,
    text: () => "Missing current medication list, allergies, and prior ophthalmic or cardiovascular diagnoses.",
  },
  GAP_AVR_REPEAT_IMAGING: {
    predicate: (ev) => !ev.vascular_biomarkers.avr.measured,
    text: () => "Missing centered fundus capture meeting the 90.0% Zone B FOV and vessel-count protocol requirements for numeric AVR.",
  },
};

export const CMO_ACTION_SPECS: Record<string, { predicate: (ev: CanonicalMedicalEvidence) => boolean; text: (ev: CanonicalMedicalEvidence) => string }> = {
  ACT_DILATED_EXAM: {
    predicate: () => true,
    text: () => "Arrange an in-person dilated ophthalmic examination with an eye care specialist to confirm automated screening observations.",
  },
  ACT_PROMPT_RETINA_REFERRAL: {
    predicate: (ev) =>
      ev.retinal_dr.diagnosis === "Moderate" ||
      ev.retinal_dr.diagnosis === "Severe" ||
      ev.retinal_dr.diagnosis === "Proliferative" ||
      ev.lesions.yolo.total_detections > 0 ||
      ev.lesions.segformer.lesion_coverage_pct > 0,
    text: () => "Prioritize timely retina specialist review to evaluate flagged retinal screening findings and determine definitive clinical management.",
  },
  ACT_PCP_WORKUP: {
    predicate: () => true,
    text: () => "Coordinate primary-care evaluation of blood pressure, HbA1c, lipid profile, and formal clinical cardiovascular risk assessment.",
  },
  ACT_REPEAT_IMAGING: {
    predicate: (ev) => !ev.vascular_biomarkers.avr.measured || ev.quality.quality_label !== "Good" || ev.quality.eyeq_shadow_rejected,
    text: () => "Consider repeat centered fundus photography with adequate illumination and full Zone B field coverage if vascular AVR measurement is clinically relevant.",
  },
  ACT_CORRELATE_MEDS: {
    predicate: () => true,
    text: () => "Correlate automated screening findings with complete clinical history and current medications during in-person physician review.",
  },
};

export interface VerifiedRoleSelection {
  valid: boolean;
  violations: string[];
  claim_ids: string[];
  limitation_id: string | null;
}

export function requiredRoleClaims(roleId: string, ev: CanonicalMedicalEvidence): string[] {
  if (roleId === "ophthalmologist") {
    const dxMap: Record<string, string> = {
      Normal: "RET_DR_NORMAL",
      Mild: "RET_DR_MILD",
      Moderate: "RET_DR_MODERATE",
      Severe: "RET_DR_SEVERE",
      Proliferative: "RET_DR_PROLIF",
    };
    const avrClaim =
      ev.vascular_biomarkers.avr.measured && ev.vascular_biomarkers.avr.avr !== null
        ? "RET_AVR_MEASURED"
        : ev.vascular_biomarkers.avr.status === "insufficient_zone_b_coverage"
          ? "RET_AVR_ABST_FOV"
          : ev.vascular_biomarkers.avr.status === "insufficient_vessels"
            ? "RET_AVR_ABST_VES"
            : "RET_AVR_ABST_OTH";
    const req = [avrClaim];
    if (dxMap[ev.retinal_dr.diagnosis]) req.unshift(dxMap[ev.retinal_dr.diagnosis]);
    return req;
  }
  if (roleId === "cardiologist") {
    const req = ["CARD_NO_PROSPECTIVE_RISK"];
    if (
      ev.cvd_experimental.image_retfound.status === "CALCULATED" ||
      ev.cvd_experimental.image_retfound.status.toLowerCase() === "available"
    ) {
      req.unshift("CARD_RETFOUND_BRANCH");
    }
    return req;
  }
  if (roleId === "internist") {
    return ["INT_MISSING_LABS"];
  }
  if (roleId === "pharmacist") {
    return ["PHARM_NO_RX_BOUNDARY"];
  }
  return [];
}

export function verifyRoleClaimSelection(
  roleId: string,
  ev: CanonicalMedicalEvidence,
  parsed: Record<string, unknown> | null,
): VerifiedRoleSelection {
  const bank = ROLE_CLAIM_BANKS[roleId];
  if (!bank || !parsed) {
    return { valid: false, violations: ["invalid_json_or_unknown_role"], claim_ids: [], limitation_id: null };
  }
  const violations: string[] = [];
  const rawClaims = parsed["claim_ids"];
  const validClaims: string[] = [];
  if (!Array.isArray(rawClaims) || rawClaims.length < 2 || rawClaims.length > 6) {
    violations.push("claim_ids_invalid_length");
  } else {
    const seen = new Set<string>();
    for (const item of rawClaims) {
      const cid = String(item ?? "").trim();
      if (seen.has(cid)) continue;
      seen.add(cid);
      const spec = bank[cid];
      if (!spec) {
        violations.push(`unknown_claim_id:${cid}`);
      } else if (!spec.predicate(ev)) {
        violations.push(`precondition_failed:${cid}`);
      } else {
        validClaims.push(cid);
      }
    }
  }
  for (const reqId of requiredRoleClaims(roleId, ev)) {
    if (!validClaims.includes(reqId)) {
      violations.push(`missing_required_claim:${reqId}`);
    }
  }
  const rawLim = String(parsed["limitation_id"] ?? "").trim();
  const limSpec = COUNCIL_LIMITATIONS[rawLim];
  let validLim: string | null = null;
  if (!limSpec) {
    violations.push(`unknown_limitation_id:${rawLim}`);
  } else if (!limSpec.predicate(ev)) {
    violations.push(`limitation_precondition_failed:${rawLim}`);
  } else {
    validLim = rawLim;
  }
  return {
    valid: violations.length === 0,
    violations,
    claim_ids: validClaims,
    limitation_id: validLim,
  };
}

export function renderVerifiedRoleAssessment(
  roleId: string,
  ev: CanonicalMedicalEvidence,
  claimIds: string[],
  limitationId: string,
): { interpretation: string; observations: string[]; limitation: string } {
  const bank = ROLE_CLAIM_BANKS[roleId];
  const sentences = claimIds.map((id) => bank[id].render(ev));
  const observations = claimIds.slice(0, 3).map((id) => bank[id].shortObs(ev));
  const limitation = COUNCIL_LIMITATIONS[limitationId].text(ev);
  return {
    interpretation: sentences.join(" "),
    observations,
    limitation,
  };
}

export function verifyCmoClaimSelection(
  ev: CanonicalMedicalEvidence,
  parsed: Record<string, unknown> | null,
): {
  valid: boolean;
  violations: string[];
  consensus_ids: string[];
  disagreement_ids: string[];
  gap_ids: string[];
  action_ids: string[];
} {
  if (!parsed) {
    return { valid: false, violations: ["invalid_cmo_json"], consensus_ids: [], disagreement_ids: [], gap_ids: [], action_ids: [] };
  }
  const violations: string[] = [];
  const check = (
    field: string,
    specs: Record<string, { predicate: (e: CanonicalMedicalEvidence) => boolean }>,
    minLen: number,
    maxLen: number,
  ): string[] => {
    const raw = parsed[field];
    const out: string[] = [];
    if (!Array.isArray(raw) || raw.length < minLen || raw.length > maxLen) {
      violations.push(`${field}_invalid_length`);
      return out;
    }
    const seen = new Set<string>();
    for (const item of raw) {
      const id = String(item ?? "").trim();
      if (seen.has(id)) continue;
      seen.add(id);
      const spec = specs[id];
      if (!spec) {
        violations.push(`${field}_unknown:${id}`);
      } else if (!spec.predicate(ev)) {
        violations.push(`${field}_precondition_failed:${id}`);
      } else {
        out.push(id);
      }
    }
    return out;
  };

  const consensus_ids = check("consensus_ids", CMO_CONSENSUS_SPECS, 2, 5);
  const disagreement_ids = check("disagreement_ids", CMO_DISAGREEMENT_SPECS, 1, 4);
  const gap_ids = check("gap_ids", CMO_GAP_SPECS, 2, 4);
  const action_ids = check("action_ids", CMO_ACTION_SPECS, 1, 4);

  for (const req of ["CON_DR_SCREEN", "CON_AVR_STATUS", "CON_DILATED_CONFIRM"]) {
    if (!consensus_ids.includes(req)) violations.push(`missing_required_consensus:${req}`);
  }
  if (!action_ids.includes("ACT_DILATED_EXAM")) {
    violations.push("missing_required_action:ACT_DILATED_EXAM");
  }

  return {
    valid: violations.length === 0,
    violations,
    consensus_ids,
    disagreement_ids,
    gap_ids,
    action_ids,
  };
}

export function renderVerifiedCmoSynthesis(
  ev: CanonicalMedicalEvidence,
  selection: {
    consensus_ids: string[];
    disagreement_ids: string[];
    gap_ids: string[];
    action_ids: string[];
  },
): {
  consensus_agreements: string[];
  active_disagreements: string[];
  supported_findings: string[];
  evidence_gaps: string[];
  scientific_limitations: string[];
  recommended_clinical_actions: string[];
  final_verdict: string;
} {
  const consensus_agreements = selection.consensus_ids.map((id) => CMO_CONSENSUS_SPECS[id].text(ev));
  const active_disagreements = selection.disagreement_ids.map((id) => CMO_DISAGREEMENT_SPECS[id].text(ev));
  const evidence_gaps = selection.gap_ids.map((id) => CMO_GAP_SPECS[id].text(ev));
  const recommended_clinical_actions = selection.action_ids.map((id) => CMO_ACTION_SPECS[id].text(ev));

  const drLine = `${ev.retinal_dr.diagnosis} (${ev.retinal_dr.confidence_pct.toFixed(1)}% confidence)`;
  const segPct = `${ev.lesions.segformer.lesion_coverage_pct.toFixed(2)}%`;
  const avrDesc = describeAvrFact(ev);

  const supported_findings = [
    `Automated DR screening (${drLine}), ${segPct} segmented lesion pixel coverage, and ${ev.lesions.yolo.total_detections} unconfirmed focal candidate detection(s).`,
    `${avrDesc}.`,
  ];

  const scientific_limitations = [
    COUNCIL_LIMITATIONS.LIM_RETROSPECTIVE_CVD.text(ev),
    COUNCIL_LIMITATIONS.LIM_SIMULATED_AI.text(ev),
  ];
  if (ev.vascular_biomarkers.available) {
    scientific_limitations.push(COUNCIL_LIMITATIONS.LIM_NO_VASC_REF.text(ev));
  }

  const final_verdict =
    `The simulated multidisciplinary council concludes that automated screening classified this fundus photograph as ${drLine} with ${segPct} lesion pixel coverage, ${ev.lesions.yolo.total_detections} unconfirmed focal candidate detection(s), and ${avrDesc}. ` +
    `Exploratory cardiovascular indicators remain retrospective developmental research associations rather than calibrated prospective risk estimates. ` +
    `${recommended_clinical_actions.join(" ")}`;

  return {
    consensus_agreements,
    active_disagreements,
    supported_findings,
    evidence_gaps,
    scientific_limitations,
    recommended_clinical_actions,
    final_verdict,
  };
}

export function listEligibleIds(
  specs: Record<string, { predicate: (ev: CanonicalMedicalEvidence) => boolean }>,
  ev: CanonicalMedicalEvidence,
): string[] {
  return Object.entries(specs)
    .filter(([, spec]) => spec.predicate(ev))
    .map(([id]) => id);
}
