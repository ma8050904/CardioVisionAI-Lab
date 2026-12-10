/**
 * Frontend mirror of Canonical Medical Evidence Contract (`canonical_evidence.v1`).
 */

export interface YoloCandidateCategory {
  raw_label: string;
  count: number;
  is_composite_category: boolean;
  clinical_description_en: string;
  clinical_description_ar: string;
}

export interface CanonicalAvrEvidence {
  method: string;
  status: string;
  measured: boolean;
  avr: number | null;
  crae_px: number | null;
  crve_px: number | null;
  artery_candidates: number;
  vein_candidates: number;
  zone_b_fov_pct: number | null;
  reason: string | null;
  reference_ranges_available: false;
}

export interface CanonicalMedicalEvidence {
  schema_version: "1.0.0";
  session_id: string | null;
  created_at: string | null;
  canonical_hash: string;
  image: {
    sha256: string | null;
    width: number | null;
    height: number | null;
  };
  invariants: {
    risk_percent: null;
    risk_label: string;
    is_calibrated_clinical_risk: false;
  };
  quality: {
    status: string;
    quality_label: string;
    gradability_tier: string;
    is_acceptable: boolean;
    eyeq_shadow_rejected: boolean;
    quality_warning: string | null;
  };
  retinal_dr: {
    model: string;
    diagnosis: string;
    confidence_pct: number;
  };
  lesions: {
    segformer: {
      status: string;
      has_lesions: boolean;
      lesion_pixels: number;
      total_pixels: number | null;
      lesion_ratio_fraction: number;
      lesion_coverage_pct: number;
      unit: "percent_of_image_pixels";
      lesion_classes_present: string[];
    };
    yolo: {
      status: string;
      total_detections: number;
      candidates: YoloCandidateCategory[];
    };
    gradcam_status: string;
  };
  vascular_biomarkers: {
    available: boolean;
    trained_vessel_model: boolean;
    reference_ranges_available: false;
    morphometry: {
      vad_pct: number | null;
      vld: number | null;
      fractal_dimension_skeleton: number | null;
      r_squared: number | null;
      tortuosity_wmean: number | null;
      tortuosity_median: number | null;
      mean_caliber_fov_pct: number | null;
      excluded_lesion_px: number | null;
    };
    avr: CanonicalAvrEvidence;
  };
  cvd_experimental: {
    time_horizon: string;
    calibrated_clinical_risk: false;
    demographics: {
      age: number | null;
      sex: string | null;
      provided: boolean;
    };
    image_retfound: {
      status: string;
      targets_pct: Record<string, number>;
    };
    clinical_tabular: {
      status: string;
      targets_pct: Record<string, number>;
    };
    multimodal_fusion: {
      status: string;
      mode: string | null;
      targets_pct: Record<string, number>;
    };
  };
  missing_data: string[];
  clinical_limitations: string[];
  provenance: Record<string, unknown>;
}
