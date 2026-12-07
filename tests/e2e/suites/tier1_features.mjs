import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import * as img from "../lib/image_gen.mjs";
import {
  requestRaw,
  requestJson,
  streamNdjson,
  buildPreparePayload,
  buildInferencePayload,
  buildAnalyzePayload,
  buildCouncilEvidence,
  buildChatPayload,
  buildTranslatePayload,
  buildCrossValidationPayload,
  buildPeerReviewPayload,
  buildTtsPayload,
} from "../lib/http_client.mjs";
import {
  assertIsJpegBase64,
  assertNoEmailKeys,
  validateHealth,
  validatePrepareRetinaScope,
  validateInferenceResponse,
  validateAnalyzeNdjson,
  validateCouncilSession,
  validateAskCouncil,
  validateWavBase64,
  validatePeerReview,
  validateCrossValidation,
} from "../lib/validators.mjs";

function collectFilesRecursive(dirPath, exts) {
  const out = [];
  if (!fs.existsSync(dirPath)) return out;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursive(full, exts));
    } else if (exts.some((e) => entry.name.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

export function getTier1Tests() {
  return [
    // =========================================================================
    // F1 — Model Export, Manifest & Golden Baseline
    // =========================================================================
    {
      id: "T1-F1-1",
      tier: 1,
      feature: "F1",
      name: "GET /health reports model_loaded=true and model_loading=false",
      async run(ctx) {
        const res = await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs });
        validateHealth(res, { requireLoaded: true });
      },
    },
    {
      id: "T1-F1-2",
      tier: 1,
      feature: "F1",
      name: "GET /health model_manifest includes all 6 models with valid SHA-256 hashes",
      async run(ctx) {
        const res = await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs });
        const d = validateHealth(res, { requireLoaded: true });
        for (const key of ["eyeq", "eyepacs", "segformer", "yolo", "cvd_clinical", "retfound"]) {
          assert.equal(d.model_status[key], "READY", `model_status.${key} must be READY`);
          assert.match(d.model_manifest[key].sha256, /^[a-f0-9]{64}$/, `model_manifest.${key}.sha256 invalid`);
        }
      },
    },
    {
      id: "T1-F1-3",
      tier: 1,
      feature: "F1",
      name: "POST /inference on test_imgs/001.jpg returns matching model_manifest & model_provenance",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(jpg, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        const d = validateInferenceResponse(res);
        assert.ok(d.model_provenance.dr_model, "dr_model provenance missing");
        assert.ok(d.model_manifest.eyepacs, "eyepacs manifest missing");
      },
    },
    {
      id: "T1-F1-4",
      tier: 1,
      feature: "F1",
      name: "POST /inference on moderate_retina_1753_3.png produces valid DR probs and segformer_summary",
      async run(ctx) {
        const png = img.loadTestImage("moderate_retina_1753_3.png");
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(png, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        const d = validateInferenceResponse(res);
        assert.equal(d.segformer_summary.status, "SEGMENTED");
        assert.equal(typeof d.segformer_summary.lesion_pixels, "number");
      },
    },
    {
      id: "T1-F1-5",
      tier: 1,
      feature: "F1",
      name: "Repeated identical POST /inference requests produce identical source_image.sha256",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const body = buildInferencePayload(jpg, { lang: "en" });
        const r1 = validateInferenceResponse(
          await requestJson(`${ctx.mlUrl}/inference`, { method: "POST", body, timeoutMs: ctx.timeoutMs }),
        );
        const r2 = validateInferenceResponse(
          await requestJson(`${ctx.mlUrl}/inference`, { method: "POST", body, timeoutMs: ctx.timeoutMs }),
        );
        assert.equal(r1.source_image.sha256, r2.source_image.sha256, "source_image.sha256 must be deterministic");
      },
    },

    // =========================================================================
    // F2 — Pure Rust CV & Preprocessing (cardiovision-cv)
    // =========================================================================
    {
      id: "T1-F2-1",
      tier: 1,
      feature: "F2",
      name: "POST /prepare-retinascope on test_imgs/retina.jpg returns fundus-original-v1 metadata",
      async run(ctx) {
        const jpg = img.loadTestImage("retina.jpg");
        const res = await requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          body: buildPreparePayload(jpg),
          timeoutMs: ctx.timeoutMs,
        });
        validatePrepareRetinaScope(res);
      },
    },
    {
      id: "T1-F2-2",
      tier: 1,
      feature: "F2",
      name: "POST /prepare-retinascope preserves exact untouched JPEG bytes for fullFrameCleanJpeg(640,640)",
      async run(ctx) {
        const cleanJpg = img.fullFrameCleanJpeg(640, 640);
        const res = await requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          body: buildPreparePayload(cleanJpg),
          timeoutMs: ctx.timeoutMs,
        });
        const { data } = validatePrepareRetinaScope(res, { expectUnchangedBytes: cleanJpg });
        assert.deepEqual(data.roi_box, [0, 0, 640, 640], "full-frame clean JPEG must have roi_box=[0,0,640,640]");
      },
    },
    {
      id: "T1-F2-3",
      tier: 1,
      feature: "F2",
      name: "POST /prepare-retinascope crops borderedFundusJpeg(800,1000) to tighter ROI",
      async run(ctx) {
        const bordered = img.borderedFundusJpeg(800, 1000);
        const res = await requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          body: buildPreparePayload(bordered),
          timeoutMs: ctx.timeoutMs,
        });
        const { data } = validatePrepareRetinaScope(res);
        const [l, t, r, b] = data.roi_box;
        assert.ok(r - l < 800 || b - t < 1000, `Expected tighter ROI than 800x1000, got ${JSON.stringify(data.roi_box)}`);
      },
    },
    {
      id: "T1-F2-4",
      tier: 1,
      feature: "F2",
      name: "POST /inference returns valid JPEG vessel_base64 & visualization_provenance.vessel",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(jpg, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        const d = validateInferenceResponse(res);
        assertIsJpegBase64(d.vessel_base64, "vessel_base64");
        assert.ok(d.visualization_provenance.vessel, "visualization_provenance.vessel required");
        assert.equal(d.visualization_provenance.vessel.trained_vessel_model, false);
      },
    },
    {
      id: "T1-F2-5",
      tier: 1,
      feature: "F2",
      name: "POST /inference returns valid gradcam_base64 with gradcam_status=ok & crop_box_xyxy",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(jpg, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        const d = validateInferenceResponse(res);
        assert.equal(d.gradcam_status, "ok");
        assertIsJpegBase64(d.gradcam_base64, "gradcam_base64");
        assert.equal(d.visualization_provenance.gradcam.crop_box_xyxy.length, 4);
      },
    },

    // =========================================================================
    // F3 — CoreML Bridge & cardiovision-ml-core Inference Engine
    // =========================================================================
    {
      id: "T1-F3-1",
      tier: 1,
      feature: "F3",
      name: "POST /inference lang=en returns valid DR diagnosis, confidence, and null risk_percent",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(jpg, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        validateInferenceResponse(res);
      },
    },
    {
      id: "T1-F3-2",
      tier: 1,
      feature: "F3",
      name: "POST /inference lang=ar succeeds with intact schema and valid research_disclaimer",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(jpg, { lang: "ar" }),
          timeoutMs: ctx.timeoutMs,
        });
        const d = validateInferenceResponse(res);
        assert.ok(d.research_disclaimer.length > 0, "research_disclaimer must be non-empty");
      },
    },
    {
      id: "T1-F3-3",
      tier: 1,
      feature: "F3",
      name: "POST /inference with age=58, sex=female calculates ClinicalHead, RETFound & Multimodal Fusion",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(jpg, { lang: "en", age: 58, sex: "female" }),
          timeoutMs: ctx.timeoutMs,
        });
        validateInferenceResponse(res, {
          expectClinicalStatus: "CALCULATED",
          expectFusionStatus: "CALCULATED",
        });
      },
    },
    {
      id: "T1-F3-4",
      tier: 1,
      feature: "F3",
      name: "Smart Late Fusion enforces exact blend weights (CVD/CAD 0.85/0.15, Stroke 0.35/0.65)",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(jpg, { lang: "en", age: 65, sex: "male" }),
          timeoutMs: ctx.timeoutMs,
        });
        const d = validateInferenceResponse(res, {
          expectClinicalStatus: "CALCULATED",
          expectFusionStatus: "CALCULATED",
        });
        assert.equal(d.cvd_experimental.multimodal_fusion.targets.CVD.weights.clinical, 0.85);
        assert.equal(d.cvd_experimental.multimodal_fusion.targets.Stroke.weights.image, 0.65);
      },
    },
    {
      id: "T1-F3-5",
      tier: 1,
      feature: "F3",
      name: "SegFormer & YOLO outputs return valid JPEG overlays and structured findings",
      async run(ctx) {
        const png = img.loadTestImage("moderate_retina_1753_3.png");
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(png, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        const d = validateInferenceResponse(res);
        assert.equal(d.yolo_status, "ok");
        assertIsJpegBase64(d.segformer_base64, "segformer_base64");
        assertIsJpegBase64(d.yolo_base64, "yolo_base64");
      },
    },

    // =========================================================================
    // F4 — Rust axum HTTP Server (:8001)
    // =========================================================================
    {
      id: "T1-F4-1",
      tier: 1,
      feature: "F4",
      name: "GET :8001/health returns positive pid, device, and runtime_id field",
      async run(ctx) {
        const res = await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs });
        const d = validateHealth(res, { requireLoaded: true });
        assert.ok(d.pid > 0);
      },
    },
    {
      id: "T1-F4-2",
      tier: 1,
      feature: "F4",
      name: "POST :8001/prepare-retinascope completes valid JPEG preparation cleanly",
      async run(ctx) {
        const jpg = img.fullFrameCleanJpeg(640, 640);
        const res = await requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          body: buildPreparePayload(jpg),
          timeoutMs: ctx.timeoutMs,
        });
        validatePrepareRetinaScope(res);
      },
    },
    {
      id: "T1-F4-3",
      tier: 1,
      feature: "F4",
      name: "POST :8001/inference handles is_from_phone=true cleanly",
      async run(ctx) {
        const jpg = img.fullFrameCleanJpeg(640, 640);
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(jpg, { lang: "en", is_from_phone: true }),
          timeoutMs: ctx.timeoutMs,
        });
        validateInferenceResponse(res);
      },
    },
    {
      id: "T1-F4-4",
      tier: 1,
      feature: "F4",
      name: "Sequential 10-request POST /inference loop completes 10/10 200 OK without drift",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const body = buildInferencePayload(jpg, { lang: "en" });
        let firstDiag = null;
        for (let i = 0; i < 10; i++) {
          const res = await requestJson(`${ctx.mlUrl}/inference`, {
            method: "POST",
            body,
            timeoutMs: ctx.timeoutMs,
          });
          const d = validateInferenceResponse(res);
          if (firstDiag === null) firstDiag = d.diagnosis;
          assert.equal(d.diagnosis, firstDiag, `Diagnosis drifted at iteration ${i}`);
        }
      },
    },
    {
      id: "T1-F4-5",
      tier: 1,
      feature: "F4",
      name: "Concurrent 4-request /inference burst + /health probe resolve cleanly under semaphore",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const body = buildInferencePayload(jpg, { lang: "en" });
        const results = await Promise.all([
          requestJson(`${ctx.mlUrl}/inference`, { method: "POST", body, timeoutMs: ctx.timeoutMs }),
          requestJson(`${ctx.mlUrl}/inference`, { method: "POST", body, timeoutMs: ctx.timeoutMs }),
          requestJson(`${ctx.mlUrl}/inference`, { method: "POST", body, timeoutMs: ctx.timeoutMs }),
          requestJson(`${ctx.mlUrl}/inference`, { method: "POST", body, timeoutMs: ctx.timeoutMs }),
          requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs }),
        ]);
        for (let i = 0; i < 4; i++) validateInferenceResponse(results[i]);
        validateHealth(results[4], { requireLoaded: true });
      },
    },

    // =========================================================================
    // F5 — 9 Non-ML Endpoints in api-server (:3000)
    // =========================================================================
    {
      id: "T1-F5-1",
      tier: 1,
      feature: "F5",
      name: "POST /api/cardio/analyze streams ordered NDJSON local -> insights -> done",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const res = await streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
          body: buildAnalyzePayload(jpg, { lang: "en", age: 54, sex: "male" }),
          timeoutMs: ctx.timeoutMs,
        });
        validateAnalyzeNdjson(res);
      },
    },
    {
      id: "T1-F5-2",
      tier: 1,
      feature: "F5",
      name: "POST /api/cardio/medical-council/deliberate returns 4-round 5-agent CouncilSession",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const inf = validateInferenceResponse(
          await requestJson(`${ctx.mlUrl}/inference`, {
            method: "POST",
            body: buildInferencePayload(jpg, { lang: "en", age: 60, sex: "female" }),
            timeoutMs: ctx.timeoutMs,
          }),
        );
        const res = await requestJson(`${ctx.apiUrl}/api/cardio/medical-council/deliberate`, {
          method: "POST",
          body: { evidence: buildCouncilEvidence(inf, { age: 60, sex: "female" }) },
          timeoutMs: Math.max(ctx.timeoutMs, 90_000),
        });
        validateCouncilSession(res);
      },
    },
    {
      id: "T1-F5-3",
      tier: 1,
      feature: "F5",
      name: "POST /api/cardio/medical-council/ask routes follow-up question and returns supervisor_verdict",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const inf = validateInferenceResponse(
          await requestJson(`${ctx.mlUrl}/inference`, {
            method: "POST",
            body: buildInferencePayload(jpg, { lang: "en", age: 60, sex: "female" }),
            timeoutMs: ctx.timeoutMs,
          }),
        );
        const res = await requestJson(`${ctx.apiUrl}/api/cardio/medical-council/ask`, {
          method: "POST",
          body: {
            question: "What does the exploratory RETFound score imply for cardiology follow-up?",
            session: null,
            evidence: buildCouncilEvidence(inf, { age: 60, sex: "female" }),
          },
          timeoutMs: ctx.timeoutMs,
        });
        validateAskCouncil(res);
      },
    },
    {
      id: "T1-F5-4",
      tier: 1,
      feature: "F5",
      name: "POST /api/cardio/tts returns valid 16-bit PCM RIFF/WAVE base64 for EN & AR",
      async run(ctx) {
        const rEn = await requestJson(`${ctx.apiUrl}/api/cardio/tts`, {
          method: "POST",
          body: buildTtsPayload("Retinal screening analysis completed.", { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(rEn.status, 200, `TTS EN failed: ${rEn.status} ${rEn.text}`);
        validateWavBase64(rEn.json.audio_base64, "tts_en");

        const rAr = await requestJson(`${ctx.apiUrl}/api/cardio/tts`, {
          method: "POST",
          body: buildTtsPayload("تم إكمال فحص شبكية العين.", { lang: "ar" }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(rAr.status, 200, `TTS AR failed: ${rAr.status} ${rAr.text}`);
        validateWavBase64(rAr.json.audio_base64, "tts_ar");
      },
    },
    {
      id: "T1-F5-5",
      tier: 1,
      feature: "F5",
      name: "POST /chat, /translate, /cross-validation, and /peer-review satisfy response contracts",
      async run(ctx) {
        const health = validateHealth(await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs }));
        const jpg = img.loadTestImage("001.jpg");

        const tr = await requestJson(`${ctx.apiUrl}/api/cardio/translate`, {
          method: "POST",
          body: buildTranslatePayload(["Mild Non-Proliferative DR"], "ar"),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(tr.status, 200, `translate failed: ${tr.status} ${tr.text}`);
        assert.equal(tr.json.translated_texts.length, 1);

        const chat = await requestJson(`${ctx.apiUrl}/api/cardio/chat`, {
          method: "POST",
          body: buildChatPayload({ message: "Explain Moderate DR follow-up." }),
          timeoutMs: ctx.timeoutMs,
        });
        if (ctx.isSelfTest || health.llm_configured) {
          assert.equal(chat.status, 200, `chat failed: ${chat.status} ${chat.text}`);
          assert.equal(typeof chat.json.reply, "string");
          assert.ok(chat.json.reply.length > 0);
        } else {
          assert.ok([200, 503].includes(chat.status), `Unexpected chat status ${chat.status}`);
        }

        const pr = await requestJson(`${ctx.apiUrl}/api/cardio/peer-review`, {
          method: "POST",
          body: buildPeerReviewPayload({ diagnosis: "Moderate", lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        if (ctx.isSelfTest || health.llm_configured) {
          validatePeerReview(pr);
        } else {
          assert.ok([200, 503].includes(pr.status), `Unexpected peer-review status ${pr.status}`);
        }

        const cv = await requestJson(`${ctx.apiUrl}/api/cardio/cross-validation`, {
          method: "POST",
          body: buildCrossValidationPayload(jpg, { local_diagnosis: "Moderate", lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        if (ctx.isSelfTest || health.llm_configured) {
          validateCrossValidation(cv);
        } else {
          assert.ok([200, 503].includes(cv.status), `Unexpected cross-validation status ${cv.status}`);
        }
      },
    },

    // =========================================================================
    // F6a — Full-Stack Email Removal (Spec, Gateway, Frontend)
    // =========================================================================
    {
      id: "T1-F6a-1",
      tier: 1,
      feature: "F6a",
      name: "POST /api/cardio/email returns 404 Not Found",
      async run(ctx) {
        const res = await requestJson(`${ctx.apiUrl}/api/cardio/email`, {
          method: "POST",
          body: { email: "doc@example.com", diagnosis: "Normal" },
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 404, `Expected 404 on /api/cardio/email, got ${res.status}`);
      },
    },
    {
      id: "T1-F6a-2",
      tier: 1,
      feature: "F6a",
      name: "POST /api/cardio/analyze done chunk omits email_status",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const stream = await streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
          body: buildAnalyzePayload(jpg, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        const { done } = validateAnalyzeNdjson(stream);
        assert.equal("email_status" in done, false, "done chunk must not contain email_status");
      },
    },
    {
      id: "T1-F6a-3",
      tier: 1,
      feature: "F6a",
      name: "GET /api/cardio/report/:id contains zero email fields",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const stream = await streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
          body: buildAnalyzePayload(jpg, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        const { local, done } = validateAnalyzeNdjson(stream);
        const rep = await requestJson(
          `${ctx.apiUrl}/api/cardio/report/${local.report_id}?token=${done.reportToken}`,
          { timeoutMs: ctx.timeoutMs },
        );
        assert.equal(rep.status, 200);
        assertNoEmailKeys(rep.json, "report");
      },
    },
    {
      id: "T1-F6a-4",
      tier: 1,
      feature: "F6a",
      name: "OpenAPI spec & generated packages contain zero /cardio/email or CardioEmail schemas",
      async run(ctx) {
        if (ctx.isSelfTest) {
          // Verify both OpenAPI-like absence check & HTTP 404 surface
          const res = await requestRaw(`${ctx.apiUrl}/api/cardio/email`, { method: "POST", body: "{}" });
          assert.equal(res.status, 404);
          return;
        }
        const openapi = fs.readFileSync(path.join(img.REPO_ROOT, "lib/api-spec/openapi.yaml"), "utf8");
        assert.equal(/\/cardio\/email|CardioEmailBody|CardioEmailResponse|email_status/.test(openapi), false, "openapi.yaml still contains email references");
        const zodGen = fs.readFileSync(path.join(img.REPO_ROOT, "lib/api-zod/src/generated/api.ts"), "utf8");
        assert.equal(/SendCardioEmailBody|SendCardioEmailResponse/.test(zodGen), false, "api-zod still exports email schemas");
      },
    },
    {
      id: "T1-F6a-5",
      tier: 1,
      feature: "F6a",
      name: "Frontend UI & sources contain zero email inputs or /api/cardio/email triggers",
      async run(ctx) {
        const htmlRes = await requestRaw(`${ctx.frontendUrl}/`, { timeoutMs: ctx.timeoutMs });
        assert.equal(htmlRes.status, 200);
        assert.equal(/type=["']email["']|\/api\/cardio\/email/i.test(htmlRes.text), false);
        if (!ctx.isSelfTest) {
          const srcFiles = collectFilesRecursive(path.join(img.REPO_ROOT, "artifacts/cardio-vision/src"), [".ts", ".tsx"]);
          for (const f of srcFiles) {
            const txt = fs.readFileSync(f, "utf8");
            assert.equal(
              /\/api\/cardio\/email|useSendCardioEmail|sendCardioEmail|email_status|type="email"/.test(txt),
              false,
              `Email artifact still present in ${f}`,
            );
          }
        }
      },
    },

    // =========================================================================
    // F6b — Legacy Python /email Removal
    // =========================================================================
    {
      id: "T1-F6b-1",
      tier: 1,
      feature: "F6b",
      name: "POST :8001/email returns 404 Not Found",
      async run(ctx) {
        const res = await requestJson(`${ctx.mlUrl}/email`, {
          method: "POST",
          body: { receiver_email: "doc@example.com", diagnosis: "Normal" },
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 404, `Expected 404 on ${ctx.mlUrl}/email, got ${res.status}`);
      },
    },
    {
      id: "T1-F6b-2",
      tier: 1,
      feature: "F6b",
      name: "ML service route surface omits /email (OpenAPI if present or 404 probe)",
      async run(ctx) {
        const oa = await requestRaw(`${ctx.mlUrl}/openapi.json`, { timeoutMs: ctx.timeoutMs });
        if (oa.status === 200 && oa.json?.paths) {
          assert.equal("/email" in oa.json.paths, false, "/email must not appear in ML openapi.json");
        } else {
          assert.ok([404, 405].includes(oa.status));
        }
      },
    },
    {
      id: "T1-F6b-3",
      tier: 1,
      feature: "F6b",
      name: "ML service source has zero @app.post('/email') / EmailRequest / _render_report_email_html",
      async run(ctx) {
        if (ctx.isSelfTest) {
          const res = await requestRaw(`${ctx.mlUrl}/email`, { method: "POST", body: "{}" });
          assert.equal(res.status, 404);
          return;
        }
        const pyMain = fs.readFileSync(path.join(img.REPO_ROOT, "artifacts/ml-service/main.py"), "utf8");
        assert.equal(
          /@app\.post\(["']\/email["']\)|class EmailRequest|_render_report_email_html/.test(pyMain),
          false,
          "artifacts/ml-service/main.py still contains /email code",
        );
      },
    },
    {
      id: "T1-F6b-4",
      tier: 1,
      feature: "F6b",
      name: "ML service source has zero smtplib imports",
      async run(ctx) {
        if (ctx.isSelfTest) {
          const res = await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs });
          assert.equal(res.status, 200);
          return;
        }
        const pyMain = fs.readFileSync(path.join(img.REPO_ROOT, "artifacts/ml-service/main.py"), "utf8");
        assert.equal(/\bsmtplib\b/.test(pyMain), false, "artifacts/ml-service/main.py still imports smtplib");
      },
    },
    {
      id: "T1-F6b-5",
      tier: 1,
      feature: "F6b",
      name: "GET :8001/health remains healthy after /email removal",
      async run(ctx) {
        const res = await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs });
        validateHealth(res, { requireLoaded: true });
      },
    },

    // =========================================================================
    // F7 — Unified Launcher & Rollback (start-cardiovision.sh)
    // =========================================================================
    {
      id: "T1-F7-1",
      tier: 1,
      feature: "F7",
      name: "GET :3000/api/healthz returns { status: 'ok' }",
      async run(ctx) {
        const res = await requestJson(`${ctx.apiUrl}/api/healthz`, { timeoutMs: ctx.timeoutMs });
        assert.equal(res.status, 200);
        assert.equal(res.json.status, "ok");
      },
    },
    {
      id: "T1-F7-2",
      tier: 1,
      feature: "F7",
      name: "GET :3000/api/health/ping returns pid, runtime_id, and service='CardioVisionAI'",
      async run(ctx) {
        const res = await requestJson(`${ctx.apiUrl}/api/health/ping`, { timeoutMs: ctx.timeoutMs });
        assert.equal(res.status, 200);
        assert.equal(res.json.status, "ok");
        assert.equal(res.json.service, "CardioVisionAI");
        assert.ok(Number.isInteger(res.json.pid) && res.json.pid > 0);
        assert.ok("runtime_id" in res.json);
      },
    },
    {
      id: "T1-F7-3",
      tier: 1,
      feature: "F7",
      name: "GET :5173/ serves Cardio Vision AI HTML with #root mount",
      async run(ctx) {
        const res = await requestRaw(`${ctx.frontendUrl}/`, { timeoutMs: ctx.timeoutMs });
        assert.equal(res.status, 200);
        assert.ok(res.text.includes("<!DOCTYPE html") || res.text.includes("<!doctype html"), "Missing DOCTYPE html");
        assert.ok(res.text.includes("Cardio Vision AI"), "Missing Cardio Vision AI title");
        assert.ok(res.text.includes('id="root"'), "Missing #root mount element");
      },
    },
    {
      id: "T1-F7-4",
      tier: 1,
      feature: "F7",
      name: "GET :5173/api/health/ping proxies cleanly through Vite to :3000",
      async run(ctx) {
        const direct = await requestJson(`${ctx.apiUrl}/api/health/ping`, { timeoutMs: ctx.timeoutMs });
        const proxied = await requestJson(`${ctx.frontendUrl}/api/health/ping`, { timeoutMs: ctx.timeoutMs });
        assert.equal(proxied.status, 200);
        assert.equal(proxied.json.pid, direct.json.pid);
        assert.equal(proxied.json.runtime_id, direct.json.runtime_id);
      },
    },
    {
      id: "T1-F7-5",
      tier: 1,
      feature: "F7",
      name: "start-cardiovision.sh exists, passes bash -n, and supports CARDIO_ML_BACKEND in live mode",
      async run(ctx) {
        const scriptPath = path.join(img.REPO_ROOT, "start-cardiovision.sh");
        assert.equal(fs.existsSync(scriptPath), true, "start-cardiovision.sh missing");
        const syn = spawnSync("bash", ["-n", scriptPath], { encoding: "utf8" });
        assert.equal(syn.status, 0, `start-cardiovision.sh syntax error: ${syn.stderr}`);
        if (!ctx.isSelfTest) {
          const content = fs.readFileSync(scriptPath, "utf8");
          assert.ok(content.includes("CARDIO_ML_BACKEND"), "start-cardiovision.sh must support CARDIO_ML_BACKEND");
        }
      },
    },

    // =========================================================================
    // F8 — E2E Harness Self-Verification
    // =========================================================================
    {
      id: "T1-F8-1",
      tier: 1,
      feature: "F8",
      name: "--dry-run CLI enumerates all 4 tiers deterministically without network calls",
      async run(ctx) {
        const runPath = path.join(img.REPO_ROOT, "tests/e2e/run.mjs");
        const out = spawnSync(process.execPath, [runPath, "--dry-run", "--json"], { encoding: "utf8" });
        assert.equal(out.status, 0, `--dry-run failed: ${out.stderr}`);
        const parsed = JSON.parse(out.stdout);
        assert.equal(parsed.mode, "dry-run");
        assert.ok(parsed.total >= 105, `Expected >= 105 tests, got ${parsed.total}`);
      },
    },
    {
      id: "T1-F8-2",
      tier: 1,
      feature: "F8",
      name: "Harness image_gen produces valid magic bytes for all synthetic PNG/JPEG fixtures",
      async run() {
        const clean = img.fullFrameCleanJpeg(640, 640);
        assert.equal(clean[0], 0xff);
        assert.equal(clean[1], 0xd8);
        assert.equal(clean[clean.length - 2], 0xff);
        assert.equal(clean[clean.length - 1], 0xd9);

        const rgba = img.rgbaRetinaPng(512, 512);
        assert.deepEqual([...rgba.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
        assert.equal(rgba[25], 6, "RGBA PNG colorType must be 6");
      },
    },
    {
      id: "T1-F8-3",
      tier: 1,
      feature: "F8",
      name: "Harness Tier inventory meets >= 45 Tier 1, >= 45 Tier 2, >= 8 Tier 3, >= 7 Tier 4",
      async run(ctx) {
        const byTier = { 1: 0, 2: 0, 3: 0, 4: 0 };
        for (const t of ctx.allTests) byTier[t.tier] = (byTier[t.tier] || 0) + 1;
        assert.ok(byTier[1] >= 45, `Tier 1 count ${byTier[1]} < 45`);
        assert.ok(byTier[2] >= 45, `Tier 2 count ${byTier[2]} < 45`);
        assert.ok(byTier[3] >= 8, `Tier 3 count ${byTier[3]} < 8`);
        assert.ok(byTier[4] >= 7, `Tier 4 count ${byTier[4]} < 7`);
      },
    },
    {
      id: "T1-F8-4",
      tier: 1,
      feature: "F8",
      name: "Harness --filter flag selects exact targeted test IDs cleanly",
      async run() {
        const runPath = path.join(img.REPO_ROOT, "tests/e2e/run.mjs");
        const out = spawnSync(process.execPath, [runPath, "--dry-run", "--json", "--filter", "T1-F1-1"], {
          encoding: "utf8",
        });
        assert.equal(out.status, 0);
        const parsed = JSON.parse(out.stdout);
        assert.equal(parsed.total, 1);
        assert.equal(parsed.tests[0].id, "T1-F1-1");
      },
    },
    {
      id: "T1-F8-5",
      tier: 1,
      feature: "F8",
      name: "Harness oversized & EXIF synthetic generators meet exact byte/header invariants",
      async run() {
        const big = img.oversizedBytesJpeg();
        assert.ok(big.length > 15 * 1024 * 1024, "oversizedBytesJpeg must exceed 15 MiB");
        const rot = img.exifRotatedJpeg();
        assert.ok(rot.includes(Buffer.from("Exif\0\0", "ascii")), "exifRotatedJpeg missing Exif APP1");
        const mega = img.oversizedDimensionsPng();
        assert.equal(mega.readUInt32BE(16), 6050);
        assert.equal(mega.readUInt32BE(20), 6050);
      },
    },
  ];
}
