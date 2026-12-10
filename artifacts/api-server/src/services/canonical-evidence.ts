/**
 * Canonical Medical Evidence Contract (canonical_evidence.v1).
 *
 * Single typed, versioned, immutable medical evidence representation shared
 * across the API gateway, MedGemma reporter, encrypted report persistence,
 * Medical Specialists Council, and frontend display.
 */

import crypto from "node:crypto";

export const CANONICAL_SCHEMA_VERSION = "1.0.0" as const;

export interface YoloCandidateCategory {
  readonly raw_label: string;
  readonly count: number;
  readonly is_composite_category: boolean;
  readonly clinical_description_en: string;
  readonly clinical_description_ar: string;
}

export interface CanonicalAvrEvidence {
  readonly method: string;
  readonly status: string;
  readonly measured: boolean;
  readonly avr: number | null;
  readonly crae_px: number | null;
  readonly crve_px: number | null;
  readonly artery_candidates: number;
  readonly vein_candidates: number;
  readonly zone_b_fov_pct: number | null;
  readonly reason: string | null;
  readonly reference_ranges_available: false;
}

export interface CanonicalMorphometry {
  readonly vad_pct: number | null;
  readonly vld: number | null;
  readonly fractal_dimension_skeleton: number | null;
  readonly r_squared: number | null;
  readonly tortuosity_wmean: number | null;
  readonly tortuosity_median: number | null;
  readonly mean_caliber_fov_pct: number | null;
  readonly excluded_lesion_px: number | null;
}

export interface CanonicalCvdBranch {
  readonly status: string;
  readonly mode?: string | null;
  readonly targets_pct: Readonly<Record<string, number>>;
}

export interface CanonicalMedicalEvidence {
  readonly schema_version: typeof CANONICAL_SCHEMA_VERSION;
  readonly session_id: string | null;
  readonly created_at: string | null;
  readonly image: {
    readonly sha256: string | null;
    readonly width: number | null;
    readonly height: number | null;
  };
  readonly invariants: {
    readonly risk_percent: null;
    readonly risk_label: string;
    readonly is_calibrated_clinical_risk: false;
  };
  readonly quality: {
    readonly status: string;
    readonly quality_label: string;
    readonly gradability_tier: string;
    readonly is_acceptable: boolean;
    readonly eyeq_shadow_rejected: boolean;
    readonly quality_warning: string | null;
  };
  readonly retinal_dr: {
    readonly model: string;
    readonly diagnosis: string;
    readonly confidence_pct: number;
  };
  readonly lesions: {
    readonly segformer: {
      readonly status: string;
      readonly has_lesions: boolean;
      readonly lesion_pixels: number;
      readonly total_pixels: number | null;
      readonly lesion_ratio_fraction: number;
      readonly lesion_coverage_pct: number;
      readonly unit: "percent_of_image_pixels";
      readonly lesion_classes_present: readonly string[];
    };
    readonly yolo: {
      readonly status: string;
      readonly total_detections: number;
      readonly candidates: readonly YoloCandidateCategory[];
    };
    readonly gradcam_status: string;
  };
  readonly vascular_biomarkers: {
    readonly available: boolean;
    readonly trained_vessel_model: boolean;
    readonly reference_ranges_available: false;
    readonly morphometry: CanonicalMorphometry;
    readonly avr: CanonicalAvrEvidence;
  };
  readonly cvd_experimental: {
    readonly time_horizon: string;
    readonly calibrated_clinical_risk: false;
    readonly demographics: {
      readonly age: number | null;
      readonly sex: string | null;
      readonly provided: boolean;
    };
    readonly image_retfound: CanonicalCvdBranch;
    readonly clinical_tabular: CanonicalCvdBranch;
    readonly multimodal_fusion: CanonicalCvdBranch;
  };
  readonly missing_data: readonly string[];
  readonly clinical_limitations: readonly string[];
  readonly provenance: Readonly<Record<string, unknown>>;
  readonly canonical_hash: string;
}

function roundN(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function finiteNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function describeYoloCandidateCategory(rawLabel: string): Omit<YoloCandidateCategory, "count"> {
  switch (rawLabel) {
    case "Microaneurysms Hemorrhages":
      return {
        raw_label: rawLabel,
        is_composite_category: true,
        clinical_description_en:
          "candidate red microvascular lesions (microaneurysms and/or retinal hemorrhages; composite detector category)",
        clinical_description_ar:
          "آفات وعائية دقيقة حمراء مرشّحة (تمددات وعائية دقيقة و/أو نزوف شبكية؛ فئة كشف مركّبة)",
      };
    case "Exudates CottonWoolSpots RetinalScarring":
      return {
        raw_label: rawLabel,
        is_composite_category: true,
        clinical_description_en:
          "candidate bright retinal lesions (exudates, cotton-wool spots, and/or scarring; composite category — individual subtype unconfirmed)",
        clinical_description_ar:
          "آفات شبكية ساطعة مرشّحة (نضحات أو بقع قطنية و/أو تندّب؛ فئة مركّبة لا تؤكد نوعاً فرعياً منفرداً)",
      };
    case "Venous Beading":
      return {
        raw_label: rawLabel,
        is_composite_category: false,
        clinical_description_en:
          "candidate venous caliber irregularity / beading (unconfirmed algorithmic detection)",
        clinical_description_ar:
          "تباين/تسبّح وريدي مرشّح (رصد خوارزمي غير مؤكد)",
      };
    default:
      return {
        raw_label: rawLabel,
        is_composite_category: false,
        clinical_description_en:
          "candidate focal retinal finding (unconfirmed algorithmic detection)",
        clinical_description_ar:
          "موجود شبكي بؤري مرشّح (رصد خوارزمي غير مؤكد)",
      };
  }
}

function extractTargetsPct(targets: Record<string, any> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!targets || typeof targets !== "object") return out;
  for (const key of ["CVD", "CAD", "Stroke"]) {
    const entry = targets[key];
    if (entry && typeof entry === "object") {
      const pct = finiteNumber(entry.score_pct);
      if (pct !== null) {
        out[key] = roundN(pct, 1);
      } else {
        const raw = finiteNumber(entry.score);
        if (raw !== null) {
          out[key] = roundN(raw <= 1 ? raw * 100 : raw, 1);
        }
      }
    } else {
      const direct = finiteNumber(entry);
      if (direct !== null) out[key] = roundN(direct, 1);
    }
  }
  return out;
}

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === "object" && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const val of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(val);
    }
  }
  return obj;
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableJson((value as Record<string, unknown>)[k])}`)
    .join(",")}}`;
}

export function buildCanonicalMedicalEvidence(
  raw: Record<string, any>,
  opts?: { sessionId?: string | null; createdAt?: string | null },
): CanonicalMedicalEvidence {
  // If raw already contains a valid v1 canonical_evidence object, normalize and stamp session metadata
  const existing =
    raw?.canonical_evidence &&
    typeof raw.canonical_evidence === "object" &&
    raw.canonical_evidence.schema_version === CANONICAL_SCHEMA_VERSION
      ? (raw.canonical_evidence as Record<string, any>)
      : raw?.schema_version === CANONICAL_SCHEMA_VERSION
        ? raw
        : null;

  if (existing) {
    const sessionId = opts?.sessionId ?? existing.session_id ?? raw?.report_id ?? raw?.id ?? null;
    const createdAt = opts?.createdAt ?? existing.created_at ?? raw?.created_at ?? null;
    const { canonical_hash: _oldHash, ...rest } = existing;
    void _oldHash;
    const body = {
      ...rest,
      schema_version: CANONICAL_SCHEMA_VERSION,
      session_id: sessionId,
      created_at: createdAt,
      invariants: {
        risk_percent: null as null,
        risk_label:
          existing.invariants?.risk_label ??
          "Unavailable — no validated cardiovascular risk model",
        is_calibrated_clinical_risk: false as const,
      },
    };
    const canonical_hash = crypto.createHash("sha256").update(stableJson(body)).digest("hex");
    return deepFreeze({ ...body, canonical_hash } as CanonicalMedicalEvidence);
  }

  const quality = raw?.quality ?? {};
  const seg = raw?.segformer_summary ?? {};
  const yoloBoxes = Array.isArray(raw?.yolo_boxes) ? raw.yolo_boxes : [];
  const vb = raw?.vascular_biomarkers ?? null;
  const cvd = raw?.cvd_experimental ?? {};
  const sourceImage = raw?.source_image ?? {};

  // YOLO candidate categories (sorted deterministically)
  const yoloCounts = new Map<string, number>();
  for (const box of yoloBoxes) {
    const lbl = String(box?.label || "lesion");
    yoloCounts.set(lbl, (yoloCounts.get(lbl) ?? 0) + 1);
  }
  const yoloCandidates: YoloCandidateCategory[] = Array.from(yoloCounts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, count]) => ({
      ...describeYoloCandidateCategory(label),
      count,
    }));

  // SegFormer explicit percent unit conversion
  const rawRatio = finiteNumber(seg?.lesion_ratio) ?? 0;
  const segCoveragePct =
    finiteNumber(seg?.area_percent) !== null
      ? roundN(Number(seg.area_percent), 2)
      : roundN(rawRatio * 100, 2);
  const segClasses = Array.isArray(seg?.lesion_classes_present)
    ? seg.lesion_classes_present.map(String)
    : Array.isArray(seg?.present_classes)
      ? seg.present_classes.map(String)
      : [];

  // Vascular & AVR
  const vbAvailable = Boolean(vb && typeof vb === "object");
  const rawVad = finiteNumber(vb?.vad);
  const vadPct = rawVad !== null ? roundN(rawVad <= 1 ? rawVad * 100 : rawVad, 2) : null;
  const avrObj = vb?.avr && typeof vb.avr === "object" ? vb.avr : null;
  const avrStatus = String(avrObj?.status ?? vb?.avr_status ?? "UNAVAILABLE");
  const rawAvr = finiteNumber(avrObj?.avr);
  const avrMeasured = avrStatus.toLowerCase() === "measured" && rawAvr !== null;
  const rawZoneFov = finiteNumber(avrObj?.zone_b_fov_fraction);

  // Demographics
  const rawAge = finiteNumber(raw?.age ?? raw?.clinical_inputs?.age ?? cvd?.clinical_inputs?.age);
  const rawSexVal = raw?.sex ?? raw?.clinical_inputs?.sex ?? cvd?.clinical_inputs?.sex ?? null;
  const rawSex = typeof rawSexVal === "string" && rawSexVal.trim() ? rawSexVal.trim().toLowerCase() : null;
  const demoProvided = rawAge !== null && rawSex !== null;

  // CVD branches
  const retfoundStatus = String(
    cvd?.image_retfound?.status ?? cvd?.image_retfound_status ?? "UNAVAILABLE",
  );
  const retfoundPct = extractTargetsPct(
    cvd?.image_retfound?.targets ?? cvd?.image_retfound_pct ?? cvd?.targets,
  );
  const tabularStatus = String(
    cvd?.clinical_tabular?.status ?? cvd?.clinical_tabular_status ?? "NOT_PROVIDED",
  );
  const tabularPct = extractTargetsPct(
    cvd?.clinical_tabular?.targets ?? cvd?.clinical_tabular_pct,
  );
  const fusionStatus = String(cvd?.multimodal_fusion?.status ?? "UNAVAILABLE");
  const fusionMode =
    typeof cvd?.multimodal_fusion?.mode === "string" ? cvd.multimodal_fusion.mode : null;
  const fusionPct = extractTargetsPct(
    cvd?.multimodal_fusion?.targets ?? cvd?.multimodal_fusion?.targets_pct,
  );

  const missingData: string[] = [
    "blood_pressure",
    "hba1c_glycemic_panel",
    "lipid_profile",
    "renal_function",
    "longitudinal_medical_history",
    "validated_vascular_reference_ranges",
    "prospective_cvd_risk_calibration",
  ];
  if (!demoProvided) missingData.push("patient_age_and_sex");
  if (!avrMeasured) missingData.push("measured_zone_b_avr");

  const clinicalLimitations = [
    "Automated retinal screening outputs are unvalidated decision-support observations, not a standalone clinical diagnosis.",
    "No validated normal or abnormal clinical reference intervals are supplied for retinal vessel morphometry or Zone B AVR.",
    "Cardiovascular, coronary artery disease, and stroke scores are exploratory retrospective cohort associations, not calibrated 5- or 10-year prospective clinical risk estimates (e.g., Framingham or ASCVD).",
    "Negative or empty focal detections do not exclude subclinical diabetic retinopathy or non-DR ocular pathology.",
    "In-person dilated ophthalmic examination and primary-care cardiometabolic evaluation are required before clinical decisions.",
  ];

  const confidencePct = roundN(finiteNumber(raw?.confidence) ?? 0, 1);

  const body = {
    schema_version: CANONICAL_SCHEMA_VERSION,
    session_id: opts?.sessionId ?? raw?.report_id ?? raw?.id ?? null,
    created_at: opts?.createdAt ?? raw?.created_at ?? null,
    image: {
      sha256: typeof sourceImage?.sha256 === "string" ? sourceImage.sha256 : null,
      width: finiteNumber(sourceImage?.width),
      height: finiteNumber(sourceImage?.height),
    },
    invariants: {
      risk_percent: null as null,
      risk_label:
        typeof raw?.risk_label === "string" && raw.risk_label.trim()
          ? raw.risk_label
          : "Unavailable — no validated cardiovascular risk model",
      is_calibrated_clinical_risk: false as const,
    },
    quality: {
      status: String(quality?.status ?? "CHECKED"),
      quality_label: String(quality?.quality_label ?? quality?.class ?? "Unknown"),
      gradability_tier: String(quality?.gradability_tier ?? "Unknown"),
      is_acceptable: quality?.is_acceptable !== false,
      eyeq_shadow_rejected: Boolean(quality?.eyeq_shadow_rejected),
      quality_warning:
        typeof quality?.quality_warning === "string" ? quality.quality_warning : null,
    },
    retinal_dr: {
      model: String(raw?.model_provenance?.dr_model ?? "ConvNeXt-Tiny (EyePACS)"),
      diagnosis: String(raw?.diagnosis ?? "Unavailable"),
      confidence_pct: confidencePct,
    },
    lesions: {
      segformer: {
        status: String(seg?.status ?? "UNAVAILABLE"),
        has_lesions: Boolean(seg?.has_lesions ?? segCoveragePct > 0),
        lesion_pixels: finiteNumber(seg?.lesion_pixels) ?? 0,
        total_pixels: finiteNumber(seg?.total_pixels),
        lesion_ratio_fraction: roundN(rawRatio, 6),
        lesion_coverage_pct: segCoveragePct,
        unit: "percent_of_image_pixels" as const,
        lesion_classes_present: segClasses,
      },
      yolo: {
        status: String(raw?.yolo_status ?? "unavailable"),
        total_detections: yoloBoxes.length,
        candidates: yoloCandidates,
      },
      gradcam_status: String(raw?.gradcam_status ?? "unavailable"),
    },
    vascular_biomarkers: {
      available: vbAvailable,
      trained_vessel_model: Boolean(vb?.trained_vessel_model),
      reference_ranges_available: false as const,
      morphometry: {
        vad_pct: vadPct,
        vld: finiteNumber(vb?.vld) !== null ? roundN(Number(vb.vld), 4) : null,
        fractal_dimension_skeleton:
          finiteNumber(vb?.fractal_dimension_skeleton) !== null
            ? roundN(Number(vb.fractal_dimension_skeleton), 3)
            : null,
        r_squared:
          finiteNumber(vb?.r_squared) !== null ? roundN(Number(vb.r_squared), 3) : null,
        tortuosity_wmean:
          finiteNumber(vb?.tortuosity_wmean) !== null
            ? roundN(Number(vb.tortuosity_wmean), 4)
            : null,
        tortuosity_median:
          finiteNumber(vb?.tortuosity_median) !== null
            ? roundN(Number(vb.tortuosity_median), 4)
            : null,
        mean_caliber_fov_pct:
          finiteNumber(vb?.mean_caliber_fov_pct) !== null
            ? roundN(Number(vb.mean_caliber_fov_pct), 2)
            : null,
        excluded_lesion_px: finiteNumber(vb?.excluded_lesion_px),
      },
      avr: {
        method: String(avrObj?.method ?? "Knudtson Zone B"),
        status: avrStatus,
        measured: avrMeasured,
        avr: avrMeasured && rawAvr !== null ? roundN(rawAvr, 3) : null,
        crae_px:
          finiteNumber(avrObj?.crae_px) !== null ? roundN(Number(avrObj.crae_px), 2) : null,
        crve_px:
          finiteNumber(avrObj?.crve_px) !== null ? roundN(Number(avrObj.crve_px), 2) : null,
        artery_candidates: finiteNumber(avrObj?.artery_candidates) ?? 0,
        vein_candidates: finiteNumber(avrObj?.vein_candidates) ?? 0,
        zone_b_fov_pct:
          rawZoneFov !== null
            ? roundN(rawZoneFov <= 1 ? rawZoneFov * 100 : rawZoneFov, 1)
            : null,
        reason: typeof avrObj?.reason === "string" ? avrObj.reason : null,
        reference_ranges_available: false as const,
      },
    },
    cvd_experimental: {
      time_horizon: String(cvd?.time_horizon ?? "None (Retrospective classification)"),
      calibrated_clinical_risk: false as const,
      demographics: {
        age: rawAge,
        sex: rawSex,
        provided: demoProvided,
      },
      image_retfound: {
        status: retfoundStatus,
        targets_pct: retfoundPct,
      },
      clinical_tabular: {
        status: tabularStatus,
        targets_pct: tabularPct,
      },
      multimodal_fusion: {
        status: fusionStatus,
        mode: fusionMode,
        targets_pct: fusionPct,
      },
    },
    missing_data: missingData,
    clinical_limitations: clinicalLimitations,
    provenance: (raw?.model_provenance && typeof raw.model_provenance === "object"
      ? { ...raw.model_provenance }
      : {}) as Record<string, unknown>,
  };

  const canonical_hash = crypto.createHash("sha256").update(stableJson(body)).digest("hex");
  return deepFreeze({ ...body, canonical_hash } as CanonicalMedicalEvidence);
}

/**
 * Compact, budget-safe clinical projection for MedGemma reporting (DEF-001 fix).
 * Strips vessel-coordinate arrays (`arteries[]`/`veins[]`), disc geometry,
 * raw probability maps, and base64 images while preserving 100% of mandatory
 * clinical evidence (AVR measured/abstained, morphometry, lesions, quality,
 * DR grade, demographics, and all 3 CVD branches).
 */
export function buildCompactSidecarPayload(
  evidence: CanonicalMedicalEvidence,
  lang: "en" | "ar" = "en",
): Record<string, unknown> {
  return {
    schema_version: evidence.schema_version,
    session_id: evidence.session_id,
    canonical_hash: evidence.canonical_hash,
    lang: lang === "ar" ? "ar" : "en",
    invariants: {
      risk_percent: null,
      risk_label: evidence.invariants.risk_label,
      is_calibrated_clinical_risk: false,
    },
    retinal_dr: {
      model: evidence.retinal_dr.model,
      diagnosis: evidence.retinal_dr.diagnosis,
      confidence_pct: evidence.retinal_dr.confidence_pct,
    },
    quality: {
      status: evidence.quality.status,
      quality_label: evidence.quality.quality_label,
      gradability_tier: evidence.quality.gradability_tier,
      eyeq_shadow_rejected: evidence.quality.eyeq_shadow_rejected,
      quality_warning: evidence.quality.quality_warning,
    },
    lesions: {
      segformer_summary: {
        status: evidence.lesions.segformer.status,
        has_lesions: evidence.lesions.segformer.has_lesions,
        lesion_coverage_pct: evidence.lesions.segformer.lesion_coverage_pct,
        lesion_ratio: evidence.lesions.segformer.lesion_ratio_fraction,
        lesion_pixels: evidence.lesions.segformer.lesion_pixels,
        unit: evidence.lesions.segformer.unit,
        lesion_classes_present: evidence.lesions.segformer.lesion_classes_present,
      },
      yolo_status: evidence.lesions.yolo.status,
      yolo_total_detections: evidence.lesions.yolo.total_detections,
      yolo_candidates: evidence.lesions.yolo.candidates.map((c) => ({
        raw_label: c.raw_label,
        count: c.count,
        is_composite_category: c.is_composite_category,
      })),
      gradcam_status: evidence.lesions.gradcam_status,
    },
    vascular_biomarkers: evidence.vascular_biomarkers.available
      ? {
          trained_vessel_model: evidence.vascular_biomarkers.trained_vessel_model,
          reference_ranges_available: false,
          vad_pct: evidence.vascular_biomarkers.morphometry.vad_pct,
          vld: evidence.vascular_biomarkers.morphometry.vld,
          fractal_dimension_skeleton:
            evidence.vascular_biomarkers.morphometry.fractal_dimension_skeleton,
          r_squared: evidence.vascular_biomarkers.morphometry.r_squared,
          tortuosity_wmean: evidence.vascular_biomarkers.morphometry.tortuosity_wmean,
          mean_caliber_fov_pct: evidence.vascular_biomarkers.morphometry.mean_caliber_fov_pct,
          avr_status: evidence.vascular_biomarkers.avr.status,
          avr: {
            method: evidence.vascular_biomarkers.avr.method,
            status: evidence.vascular_biomarkers.avr.status,
            measured: evidence.vascular_biomarkers.avr.measured,
            avr: evidence.vascular_biomarkers.avr.avr,
            crae_px: evidence.vascular_biomarkers.avr.crae_px,
            crve_px: evidence.vascular_biomarkers.avr.crve_px,
            artery_candidates: evidence.vascular_biomarkers.avr.artery_candidates,
            vein_candidates: evidence.vascular_biomarkers.avr.vein_candidates,
            zone_b_fov_pct: evidence.vascular_biomarkers.avr.zone_b_fov_pct,
            reason: evidence.vascular_biomarkers.avr.reason,
          },
        }
      : null,
    cvd_experimental: {
      time_horizon: evidence.cvd_experimental.time_horizon,
      calibrated_clinical_risk: false,
      clinical_inputs: {
        age: evidence.cvd_experimental.demographics.age,
        sex: evidence.cvd_experimental.demographics.sex,
      },
      image_retfound_status: evidence.cvd_experimental.image_retfound.status,
      image_retfound_pct: evidence.cvd_experimental.image_retfound.targets_pct,
      clinical_tabular_status: evidence.cvd_experimental.clinical_tabular.status,
      clinical_tabular_pct: evidence.cvd_experimental.clinical_tabular.targets_pct,
      multimodal_fusion: {
        status: evidence.cvd_experimental.multimodal_fusion.status,
        mode: evidence.cvd_experimental.multimodal_fusion.mode,
        targets_pct: evidence.cvd_experimental.multimodal_fusion.targets_pct,
      },
    },
    missing_data: evidence.missing_data,
  };
}
