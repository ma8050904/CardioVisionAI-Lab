import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildCanonicalMedicalEvidence } from "../src/services/canonical-evidence.ts";
import { validateClinicalTextAgainstEvidence } from "../src/services/evidence-validator.ts";
import { verifyRoleClaimSelection, renderVerifiedRoleAssessment } from "../src/services/council-claims.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const base = path.resolve(__dirname, "..");

async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = http.createServer();
    s.listen(0, "127.0.0.1", () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
}

async function waitForHealth(url, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

test("Medical Integrity Recovery: compact AVR payload, retry-insights local routing, and Council AVR + fail-closed validation", async () => {
  const reportsDir = await fs.mkdtemp(path.join(os.tmpdir(), "cardiovision-integrity-"));
  const apiPort = await freePort();
  const mlPort = await freePort();
  const api = `http://127.0.0.1:${apiPort}/api`;
  const encryptionKey = crypto.randomBytes(32).toString("hex");

  const capturedReportPayloads = [];
  const capturedChatPayloads = [];

  const mockMlServer = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;

    if (req.url === "/inference") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          diagnosis: "Normal",
          confidence: 95.8,
          risk_percent: null,
          risk_label: "Unavailable — no validated cardiovascular risk model",
          gradcam_base64: "data:image/jpeg;base64,abc",
          gradcam_status: "ok",
          yolo_status: "ok",
          vessel_base64: "data:image/jpeg;base64,def",
          yolo_base64: "data:image/jpeg;base64,ghi",
          yolo_boxes: [],
          all_probs: { Normal: 0.958, Mild: 0.02, Moderate: 0.01, Severe: 0.007, Proliferative: 0.005 },
          quality: { status: "CHECKED", quality_label: "Good", gradability_tier: "Interpretable", is_acceptable: true, eyeq_shadow_rejected: false },
          segformer_summary: { status: "SEGMENTED", has_lesions: true, lesion_ratio: 0.000347, lesion_pixels: 91, total_pixels: 262144, lesion_classes_present: ["SE"] },
          vascular_biomarkers: {
            vad: 0.19053,
            vld: 0.048,
            fractal_dimension_skeleton: 1.33,
            r_squared: 0.991,
            tortuosity_wmean: 1.085,
            mean_caliber_fov_pct: 0.96,
            trained_vessel_model: true,
            avr: {
              method: "Knudtson Zone B",
              status: "measured",
              avr: 0.6388,
              crae_px: 11.17,
              crve_px: 17.49,
              artery_candidates: 7,
              vein_candidates: 9,
              zone_b_fov_fraction: 1.0,
              arteries: Array.from({ length: 6 }, (_, i) => ({ diameter_px: 11 + i, x: 100 + i, y: 200 + i, transects: 20 })),
              veins: Array.from({ length: 6 }, (_, i) => ({ diameter_px: 17 + i, x: 300 + i, y: 400 + i, transects: 22 })),
              disc: { x: 384, y: 384, diameter_px: 90 },
            },
          },
          cvd_experimental: {
            time_horizon: "None (Retrospective classification)",
            calibrated_clinical_risk: false,
            clinical_inputs: { age: 66, sex: "male" },
            image_retfound: { status: "CALCULATED", targets: { CVD: { score_pct: 41.3 }, CAD: { score_pct: 32.6 }, Stroke: { score_pct: 42.3 } } },
            clinical_tabular: { status: "CALCULATED", targets: { CVD: { score_pct: 51.1 }, CAD: { score_pct: 53.8 }, Stroke: { score_pct: 47.7 } } },
            multimodal_fusion: { status: "CALCULATED", mode: "full", targets: { CVD: { score_pct: 47.6 }, CAD: { score_pct: 36.4 }, Stroke: { score_pct: 16.7 } } },
          },
          model_provenance: { dr_model: "ConvNeXt-Tiny (EyePACS)" },
          source_image: { sha256: "06b1837c76aa3cbe", width: 512, height: 512 },
        }),
      );
      return;
    }

    if (req.url === "/report-stream") {
      const body = JSON.parse(raw);
      if (body.mode === "chat") {
        capturedChatPayloads.push(body);
        // Intentionally inject a 100x lesion error ("three percent") AND "within normal limits" to verify fail-closed Council defense!
        const badChat = JSON.stringify({
          interpretation: "Retinal vessel morphometry values are within normal limits with three percent lesion coverage.",
          observations: ["Vessel parameters are within normal limits.", "Estimated lesion coverage is three percent."],
          limitation: "Missing laboratory panels.",
        });
        res.writeHead(200, { "Content-Type": "application/x-ndjson" });
        res.end(JSON.stringify({ type: "final", text: badChat }) + "\n");
        return;
      }

      capturedReportPayloads.push(body);
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      res.end(
        JSON.stringify({
          type: "final",
          llm_insights: {
            clinical_insight: "Automated retinal screening classified the fundus photograph as Normal with 95.8% confidence. Knudtson Zone B AVR was measured at 0.639.",
            cardio_link: "Retrospective research associations only: integrated fusion CVD 47.6%, CAD 36.4%, Stroke 16.7%.",
            advice: "Arrange an in-person dilated ophthalmic examination.",
            sources: [],
            risk_calculations: {},
            is_local_synthesis: false,
            llm_error: null,
          },
          usage: { prompt_tokens: 787, compaction_level: 0, grammar_mode: "native_json_fsm" },
        }) + "\n",
      );
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => mockMlServer.listen(mlPort, "127.0.0.1", r));

  const child = spawn(process.execPath, ["dist/index.mjs"], {
    cwd: base,
    stdio: "ignore",
    env: {
      ...process.env,
      PORT: String(apiPort),
      ML_SERVICE_URL: `http://127.0.0.1:${mlPort}`,
      ENCRYPTION_KEY: encryptionKey,
      REPORTS_DIR: reportsDir,
      CARDIO_ENABLE_LAN: "0",
      CARDIO_LOCAL_MEDGEMMA: "1",
      RETINASCOPE_SHARED_SECRET: "test-integrity-shared-secret-key",
    },
  });

  try {
    await waitForHealth(`${api}/health/ping`);

    // 1. Analyze -> verify compact payload strips arteries[]/veins[]/disc while preserving AVR 0.639
    const analyzeRes = await fetch(`${api}/cardio/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
      body: JSON.stringify({ image_base64: "mock_base64", lang: "en", age: 66, sex: "male" }),
    });
    assert.equal(analyzeRes.status, 200);
    const chunks = (await analyzeRes.text()).trim().split("\n").map((l) => JSON.parse(l));
    const localChunk = chunks.find((c) => c.type === "local");
    const insightsChunk = chunks.find((c) => c.type === "insights");
    const doneChunk = chunks.find((c) => c.type === "done");

    assert.equal(capturedReportPayloads.length, 1);
    const sent = capturedReportPayloads[0];
    assert.equal(sent.lang, "en");
    assert.equal(sent.vascular_biomarkers.avr.avr, 0.639);
    assert.equal(sent.vascular_biomarkers.avr.status, "measured");
    assert.equal(sent.vascular_biomarkers.avr.arteries, undefined, "arteries[] coordinate array must be stripped (DEF-001)");
    assert.equal(sent.vascular_biomarkers.avr.veins, undefined, "veins[] coordinate array must be stripped (DEF-001)");
    assert.equal(sent.vascular_biomarkers.avr.disc, undefined, "disc geometry must be stripped (DEF-001)");
    assert.ok(localChunk.canonical_evidence?.canonical_hash, "local chunk must carry canonical_evidence");
    assert.ok(localChunk.created_at, "local chunk must carry persisted created_at timestamp (DEF-010)");
    assert.equal(insightsChunk.is_local_synthesis, false);

    // 2. DEF-009: /cardio/retry-insights MUST route through local MedGemma (/report-stream) in English
    const retryRes = await fetch(`${api}/cardio/retry-insights`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report_id: localChunk.report_id, token: doneChunk.reportToken }),
    });
    assert.equal(retryRes.status, 200);
    const retryJson = await retryRes.json();
    assert.equal(retryJson.success, true);
    assert.equal(retryJson.report.lang, "en");
    assert.equal(capturedReportPayloads.length, 2, "/cardio/retry-insights must call local MedGemma /report-stream (DEF-009)");

    // 3. DEF-006 & DEF-007: Medical Council must send measured AVR 0.639 (NOT "AVR not assessed") AND reject 100x lesion + normal-range hallucinations!
    const callCouncil = (endpoint, body) => fetch(`${api}/cardio/medical-council/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    for (const endpoint of ["deliberate", "ask"]) {
      const denied = await callCouncil(endpoint, {
        report_id: localChunk.report_id,
        token: "0".repeat(32),
        question: "What was measured?",
      });
      assert.equal(denied.status, 403);
    }
    assert.equal(capturedChatPayloads.length, 0);
    const councilRes = await callCouncil("deliberate", {
      report_id: localChunk.report_id,
      token: doneChunk.reportToken,
      evidence: { diagnosis: "Proliferative", confidence: 100 },
    });
    assert.equal(councilRes.status, 200);
    const council = await councilRes.json();
    assert.equal(council.report_id, localChunk.report_id);
    assert.equal(council.canonical_evidence_hash, localChunk.canonical_evidence.canonical_hash);
    assert.equal(council.is_simulated_ai_council, true);
    assert.ok(capturedChatPayloads.length > 0);
    assert.ok(capturedChatPayloads[0].prompt.includes("0.639"), "Council evidence must include measured AVR 0.639 (DEF-006)");
    assert.ok(!capturedChatPayloads[0].prompt.includes("AVR not assessed"), "Hardcoded 'AVR not assessed' must be removed (DEF-006)");
    // Because mock chat returned "within normal limits" and "three percent" (100x error), validator MUST reject every unsafe pass and replace with evidence-grounded fallback!
    assert.equal(council.fallback_used, true);
    assert.ok(council.validation_audit.violations_caught.length >= 5);
    const serializedCouncil = JSON.stringify(council.round_4_synthesis);
    assert.ok(!serializedCouncil.toLowerCase().includes("within normal limits"), "Unvalidated normal-range claim must never reach CMO verdict (DEF-007)");
    assert.ok(!serializedCouncil.toLowerCase().includes("three percent"), "Unvalidated 100x lesion error must never reach CMO verdict (DEF-007)");
    assert.ok(serializedCouncil.includes("0.639"), "CMO synthesis must preserve measured AVR 0.639");
    const ask = await callCouncil("ask", {
      report_id: localChunk.report_id,
      token: doneChunk.reportToken,
      question: "What eye vessel evidence is available?",
      evidence: { diagnosis: "Proliferative", confidence: 100 },
    });
    assert.equal(ask.status, 200);
    const answer = await ask.json();
    assert.equal(answer.report_id, localChunk.report_id);
    assert.match(answer.supervisor_verdict, /0\.639/);
    assert.doesNotMatch(answer.supervisor_verdict, /Proliferative/);
  } finally {
    child.kill("SIGTERM");
    mockMlServer.close();
    await fs.rm(reportsDir, { recursive: true, force: true });
  }
});

test("Structural Claim-Level Grounding & C05 Disease-Exclusion Regression (DEF-004 & DEF-007)", () => {
  const measuredEv = buildCanonicalMedicalEvidence({
    diagnosis: "Normal",
    confidence: 92.0,
    quality: { quality_label: "Good", eyeq_shadow_rejected: false },
    segformer_summary: { lesion_ratio: 0.0003, lesion_classes_present: ["SE"] },
    vascular_biomarkers: {
      trained_vessel_model: true,
      vad: 0.1737,
      fractal_dimension_skeleton: 1.307,
      tortuosity_wmean: 1.1365,
      mean_caliber_fov_pct: 0.93,
      avr: { status: "measured", avr: 0.899, crae_px: 8.19, crve_px: 9.11, artery_candidates: 9, vein_candidates: 6, zone_b_fov_fraction: 1.0 },
    },
    cvd_experimental: {
      image_retfound: { status: "CALCULATED", targets: { CVD: { score_pct: 40.9 }, CAD: { score_pct: 46.7 }, Stroke: { score_pct: 37.6 } } },
      multimodal_fusion: { status: "CALCULATED", mode: "no_demographics", targets: { CVD: { score_pct: 35.8 }, CAD: { score_pct: 22.3 }, Stroke: { score_pct: 18.3 } } },
    },
  });

  // Exact C05 regression + adversarial paraphrases must be rejected
  for (const unsafe of [
    "Automated screening observations indicate the absence of acute ocular pathology requiring dilated ophthalmic confirmation.",
    "The fundus is free of ocular pathology.",
    "Automated analysis rules out diabetic retinopathy.",
    "Retinal vessels show unremarkable vasculature.",
  ]) {
    const chk = validateClinicalTextAgainstEvidence(measuredEv, unsafe);
    assert.equal(chk.valid, false, `Must reject unsafe claim: ${unsafe}`);
  }

  // Council structural claim grounding rejects false preconditions
  const badCardio = verifyRoleClaimSelection("cardiologist", measuredEv, {
    claim_ids: ["CARD_RETFOUND_BRANCH", "CARD_DEMO_BRANCH", "CARD_NO_PROSPECTIVE_RISK"],
    limitation_id: "LIM_RETROSPECTIVE_CVD",
  });
  assert.equal(badCardio.valid, false);
  assert.ok(badCardio.violations.some((v) => v.includes("CARD_DEMO_BRANCH")));

  const abstainedEv = buildCanonicalMedicalEvidence({
    diagnosis: "Normal",
    confidence: 73.4,
    vascular_biomarkers: {
      trained_vessel_model: true,
      avr: { status: "insufficient_zone_b_coverage", avr: null, zone_b_fov_fraction: 0.657 },
    },
  });
  const badAvr = verifyRoleClaimSelection("ophthalmologist", abstainedEv, {
    claim_ids: ["RET_DR_NORMAL", "RET_AVR_MEASURED"],
    limitation_id: "LIM_AVR_ABSTAINED",
  });
  assert.equal(badAvr.valid, false);
  assert.ok(badAvr.violations.some((v) => v.includes("RET_AVR_MEASURED")));

  // Valid structural selection renders exact verified figures with zero prose violations
  const goodRet = verifyRoleClaimSelection("ophthalmologist", measuredEv, {
    claim_ids: ["RET_DR_NORMAL", "RET_SEG_POS", "RET_AVR_MEASURED"],
    limitation_id: "LIM_NO_VASC_REF",
  });
  assert.equal(goodRet.valid, true);
  const rendered = renderVerifiedRoleAssessment("ophthalmologist", measuredEv, goodRet.claim_ids, goodRet.limitation_id);
  assert.ok(rendered.interpretation.includes("0.899"));
  assert.ok(rendered.interpretation.includes("0.03%"));
  assert.equal(validateClinicalTextAgainstEvidence(measuredEv, `${rendered.interpretation} ${rendered.limitation}`).valid, true);
});
