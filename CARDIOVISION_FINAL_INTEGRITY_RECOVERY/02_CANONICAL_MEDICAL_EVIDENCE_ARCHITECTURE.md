# 02 — Canonical Medical Evidence Architecture

**Contract Identifier:** `canonical_evidence.v1` (`schema_version: "1.0.0"`)  
**Immutability Guarantee:** Deep-frozen at API Gateway (`Object.freeze`) and content-hashed via deterministic SHA-256 (`canonical_hash`) propagated end-to-end across native inference, gateway persistence, MedGemma reporting, Medical Specialists Council, and desktop UI.

---

## 1. End-to-End Single Source of Truth

```mermaid
flowchart LR
  RS["Native Rust Core ML Engine\nartifacts/ml-service-rs/src/canonical.rs"] -->|"canonical_evidence.v1\n+ canonical_hash"| GW["API Gateway\nartifacts/api-server/src/services/canonical-evidence.ts"]
  GW -->|"buildCompactSidecarPayload()\n(strips arteries/veins/disc)"| MG["On-Device MedGemma Sidecar\nisef-medgemma-staging/sidecar/"]
  GW -->|"canonical_evidence.v1\n+ report_id"| MC["Medical Specialists Council\nmedical-council.ts + evidence-validator.ts"]
  GW -->|"AES-256-GCM persisted report\n+ report_provenance"| DB["Encrypted Local Store\n~/Library/Application Support/Cardio Vision AI/reports/"]
  GW -->|"SSE frames guarded by\nreport_id + streamSeq"| UI["Desktop UI (Tauri + React)\nartifacts/cardio-vision/src/"]
```

---

## 2. Schema Guarantees & Preserved Fields

Implemented in parallel across four layers:
- **Rust Native Engine:** [canonical.rs](file:///Users/mohammedalshourati/Projects/CardioVisionAI-Lab/artifacts/ml-service-rs/src/canonical.rs) (wired into [lib.rs](file:///Users/mohammedalshourati/Projects/CardioVisionAI-Lab/artifacts/ml-service-rs/src/lib.rs) and [engine.rs](file:///Users/mohammedalshourati/Projects/CardioVisionAI-Lab/artifacts/ml-service-rs/src/engine.rs))
- **TypeScript Gateway:** [canonical-evidence.ts](file:///Users/mohammedalshourati/Projects/CardioVisionAI-Lab/artifacts/api-server/src/services/canonical-evidence.ts)
- **Python MedGemma Sidecar:** [canonical_evidence.py](file:///Users/mohammedalshourati/Projects/CardioVisionAI-Lab/isef-medgemma-staging/sidecar/canonical_evidence.py)
- **React Desktop Frontend:** [canonical-evidence.ts](file:///Users/mohammedalshourati/Projects/CardioVisionAI-Lab/artifacts/cardio-vision/src/lib/canonical-evidence.ts)

Every `canonical_evidence.v1` snapshot carries:
1. **Session & Image Provenance:** `report_id`, `canonical_hash` (SHA-256 of canonical scalar projection), `image_sha256`, `created_at` (ISO-8601), `lang: "en"`.
2. **Optical Quality & Interpretability:** `quality.label`, `quality.score_pct`, `quality.interpretable`, `quality.model`.
3. **Diabetic Retinopathy Classification:** `diabetic_retinopathy.grade`, `confidence_pct`, `all_probs_pct`, `low_confidence_flag`, `model`.
4. **Focal Lesion Candidate Detections (YOLOv11x):** `yolo_candidates.status`, `total_candidates`, per-class counts, and explicit `is_composite_category: true` semantics on multi-pathology detector labels (`Exudates CottonWoolSpots RetinalScarring`) so downstream synthesis never upgrades a composite candidate label into confirmed `"retinal scarring"`.
5. **Pixel-Level Lesion Area Mapping (SegFormer):** `segformer_lesions.total_area_pct` with explicit `unit: "percent_of_image_pixels"` and per-class breakdowns (`EX`, `HE`, `MA`, `SE`) preventing 100× decimal-to-percentage hallucinations (`0.03%` vs `"three percent"`).
6. **Vascular Morphometry & Knudtson Zone B AVR:**
   - `trained_vessel_model: true` (Core ML `768×768` A/V model)
   - `reference_ranges_available: false` (explicitly blocking normal/abnormal assertions)
   - `vad_pct`, `vld`, `fractal_dimension_skeleton`, `r_squared`, `tortuosity_wmean`, `tortuosity_median`, `mean_caliber_fov_pct`
   - `avr.status` (`"measured"` vs `"insufficient_zone_b_coverage"` / `"insufficient_vessels"` / `"disc_unavailable"` / `"unavailable"`), `avr.value`, `avr.crae_px`, `avr.crve_px`, `avr.artery_count`, `avr.vein_count`, `avr.zone_b_fov_coverage_pct`, `avr.abstention_reason`.
7. **Cardiovascular Research Association Branches (Strict Attribution):**
   - `retfound_image_only`: `status`, `cvd_pct`, `cad_pct`, `stroke_pct`
   - `demographic_clinical_only`: `status`, `cvd_pct`, `cad_pct`, `stroke_pct`, `age`, `sex`
   - `calibrated_multimodal_fusion`: `status`, `mode` (`"full"` vs `"no_demographics"`), `cvd_pct`, `cad_pct`, `stroke_pct`, `top_contributions`
   - `risk_percent: null`, `calibrated_clinical_risk: false`, `prospective_risk_available: false`.
8. **Explicit Missing Data & Clinical Limitations:** `missing_data[]` (e.g., `"demographics_age_sex"` when omitted, `"validated_vascular_reference_ranges"`, `"prospective_cvd_risk_calibration"`, `"systemic_labs_and_bp"`), `clinical_limitations[]`.

---

## 3. Compact Sidecar Projection & Budget Safety (DEF-001 Fix)

`buildCompactSidecarPayload()` in [canonical-evidence.ts](file:///Users/mohammedalshourati/Projects/CardioVisionAI-Lab/artifacts/api-server/src/services/canonical-evidence.ts) strips all non-clinical visualization geometry (`arteries[]`, `veins[]`, `disc`, `native_disc`, `optic_disc_detection`, base64 overlays, raw image bytes) prior to IPC transmission to `cardiovision-server` / `medgemma_sidecar.py`.

Inside `medgemma_sidecar.py`:
- **Level 0 projection (`build_prompt_projection(compact_level=0)`):** Full structured canonical evidence (`845–936` tokens across all 13 genuine retinal images vs `1,408`-token prompt budget — **34–40% headroom**).
- **Level 1 projection (`compact_level=1`):** Ultra-compact scalar fallback retaining 100% of DR, quality, lesion units, morphometry, AVR status/values, demographics, and all three CVD branches without dropping any mandatory clinical field.
- **Fail-Closed Overflow (`prompt_over_budget`, exit code `2`):** If even Level 1 exceeds `MAX_REPORT_PROMPT_TOKENS`, the sidecar exits explicitly rather than silently omitting AVR, morphometry, or lesions.

---

## 4. Session Isolation & Provenance Binding (DEF-010 Fix)

- Every `/api/cardio/analyze` run mints a unique `report_id`, attaches `canonical_evidence` and `report_provenance` (`provider`, `fallback_used`, `canonical_hash`, `sidecar_usage`, `report_generation_ms`), and persists `created_at` inside the AES-256-GCM encrypted report file.
- Frontend streaming (`use-analyze-stream.ts`) uses a monotonic `streamSeqRef` + `report_id` verification guard to discard late or stale SSE frames.
- `ResultsPanel` mounts `<StructuredMedicalReport key={result.report_id} />` and `<MedicalCouncilPanel key={result.report_id} />`, and `MedicalCouncilPanel` aborts active requests and clears prior transcript state on `report_id` transitions while forwarding `report_id` and `canonical_evidence` to `/api/cardio/medical-council/deliberate` and `/ask`.
