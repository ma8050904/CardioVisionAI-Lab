import assert from "node:assert/strict";

const DR_CLASSES = ["Normal", "Mild", "Moderate", "Severe", "Proliferative"];
const MODEL_KEYS = ["eyeq", "eyepacs", "segformer", "yolo", "cvd_clinical", "retfound"];
const HEX64_RE = /^[a-f0-9]{64}$/;

export function assertIsJpegBase64(b64, label = "image_base64") {
  assert.equal(typeof b64, "string", `${label} must be a string`);
  assert.ok(b64.length > 0, `${label} must be non-empty`);
  const buf = Buffer.from(b64, "base64");
  assert.ok(buf.length >= 4, `${label} decoded buffer too short (${buf.length} bytes)`);
  assert.equal(buf[0], 0xff, `${label} must start with JPEG SOI 0xFF`);
  assert.equal(buf[1], 0xd8, `${label} must start with JPEG SOI 0xD8`);
  assert.equal(buf[buf.length - 2], 0xff, `${label} must end with JPEG EOI 0xFF`);
  assert.equal(buf[buf.length - 1], 0xd9, `${label} must end with JPEG EOI 0xD9`);
  return buf;
}

export function assertNoEmailKeys(obj, pathPrefix = "root") {
  if (obj === null || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => assertNoEmailKeys(item, `${pathPrefix}[${idx}]`));
    return;
  }
  for (const [k, v] of Object.entries(obj)) {
    assert.ok(
      k !== "email" && k !== "email_status" && k !== "receiver_email",
      `Unexpected email key "${k}" found at ${pathPrefix}.${k}`,
    );
    if (v && typeof v === "object") {
      assertNoEmailKeys(v, `${pathPrefix}.${k}`);
    }
  }
}

export function validateHealth(res, { requireLoaded = true } = {}) {
  assert.equal(res.status, 200, `GET /health expected 200, got ${res.status}: ${res.text}`);
  const d = res.json;
  assert.ok(d && typeof d === "object", "GET /health must return JSON object");
  assert.equal(d.status, "ok", "health.status must be 'ok'");
  assert.equal(typeof d.model_loaded, "boolean", "health.model_loaded must be boolean");
  assert.equal(typeof d.model_loading, "boolean", "health.model_loading must be boolean");
  assert.equal(typeof d.device, "string", "health.device must be string");
  assert.ok(d.device.length > 0, "health.device must be non-empty");
  assert.equal(typeof d.llm_configured, "boolean", "health.llm_configured must be boolean");
  assert.ok(Number.isInteger(d.llm_key_count) && d.llm_key_count >= 0, "health.llm_key_count must be >= 0 int");
  assert.ok(Number.isInteger(d.pid) && d.pid > 0, "health.pid must be positive int");
  assert.ok(d.runtime_id === null || typeof d.runtime_id === "string", "health.runtime_id must be string|null");
  assert.ok(d.model_status && typeof d.model_status === "object", "health.model_status must be object");
  assert.ok(d.model_manifest && typeof d.model_manifest === "object", "health.model_manifest must be object");

  if (requireLoaded) {
    assert.equal(d.model_loaded, true, "health.model_loaded must be true");
    assert.equal(d.model_loading, false, "health.model_loading must be false");
    for (const key of MODEL_KEYS) {
      assert.ok(key in d.model_status, `model_status missing key "${key}"`);
      assert.ok(key in d.model_manifest, `model_manifest missing key "${key}"`);
      const entry = d.model_manifest[key];
      assert.ok(entry && typeof entry === "object", `model_manifest.${key} must be object`);
      if (typeof entry.sha256 === "string") {
        assert.match(entry.sha256, HEX64_RE, `model_manifest.${key}.sha256 must be 64-hex`);
      }
    }
  }
  return d;
}

export function validatePrepareRetinaScope(res, { expectUnchangedBytes } = {}) {
  assert.equal(res.status, 200, `POST /prepare-retinascope expected 200, got ${res.status}: ${res.text}`);
  const d = res.json;
  assert.ok(d && typeof d === "object", "prepare-retinascope must return JSON object");
  assert.equal(d.image_mime, "image/jpeg", "image_mime must be image/jpeg");
  const outBuf = assertIsJpegBase64(d.image_base64, "prepare.image_base64");

  assert.ok(Array.isArray(d.roi_box) && d.roi_box.length === 4, "roi_box must have 4 ints");
  const [l, t, r, b] = d.roi_box;
  for (const v of d.roi_box) assert.ok(Number.isInteger(v), `roi_box element ${v} must be int`);
  assert.ok(l >= 0 && t >= 0 && r > l && b > t, `Invalid roi_box geometry: ${JSON.stringify(d.roi_box)}`);

  const q = d.quality;
  assert.ok(q && typeof q === "object", "quality must be object");
  assert.equal(q.profile, "fundus-original-v1", "quality.profile must be fundus-original-v1");
  assert.equal(q.orientation_normalized, true, "quality.orientation_normalized must be true");
  assert.equal(q.upscaled, false, "quality.upscaled must be false");
  for (const numField of [
    "field_fraction",
    "field_fill",
    "brightness",
    "clipped_fraction",
    "glare_fraction",
    "laplacian_variance",
  ]) {
    assert.equal(typeof q[numField], "number", `quality.${numField} must be number`);
    assert.ok(Number.isFinite(q[numField]), `quality.${numField} must be finite`);
  }

  if (expectUnchangedBytes) {
    assert.ok(
      outBuf.equals(expectUnchangedBytes),
      `Expected exact untouched JPEG bytes (${expectUnchangedBytes.length}B), got ${outBuf.length}B`,
    );
  }
  return { data: d, buffer: outBuf };
}

export function validateInferenceResponse(
  res,
  { expectClinicalStatus, expectFusionStatus } = {},
) {
  assert.equal(res.status, 200, `POST /inference expected 200, got ${res.status}: ${res.text}`);
  const d = res.json;
  assert.ok(d && typeof d === "object", "InferenceResponse must be JSON object");

  assert.ok(DR_CLASSES.includes(d.diagnosis), `Invalid diagnosis "${d.diagnosis}"`);
  assert.equal(typeof d.confidence, "number", "confidence must be number");
  assert.ok(d.confidence >= 0 && d.confidence <= 100, `confidence ${d.confidence} out of [0,100]`);
  assert.equal(d.risk_percent, null, "risk_percent must strictly be null");
  assert.equal(d.is_calibrated_clinical_risk, false, "is_calibrated_clinical_risk must be false");
  assert.equal(typeof d.risk_label, "string", "risk_label must be string");
  assert.ok(d.risk_label.length > 0, "risk_label must be non-empty");
  assert.equal(d.is_valid_retina, true, "is_valid_retina must be true");
  assert.ok(Array.isArray(d.gemini_detections) && d.gemini_detections.length === 0, "gemini_detections must be []");

  assert.ok(d.all_probs && typeof d.all_probs === "object", "all_probs must be object");
  let probSum = 0;
  for (const cls of DR_CLASSES) {
    const p = d.all_probs[cls];
    assert.equal(typeof p, "number", `all_probs.${cls} must be number`);
    assert.ok(p >= 0 && p <= 1.0001, `all_probs.${cls}=${p} out of [0,1]`);
    probSum += p;
  }
  assert.ok(Math.abs(probSum - 1.0) <= 1e-2, `all_probs sum ${probSum} != 1.0`);
  assert.ok(
    Math.abs(d.confidence - d.all_probs[d.diagnosis] * 100) <= 0.1,
    `confidence ${d.confidence} != all_probs[${d.diagnosis}]*100 (${d.all_probs[d.diagnosis] * 100})`,
  );

  assert.ok(["ok", "unavailable"].includes(d.gradcam_status), `Invalid gradcam_status ${d.gradcam_status}`);
  if (d.gradcam_status === "ok") {
    assertIsJpegBase64(d.gradcam_base64, "gradcam_base64");
  }
  assert.ok(["ok", "unavailable"].includes(d.yolo_status), `Invalid yolo_status ${d.yolo_status}`);
  if (d.yolo_status === "ok") {
    if (d.yolo_base64 !== null) assertIsJpegBase64(d.yolo_base64, "yolo_base64");
    assert.ok(Array.isArray(d.yolo_boxes), "yolo_boxes must be array when yolo_status=ok");
    for (const box of d.yolo_boxes) {
      assert.equal(typeof box.label, "string", "yolo_boxes[].label must be string");
      assert.equal(typeof box.confidence, "number", "yolo_boxes[].confidence must be number");
      assert.ok(Array.isArray(box.box) && box.box.length === 4, "yolo_boxes[].box must have 4 coords");
    }
  }
  if (d.vessel_base64 !== null && d.vessel_base64 !== undefined) {
    assertIsJpegBase64(d.vessel_base64, "vessel_base64");
  }
  if (d.segformer_base64 !== null && d.segformer_base64 !== undefined) {
    assertIsJpegBase64(d.segformer_base64, "segformer_base64");
  }
  assert.ok(Array.isArray(d.segformer_findings), "segformer_findings must be array");
  assert.ok(d.segformer_summary && typeof d.segformer_summary === "object", "segformer_summary must be object");
  assert.ok(["SEGMENTED", "UNAVAILABLE"].includes(d.segformer_summary.status), "Invalid segformer_summary.status");

  // Quality contract
  assert.ok(d.quality && typeof d.quality === "object", "quality must be object");
  assert.equal(d.quality.is_acceptable, true, "quality.is_acceptable must be true");
  assert.equal(d.quality.mode, "shadow_monitoring", "quality.mode must be shadow_monitoring");
  assert.ok(["Good", "Usable", "Reject", "Unknown"].includes(d.quality.quality_label), "Invalid quality_label");
  assert.ok(
    ["Interpretable", "Partially Interpretable", "Truly Ungradable"].includes(d.quality.gradability_tier),
    "Invalid gradability_tier",
  );
  assert.ok(d.quality.usability && d.quality.usability.is_interpretable === true, "usability.is_interpretable must be true");

  // CVD experimental contract
  const cvd = d.cvd_experimental;
  assert.ok(cvd && typeof cvd === "object", "cvd_experimental must be object");
  assert.equal(cvd.is_experimental, true, "cvd_experimental.is_experimental must be true");
  assert.equal(cvd.calibrated_clinical_risk, false, "cvd_experimental.calibrated_clinical_risk must be false");
  assert.ok(cvd.image_retfound && typeof cvd.image_retfound === "object", "image_retfound required");
  assert.ok(cvd.clinical_tabular && typeof cvd.clinical_tabular === "object", "clinical_tabular required");
  assert.ok(cvd.multimodal_fusion && typeof cvd.multimodal_fusion === "object", "multimodal_fusion required");
  assert.ok(Array.isArray(cvd.caveats) && cvd.caveats.length > 0, "cvd_experimental.caveats required");
  assert.equal(typeof cvd.disclaimer, "string", "cvd_experimental.disclaimer required");

  if (expectClinicalStatus) {
    assert.equal(
      cvd.clinical_tabular.status,
      expectClinicalStatus,
      `Expected clinical_tabular.status=${expectClinicalStatus}, got ${cvd.clinical_tabular.status}`,
    );
  }
  if (expectFusionStatus) {
    assert.equal(
      cvd.multimodal_fusion.status,
      expectFusionStatus,
      `Expected multimodal_fusion.status=${expectFusionStatus}, got ${cvd.multimodal_fusion.status}`,
    );
  }

  // Smart Late Fusion math invariant
  if (cvd.multimodal_fusion.status === "CALCULATED") {
    const expectedWeights = {
      CVD: [0.85, 0.15],
      CAD: [0.85, 0.15],
      Stroke: [0.35, 0.65],
    };
    const imgTargets = cvd.image_retfound.targets;
    const clinTargets = cvd.clinical_tabular.targets;
    const fusedTargets = cvd.multimodal_fusion.targets;
    for (const disease of ["CVD", "CAD", "Stroke"]) {
      const [wc, wi] = expectedWeights[disease];
      const ft = fusedTargets[disease];
      assert.ok(ft, `multimodal_fusion.targets.${disease} missing`);
      const expectedScore = wc * clinTargets[disease].score + wi * imgTargets[disease].score;
      assert.ok(
        Math.abs(ft.score - expectedScore) <= 0.002,
        `Fusion ${disease} score ${ft.score} != ${wc}*${clinTargets[disease].score} + ${wi}*${imgTargets[disease].score} (${expectedScore})`,
      );
      assert.ok(ft.score >= 0 && ft.score <= 1, `Fusion ${disease} score out of [0,1]`);
    }
  }

  // Provenance & Manifest
  assert.ok(d.source_image && typeof d.source_image === "object", "source_image required");
  assert.match(d.source_image.sha256, HEX64_RE, "source_image.sha256 must be 64-hex");
  assert.ok(d.source_image.width > 0 && d.source_image.height > 0, "source_image dimensions > 0");
  assert.ok(d.model_manifest && typeof d.model_manifest === "object", "model_manifest required");
  assert.ok(d.visualization_provenance && typeof d.visualization_provenance === "object", "visualization_provenance required");
  if (d.visualization_provenance.gradcam) {
    assert.equal(
      d.visualization_provenance.gradcam.source_image_sha256,
      d.source_image.sha256,
      "gradcam provenance sha256 mismatch",
    );
    assert.ok(
      Array.isArray(d.visualization_provenance.gradcam.crop_box_xyxy) &&
        d.visualization_provenance.gradcam.crop_box_xyxy.length === 4,
      "gradcam crop_box_xyxy must have 4 ints",
    );
  }
  assert.ok(d.model_provenance && typeof d.model_provenance === "object", "model_provenance required");
  assert.equal(typeof d.research_disclaimer, "string", "research_disclaimer required");
  return d;
}

export function validateAnalyzeNdjson(streamRes) {
  assert.equal(streamRes.status, 200, `POST /api/cardio/analyze expected 200, got ${streamRes.status}: ${streamRes.rawText}`);
  const ct = streamRes.headers["content-type"] || "";
  assert.ok(ct.includes("application/x-ndjson"), `Expected application/x-ndjson Content-Type, got "${ct}"`);
  const chunks = streamRes.chunks;
  assert.ok(chunks.length >= 3, `Expected >= 3 NDJSON chunks (local, insights, done), got ${chunks.length}`);
  assert.equal(chunks[0].type, "local", `First chunk must be type="local", got "${chunks[0]?.type}"`);
  assert.equal(chunks[1].type, "insights", `Second chunk must be type="insights", got "${chunks[1]?.type}"`);
  const done = chunks[chunks.length - 1];
  assert.equal(done.type, "done", `Final chunk must be type="done", got "${done?.type}"`);

  const local = chunks[0];
  const insights = chunks[1];
  assert.equal(typeof local.report_id, "string", "local.report_id must be string");
  assert.ok(local.report_id.length > 0, "local.report_id must be non-empty");
  assert.equal(local.risk_percent, null, "local.risk_percent must be null");
  assert.ok(DR_CLASSES.includes(local.diagnosis), `local.diagnosis "${local.diagnosis}" invalid`);
  assert.equal(local.is_valid_retina, true, "local.is_valid_retina must be true");
  assert.ok(Array.isArray(local.gemini_detections), "local.gemini_detections must be array");

  assert.equal(insights.report_id, local.report_id, "insights.report_id must match local.report_id");
  assert.equal(typeof insights.explanation, "string", "insights.explanation must be string");
  assert.equal(typeof insights.cardio_link, "string", "insights.cardio_link must be string");
  assert.equal(typeof insights.advice, "string", "insights.advice must be string");
  assert.equal(typeof insights.is_local_synthesis, "boolean", "insights.is_local_synthesis must be boolean");
  assert.ok(insights.risk_calculations && typeof insights.risk_calculations === "object", "risk_calculations must be object");

  assert.equal(typeof done.reportToken, "string", "done.reportToken must be string");
  assert.ok(done.reportToken.length >= 32, `done.reportToken length ${done.reportToken.length} < 32`);
  assert.equal(done.email_status, undefined, "done.email_status MUST NOT exist");
  for (const ch of chunks) assertNoEmailKeys(ch, `ndjson.${ch.type}`);

  return { local, insights, done };
}

export function validateReport(res, expectedId) {
  assert.equal(res.status, 200, `GET /api/cardio/report/${expectedId} expected 200, got ${res.status}: ${res.text}`);
  const r = res.json;
  assert.ok(r && typeof r === "object", "Report must be JSON object");
  assert.equal(r.id, expectedId, "Report id mismatch");
  assert.equal(r._accessToken, undefined, "_accessToken MUST be stripped from GET /report response");
  assert.equal(r.original_image, null, "original_image must be null");
  assert.equal(r.risk_percent, null, "report.risk_percent must be null");
  assert.ok(DR_CLASSES.includes(r.diagnosis), `Invalid report diagnosis "${r.diagnosis}"`);
  assert.equal(typeof r.explanation, "string", "report.explanation required");
  assert.equal(typeof r.cardio_link, "string", "report.cardio_link required");
  assert.equal(typeof r.advice, "string", "report.advice required");
  assert.equal(typeof r.created_at, "string", "report.created_at required");
  assertNoEmailKeys(r, "report");
  return r;
}

export function validateCouncilSession(res) {
  assert.equal(res.status, 200, `POST /medical-council/deliberate expected 200, got ${res.status}: ${res.text}`);
  const d = res.json;
  assert.ok(d && typeof d === "object", "CouncilSession must be object");
  assert.equal(typeof d.session_id, "string", "session_id required");
  assert.ok(d.case_evidence_summary && typeof d.case_evidence_summary === "object", "case_evidence_summary required");
  assert.ok(d.round_1_assessments && typeof d.round_1_assessments === "object", "round_1_assessments required");
  for (const sp of ["ophthalmologist", "cardiologist", "internist", "pharmacist"]) {
    assert.ok(d.round_1_assessments[sp], `round_1_assessments missing ${sp}`);
  }
  assert.ok(Array.isArray(d.round_2_challenges), "round_2_challenges must be array");
  assert.ok(Array.isArray(d.round_3_reconciliations), "round_3_reconciliations must be array");
  assert.ok(d.round_4_synthesis && typeof d.round_4_synthesis === "object", "round_4_synthesis required");
  assert.equal(typeof d.round_4_synthesis.final_verdict, "string", "final_verdict required");
  assert.ok(Array.isArray(d.round_4_synthesis.consensus_agreements), "consensus_agreements must be array");
  assert.ok(Array.isArray(d.participating_agents) && d.participating_agents.length === 5, "5 participating_agents expected");
  assert.equal(typeof d.disclaimer, "string", "disclaimer required");
  assert.ok(d.execution_telemetry && typeof d.execution_telemetry === "object", "execution_telemetry required");
  assert.equal(d.execution_telemetry.rounds_executed, 4, "rounds_executed must be 4");
  assert.equal(d.execution_telemetry.specialist_passes, 8, "specialist_passes must be 8");
  return d;
}

export function validateAskCouncil(res) {
  assert.equal(res.status, 200, `POST /medical-council/ask expected 200, got ${res.status}: ${res.text}`);
  const d = res.json;
  assert.ok(d && typeof d === "object", "AskCouncilResponse must be object");
  assert.equal(typeof d.question, "string", "question required");
  assert.ok(Array.isArray(d.targeted_specialists) && d.targeted_specialists.length >= 1, "targeted_specialists required");
  assert.ok(Array.isArray(d.specialist_replies) && d.specialist_replies.length >= 1, "specialist_replies required");
  assert.equal(typeof d.supervisor_verdict, "string", "supervisor_verdict required");
  assert.equal(typeof d.limitations, "string", "limitations required");
  return d;
}

export function validateWavBase64(b64, label = "audio_base64") {
  assert.equal(typeof b64, "string", `${label} must be string`);
  const buf = Buffer.from(b64, "base64");
  assert.ok(buf.length >= 44, `${label} WAV too short (${buf.length} bytes)`);
  assert.equal(buf.toString("ascii", 0, 4), "RIFF", `${label} missing RIFF header`);
  assert.equal(buf.toString("ascii", 8, 12), "WAVE", `${label} missing WAVE header`);

  let offset = 12;
  let fmt = null;
  let dataSize = 0;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    if (chunkId === "fmt " && dataStart + 16 <= buf.length) {
      fmt = {
        audioFormat: buf.readUInt16LE(dataStart),
        numChannels: buf.readUInt16LE(dataStart + 2),
        sampleRate: buf.readUInt32LE(dataStart + 4),
        bitsPerSample: buf.readUInt16LE(dataStart + 14),
      };
    } else if (chunkId === "data") {
      dataSize = chunkSize;
    }
    offset = dataStart + chunkSize + (chunkSize % 2);
  }
  assert.ok(fmt, `${label} missing fmt chunk`);
  assert.equal(fmt.audioFormat, 1, `${label} expected PCM audioFormat=1, got ${fmt.audioFormat}`);
  assert.equal(fmt.bitsPerSample, 16, `${label} expected 16-bit PCM, got ${fmt.bitsPerSample}`);
  assert.ok(dataSize > 0, `${label} data chunk empty`);
  return { buf, fmt, dataSize };
}

export function validatePeerReview(res) {
  assert.equal(res.status, 200, `POST /peer-review expected 200, got ${res.status}: ${res.text}`);
  const d = res.json;
  assert.ok(d && Array.isArray(d.discussion) && d.discussion.length >= 1, "discussion array required");
  for (const item of d.discussion) {
    const hasRuntimeShape = typeof item.doctor === "string" && typeof item.message === "string";
    const hasOpenApiShape = typeof item.specialist === "string" && typeof item.opinion === "string";
    assert.ok(
      hasRuntimeShape || hasOpenApiShape,
      `Invalid peer-review discussion item shape: ${JSON.stringify(item)}`,
    );
  }
  return d;
}

export function validateCrossValidation(res) {
  assert.equal(res.status, 200, `POST /cross-validation expected 200, got ${res.status}: ${res.text}`);
  const d = res.json;
  assert.ok(d && typeof d === "object", "CrossValidationResponse must be object");
  assert.equal(typeof d.is_match, "boolean", "is_match must be boolean");
  assert.equal(typeof d.confidence, "number", "confidence must be number");
  assert.ok(d.confidence >= 0 && d.confidence <= 100, "confidence out of [0,100]");
  assert.equal(typeof d.reasoning, "string", "reasoning must be string");
  assert.ok(d.reasoning.length > 0, "reasoning must be non-empty");
  return d;
}
