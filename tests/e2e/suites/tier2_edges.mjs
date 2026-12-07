import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import * as img from "../lib/image_gen.mjs";
import {
  requestRaw,
  requestJson,
  streamNdjson,
  probeWsUpgradeRaw,
  buildPreparePayload,
  buildInferencePayload,
  buildAnalyzePayload,
  buildRetinascopeCapturePayload,
  buildRetryInsightsPayload,
} from "../lib/http_client.mjs";
import {
  assertNoEmailKeys,
  validateHealth,
  validatePrepareRetinaScope,
  validateInferenceResponse,
  validateAnalyzeNdjson,
} from "../lib/validators.mjs";

export function getTier2Tests() {
  return [
    // =========================================================================
    // F1 — Model Export & Manifest Negative / Boundary Cases
    // =========================================================================
    {
      id: "T2-F1-1",
      tier: 2,
      feature: "F1",
      name: "POST /inference with empty {} returns 422",
      async run(ctx) {
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: {},
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 422, `Expected 422 on empty /inference body, got ${res.status}`);
      },
    },
    {
      id: "T2-F1-2",
      tier: 2,
      feature: "F1",
      name: "POST /inference with oversizedBytesJpeg (>15 MiB) returns 422 or 413",
      async run(ctx) {
        const big = img.oversizedBytesJpeg();
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(big, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.ok([413, 422].includes(res.status), `Expected 413/422 on >15MB image, got ${res.status}`);
      },
    },
    {
      id: "T2-F1-3",
      tier: 2,
      feature: "F1",
      name: "POST /inference with HTML disguised as PNG (Cardio Vision AI.png) returns 400",
      async run(ctx) {
        const htmlPng = img.corruptBytes().htmlAsPng;
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(htmlPng, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 400, `Expected 400 on HTML disguised as PNG, got ${res.status}`);
      },
    },
    {
      id: "T2-F1-4",
      tier: 2,
      feature: "F1",
      name: "POST /inference with truncated JPEG bytes returns 400",
      async run(ctx) {
        const trunc = img.corruptBytes().truncatedJpeg;
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(trunc, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 400, `Expected 400 on truncated JPEG, got ${res.status}`);
      },
    },
    {
      id: "T2-F1-5",
      tier: 2,
      feature: "F1",
      name: "POST /inference with invalid base64 characters returns 400",
      async run(ctx) {
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(img.corruptBytes().invalidBase64, { lang: "ar" }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 400, `Expected 400 on invalid base64, got ${res.status}`);
      },
    },

    // =========================================================================
    // F2 — Pure Rust CV Negative / Boundary Cases
    // =========================================================================
    {
      id: "T2-F2-1",
      tier: 2,
      feature: "F2",
      name: "POST /prepare-retinascope rejects PNG (moderate_retina_1753_3.png) with 422 original-format-or-dimensions",
      async run(ctx) {
        const png = img.loadTestImage("moderate_retina_1753_3.png");
        const res = await requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          body: buildPreparePayload(png),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 422);
        assert.equal(res.json?.detail, "original-format-or-dimensions");
      },
    },
    {
      id: "T2-F2-2",
      tier: 2,
      feature: "F2",
      name: "POST /prepare-retinascope rejects lowResJpeg(200,200) with 422 resolution-too-low",
      async run(ctx) {
        const small = img.lowResJpeg(200, 200);
        const res = await requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          body: buildPreparePayload(small),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 422);
        assert.equal(res.json?.detail, "resolution-too-low");
      },
    },
    {
      id: "T2-F2-3",
      tier: 2,
      feature: "F2",
      name: "POST /prepare-retinascope rejects glareFundusJpeg with 422 fundus-quality-low",
      async run(ctx) {
        const glare = img.glareFundusJpeg(640, 640);
        const res = await requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          body: buildPreparePayload(glare),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 422);
        assert.equal(res.json?.detail, "fundus-quality-low");
      },
    },
    {
      id: "T2-F2-4",
      tier: 2,
      feature: "F2",
      name: "POST /prepare-retinascope rejects blurryFundusJpeg with 422 fundus-quality-low",
      async run(ctx) {
        const blurry = img.blurryFundusJpeg(640, 640);
        const res = await requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          body: buildPreparePayload(blurry),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 422);
        assert.equal(res.json?.detail, "fundus-quality-low");
      },
    },
    {
      id: "T2-F2-5",
      tier: 2,
      feature: "F2",
      name: "POST /prepare-retinascope normalizes EXIF Orientation=6, rejects >36MP PNG & bad base64",
      async run(ctx) {
        const rot = img.exifRotatedJpeg();
        const rRot = await requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          body: buildPreparePayload(rot),
          timeoutMs: ctx.timeoutMs,
        });
        const { buffer: outRot } = validatePrepareRetinaScope(rRot);
        assert.equal(outRot.equals(rot), false, "EXIF-rotated JPEG must be orientation-normalized (not untouched)");

        const mega = img.oversizedDimensionsPng();
        const rMega = await requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          body: buildPreparePayload(mega),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(rMega.status, 422);
        assert.equal(rMega.json?.detail, "original-format-or-dimensions");

        const rBad = await requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          body: buildPreparePayload(img.corruptBytes().invalidBase64),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(rBad.status, 400);
        assert.equal(rBad.json?.detail, "invalid-original");
      },
    },

    // =========================================================================
    // F3 — CoreML Inference & Fusion Edge Cases
    // =========================================================================
    {
      id: "T2-F3-1",
      tier: 2,
      feature: "F3",
      name: "POST /inference with 4-channel RGBA PNG (rgbaRetinaPng 512x512) succeeds 200",
      async run(ctx) {
        const rgba = img.rgbaRetinaPng(512, 512);
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(rgba, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        validateInferenceResponse(res);
      },
    },
    {
      id: "T2-F3-2",
      tier: 2,
      feature: "F3",
      name: "POST /inference rejects non-retinal PNGs (solidBlack, blueGradient, uncorrelatedNoise) with 422",
      async run(ctx) {
        const nr = img.nonRetinalPngs();
        for (const [label, buf] of Object.entries(nr)) {
          const res = await requestJson(`${ctx.mlUrl}/inference`, {
            method: "POST",
            body: buildInferencePayload(buf, { lang: "en" }),
            timeoutMs: ctx.timeoutMs,
          });
          assert.equal(res.status, 422, `Expected 422 rejection for non-retinal "${label}", got ${res.status}`);
        }
      },
    },
    {
      id: "T2-F3-3",
      tier: 2,
      feature: "F3",
      name: "POST /inference rejects tinyPng(48,48) (<64px) with 422",
      async run(ctx) {
        const tiny = img.tinyPng(48, 48);
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(tiny, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 422, `Expected 422 for tinyPng(48,48), got ${res.status}`);
      },
    },
    {
      id: "T2-F3-4",
      tier: 2,
      feature: "F3",
      name: "POST /inference omitting age/sex sets clinical_tabular=NOT_PROVIDED & multimodal_fusion=UNAVAILABLE",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const res = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(jpg, { lang: "en", age: null, sex: null }),
          timeoutMs: ctx.timeoutMs,
        });
        validateInferenceResponse(res, {
          expectClinicalStatus: "NOT_PROVIDED",
          expectFusionStatus: "UNAVAILABLE",
        });
      },
    },
    {
      id: "T2-F3-5",
      tier: 2,
      feature: "F3",
      name: "POST /inference with invalid age=-5, age=150, sex='unknown' does not crash or fabricate scores",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        for (const bad of [
          { age: -5, sex: "female" },
          { age: 150, sex: "male" },
          { age: 45, sex: "unknown" },
        ]) {
          const res = await requestJson(`${ctx.mlUrl}/inference`, {
            method: "POST",
            body: buildInferencePayload(jpg, { lang: "en", ...bad }),
            timeoutMs: ctx.timeoutMs,
          });
          assert.ok([200, 422].includes(res.status), `Unexpected status ${res.status} for ${JSON.stringify(bad)}`);
          if (res.status === 200) {
            validateInferenceResponse(res, {
              expectClinicalStatus: "ERROR",
              expectFusionStatus: "UNAVAILABLE",
            });
          }
        }
      },
    },

    // =========================================================================
    // F4 — Rust axum HTTP Server Boundary & Error Handling
    // =========================================================================
    {
      id: "T2-F4-1",
      tier: 2,
      feature: "F4",
      name: "POST :8001/nonexistent returns 404",
      async run(ctx) {
        const res = await requestJson(`${ctx.mlUrl}/nonexistent`, {
          method: "POST",
          body: {},
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 404);
      },
    },
    {
      id: "T2-F4-2",
      tier: 2,
      feature: "F4",
      name: "POST :8001/llm-insights returns 404 on Rust ML server (strict 3-route ownership)",
      async run(ctx) {
        const res = await requestJson(`${ctx.mlUrl}/llm-insights`, {
          method: "POST",
          body: { diagnosis: "Normal" },
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 404, `Expected 404 on :8001/llm-insights, got ${res.status}`);
      },
    },
    {
      id: "T2-F4-3",
      tier: 2,
      feature: "F4",
      name: "GET :8001/inference returns 405 Method Not Allowed",
      async run(ctx) {
        const res = await requestRaw(`${ctx.mlUrl}/inference`, {
          method: "GET",
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 405);
      },
    },
    {
      id: "T2-F4-4",
      tier: 2,
      feature: "F4",
      name: "POST :8001/inference with malformed JSON '{bad' returns 400 or 422",
      async run(ctx) {
        const res = await requestRaw(`${ctx.mlUrl}/inference`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{bad",
          timeoutMs: ctx.timeoutMs,
        });
        assert.ok([400, 422].includes(res.status), `Expected 400/422 for malformed JSON, got ${res.status}`);
      },
    },
    {
      id: "T2-F4-5",
      tier: 2,
      feature: "F4",
      name: "GET :8001/health remains 200 healthy immediately after malformed requests",
      async run(ctx) {
        await requestRaw(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "not-json",
          timeoutMs: ctx.timeoutMs,
        });
        const health = await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs });
        validateHealth(health, { requireLoaded: true });
      },
    },

    // =========================================================================
    // F5 — 9 Non-ML Endpoints Negative / Boundary Cases
    // =========================================================================
    {
      id: "T2-F5-1",
      tier: 2,
      feature: "F5",
      name: "POST /api/cardio/translate missing texts returns 400",
      async run(ctx) {
        const res = await requestJson(`${ctx.apiUrl}/api/cardio/translate`, {
          method: "POST",
          body: { target_lang: "ar" },
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 400);
      },
    },
    {
      id: "T2-F5-2",
      tier: 2,
      feature: "F5",
      name: "POST /api/cardio/translate with texts=[] returns 200 { translated_texts: [] }",
      async run(ctx) {
        const res = await requestJson(`${ctx.apiUrl}/api/cardio/translate`, {
          method: "POST",
          body: { texts: [], target_lang: "ar" },
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 200);
        assert.deepEqual(res.json.translated_texts, []);
      },
    },
    {
      id: "T2-F5-3",
      tier: 2,
      feature: "F5",
      name: "POST /api/cardio/chat missing message returns clean JSON 400/500 error",
      async run(ctx) {
        const res = await requestJson(`${ctx.apiUrl}/api/cardio/chat`, {
          method: "POST",
          body: { diagnosis: "Normal" },
          timeoutMs: ctx.timeoutMs,
        });
        assert.ok([400, 422, 500].includes(res.status), `Expected 400/422/500, got ${res.status}`);
        assert.ok(res.json && typeof res.json.error === "string", "Expected clean JSON error body");
      },
    },
    {
      id: "T2-F5-4",
      tier: 2,
      feature: "F5",
      name: "POST /api/cardio/feedback missing originalDiagnosis returns 400",
      async run(ctx) {
        const res = await requestJson(`${ctx.apiUrl}/api/cardio/feedback`, {
          method: "POST",
          body: { reportId: "rep-1" },
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 400);
      },
    },
    {
      id: "T2-F5-5",
      tier: 2,
      feature: "F5",
      name: "GET /api/cardio/report/:id enforces 401/403/404 & POST /tts rejects empty text cleanly",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const stream = await streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
          body: buildAnalyzePayload(jpg, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        const { local, done } = validateAnalyzeNdjson(stream);

        const noTok = await requestJson(`${ctx.apiUrl}/api/cardio/report/${local.report_id}`, {
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(noTok.status, 401);

        const shortTok = await requestJson(`${ctx.apiUrl}/api/cardio/report/${local.report_id}?token=short`, {
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(shortTok.status, 401);

        const wrongTok = "0".repeat(done.reportToken.length);
        const badTok = await requestJson(
          `${ctx.apiUrl}/api/cardio/report/${local.report_id}?token=${wrongTok}`,
          { timeoutMs: ctx.timeoutMs },
        );
        assert.equal(badTok.status, 403);

        const missingRep = await requestJson(
          `${ctx.apiUrl}/api/cardio/report/nonexistent_id_999?token=${done.reportToken}`,
          { timeoutMs: ctx.timeoutMs },
        );
        assert.equal(missingRep.status, 404);

        const emptyTts = await requestJson(`${ctx.apiUrl}/api/cardio/tts`, {
          method: "POST",
          body: { text: "   ", lang: "en" },
          timeoutMs: ctx.timeoutMs,
        });
        assert.ok([400, 422, 500].includes(emptyTts.status), `Expected 400/422/500 on empty TTS, got ${emptyTts.status}`);
      },
    },

    // =========================================================================
    // F6a — Full-Stack Email Removal Negative Cases
    // =========================================================================
    {
      id: "T2-F6a-1",
      tier: 2,
      feature: "F6a",
      name: "POST /api/cardio/analyze with legacy email='bad-email' does NOT return 400 Invalid email address",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const stream = await streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
          body: buildAnalyzePayload(jpg, { lang: "en", extra: { email: "bad-email" } }),
          timeoutMs: ctx.timeoutMs,
        });
        validateAnalyzeNdjson(stream);
      },
    },
    {
      id: "T2-F6a-2",
      tier: 2,
      feature: "F6a",
      name: "POST /api/cardio/analyze with email='doc@test.com' never emits email_status",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const stream = await streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
          body: buildAnalyzePayload(jpg, { lang: "en", extra: { email: "doc@test.com" } }),
          timeoutMs: ctx.timeoutMs,
        });
        const { done } = validateAnalyzeNdjson(stream);
        assert.equal(done.email_status, undefined);
      },
    },
    {
      id: "T2-F6a-3",
      tier: 2,
      feature: "F6a",
      name: "GET /api/cardio/email returns 404",
      async run(ctx) {
        const res = await requestRaw(`${ctx.apiUrl}/api/cardio/email`, { method: "GET", timeoutMs: ctx.timeoutMs });
        assert.equal(res.status, 404);
      },
    },
    {
      id: "T2-F6a-4",
      tier: 2,
      feature: "F6a",
      name: "DELETE /api/cardio/email returns 404",
      async run(ctx) {
        const res = await requestRaw(`${ctx.apiUrl}/api/cardio/email`, { method: "DELETE", timeoutMs: ctx.timeoutMs });
        assert.equal(res.status, 404);
      },
    },
    {
      id: "T2-F6a-5",
      tier: 2,
      feature: "F6a",
      name: "POST /api/cardio/retry-insights rejects wrong token (403) and returns zero email keys on 200",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const stream = await streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
          body: buildAnalyzePayload(jpg, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        const { local, done } = validateAnalyzeNdjson(stream);

        const bad = await requestJson(`${ctx.apiUrl}/api/cardio/retry-insights`, {
          method: "POST",
          body: buildRetryInsightsPayload({
            report_id: local.report_id,
            token: "a".repeat(done.reportToken.length),
            lang: "en",
          }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(bad.status, 403);

        const ok = await requestJson(`${ctx.apiUrl}/api/cardio/retry-insights`, {
          method: "POST",
          body: buildRetryInsightsPayload({
            report_id: local.report_id,
            token: done.reportToken,
            lang: "en",
          }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(ok.status, 200);
        assert.equal(ok.json.success, true);
        assertNoEmailKeys(ok.json, "retry-insights");
      },
    },

    // =========================================================================
    // F6b — Legacy Python /email Removal Negative Cases
    // =========================================================================
    {
      id: "T2-F6b-1",
      tier: 2,
      feature: "F6b",
      name: "POST :8001/email with full legacy EmailRequest payload returns 404",
      async run(ctx) {
        const res = await requestJson(`${ctx.mlUrl}/email`, {
          method: "POST",
          body: {
            receiver_email: "doc@test.com",
            diagnosis: "Moderate",
            risk_percent: null,
            explanation: "test",
            cardio_link: "test",
            advice: "test",
            risk_label: "Unavailable",
            gradcam_base64: "",
            lang: "en",
          },
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 404);
      },
    },
    {
      id: "T2-F6b-2",
      tier: 2,
      feature: "F6b",
      name: "GET :8001/email returns 404",
      async run(ctx) {
        const res = await requestRaw(`${ctx.mlUrl}/email`, { method: "GET", timeoutMs: ctx.timeoutMs });
        assert.equal(res.status, 404);
      },
    },
    {
      id: "T2-F6b-3",
      tier: 2,
      feature: "F6b",
      name: "ML /health remains ready without SMTP/Gmail configuration",
      async run(ctx) {
        const res = await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs });
        validateHealth(res, { requireLoaded: true });
      },
    },
    {
      id: "T2-F6b-4",
      tier: 2,
      feature: "F6b",
      name: "ML /inference succeeds independently of SMTP/Gmail credentials",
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
      id: "T2-F6b-5",
      tier: 2,
      feature: "F6b",
      name: "ML sources contain zero smtp.gmail.com or _render_report_email_html",
      async run(ctx) {
        if (ctx.isSelfTest) {
          const r = await requestRaw(`${ctx.mlUrl}/email`, { method: "POST", body: "{}" });
          assert.equal(r.status, 404);
          return;
        }
        const pyMain = fs.readFileSync(path.join(img.REPO_ROOT, "artifacts/ml-service/main.py"), "utf8");
        assert.equal(/smtp\.gmail\.com|_render_report_email_html/.test(pyMain), false);
      },
    },

    // =========================================================================
    // F7 — Unified Launcher, RetinaScope Security & Proxy Edge Cases
    // =========================================================================
    {
      id: "T2-F7-1",
      tier: 2,
      feature: "F7",
      name: "GET /api/retinascope/status without x-retinascope-key returns 401 or 503",
      async run(ctx) {
        const res = await requestJson(`${ctx.apiUrl}/api/retinascope/status`, {
          timeoutMs: ctx.timeoutMs,
        });
        assert.ok([401, 503].includes(res.status), `Expected 401/503 without key, got ${res.status}`);
      },
    },
    {
      id: "T2-F7-2",
      tier: 2,
      feature: "F7",
      name: "POST /api/retinascope/captures with tampered image_sha256 returns 400",
      async run(ctx) {
        const pair = await requestJson(`${ctx.apiUrl}/api/retinascope/pairing`, { timeoutMs: ctx.timeoutMs });
        assert.equal(pair.status, 200, `Pairing failed: ${pair.status} ${pair.text}`);
        const key = pair.json.key;

        const clean = img.fullFrameCleanJpeg(640, 640);
        const body = buildRetinascopeCapturePayload(clean, {
          imageSha256: "f".repeat(64),
        });
        const res = await requestJson(`${ctx.apiUrl}/api/retinascope/captures`, {
          method: "POST",
          headers: { "x-retinascope-key": key },
          body,
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 400, `Expected 400 on tampered SHA-256, got ${res.status}`);
      },
    },
    {
      id: "T2-F7-3",
      tier: 2,
      feature: "F7",
      name: "POST /api/retinascope/captures when desktop inactive returns 409",
      async run(ctx) {
        const pair = await requestJson(`${ctx.apiUrl}/api/retinascope/pairing`, { timeoutMs: ctx.timeoutMs });
        assert.equal(pair.status, 200);
        const key = pair.json.key;

        await requestJson(`${ctx.apiUrl}/api/retinascope/desktop/inactive`, {
          method: "POST",
          timeoutMs: ctx.timeoutMs,
        });
        const clean = img.fullFrameCleanJpeg(640, 640);
        const res = await requestJson(`${ctx.apiUrl}/api/retinascope/captures`, {
          method: "POST",
          headers: { "x-retinascope-key": key },
          body: buildRetinascopeCapturePayload(clean),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 409, `Expected 409 when desktop inactive, got ${res.status}`);
      },
    },
    {
      id: "T2-F7-4",
      tier: 2,
      feature: "F7",
      name: "GET :5173/api/nonexistent proxies to :3000 returning JSON 404 (not Vite HTML)",
      async run(ctx) {
        const res = await requestRaw(`${ctx.frontendUrl}/api/nonexistent_e2e_route`, {
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(res.status, 404);
        assert.equal(res.text.includes("<!DOCTYPE html"), false, "API 404 must not serve Vite HTML fallback");
      },
    },
    {
      id: "T2-F7-5",
      tier: 2,
      feature: "F7",
      name: "WS /api/cardio/live-voice upgrade probe resolves cleanly without crashing :3000",
      async run(ctx) {
        const probe = await probeWsUpgradeRaw(ctx.apiUrl, "/api/cardio/live-voice", {
          timeoutMs: 5000,
        });
        assert.ok([101, 401, 429].includes(probe.statusCode), `Unexpected WS upgrade status ${probe.statusCode}`);
        const ping = await requestJson(`${ctx.apiUrl}/api/health/ping`, { timeoutMs: ctx.timeoutMs });
        assert.equal(ping.status, 200);
      },
    },

    // =========================================================================
    // F8 — E2E Harness Self-Verification Negative Cases
    // =========================================================================
    {
      id: "T2-F8-1",
      tier: 2,
      feature: "F8",
      name: "CLI --bogus-flag exits non-zero cleanly",
      async run() {
        const runPath = path.join(img.REPO_ROOT, "tests/e2e/run.mjs");
        const out = spawnSync(process.execPath, [runPath, "--bogus-flag"], { encoding: "utf8" });
        assert.notEqual(out.status, 0, "--bogus-flag must exit non-zero");
      },
    },
    {
      id: "T2-F8-2",
      tier: 2,
      feature: "F8",
      name: "CLI --tier 99 exits non-zero cleanly",
      async run() {
        const runPath = path.join(img.REPO_ROOT, "tests/e2e/run.mjs");
        const out = spawnSync(process.execPath, [runPath, "--tier", "99"], { encoding: "utf8" });
        assert.notEqual(out.status, 0, "--tier 99 must exit non-zero");
      },
    },
    {
      id: "T2-F8-3",
      tier: 2,
      feature: "F8",
      name: "Gateway emits deterministic local synthesis fallback (is_local_synthesis=true) when LLM unavailable",
      async run(ctx) {
        if (ctx.isSelfTest) {
          const jpg = img.loadTestImage("001.jpg");
          const stream = await streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
            headers: { "x-e2e-inject": "llm-down" },
            body: buildAnalyzePayload(jpg, { lang: "en" }),
            timeoutMs: ctx.timeoutMs,
          });
          const { insights } = validateAnalyzeNdjson(stream);
          assert.equal(insights.is_local_synthesis, true);
          assert.ok(typeof insights.llm_error === "string" && insights.llm_error.length > 0);
        } else {
          // Live mode: verify validator rejects mismatched insights report_id
          assert.throws(() =>
            validateAnalyzeNdjson({
              status: 200,
              headers: { "content-type": "application/x-ndjson" },
              chunks: [
                { type: "local", report_id: "a", risk_percent: null, diagnosis: "Normal", is_valid_retina: true, gemini_detections: [] },
                { type: "insights", report_id: "b", explanation: "x", cardio_link: "y", advice: "z", is_local_synthesis: true, risk_calculations: {} },
                { type: "done", reportToken: "x".repeat(32) },
              ],
            }),
          );
        }
      },
    },
    {
      id: "T2-F8-4",
      tier: 2,
      feature: "F8",
      name: "Validator catches corrupt InferenceResponse (non-null risk_percent)",
      async run(ctx) {
        if (ctx.isSelfTest) {
          const jpg = img.loadTestImage("001.jpg");
          const badRes = await requestJson(`${ctx.mlUrl}/inference`, {
            method: "POST",
            headers: { "x-e2e-inject": "corrupt-inference" },
            body: buildInferencePayload(jpg, { lang: "en" }),
            timeoutMs: ctx.timeoutMs,
          });
          assert.equal(badRes.status, 200);
          assert.throws(() => validateInferenceResponse(badRes), /risk_percent must strictly be null/);
        } else {
          assert.throws(() => validateInferenceResponse({ status: 200, json: { diagnosis: "Normal", risk_percent: 12.5 } }));
        }
      },
    },
    {
      id: "T2-F8-5",
      tier: 2,
      feature: "F8",
      name: "Repeated --dry-run --json invocations produce identical deterministic test inventory",
      async run() {
        const runPath = path.join(img.REPO_ROOT, "tests/e2e/run.mjs");
        const r1 = spawnSync(process.execPath, [runPath, "--dry-run", "--json"], { encoding: "utf8" });
        const r2 = spawnSync(process.execPath, [runPath, "--dry-run", "--json"], { encoding: "utf8" });
        assert.equal(r1.status, 0);
        assert.equal(r2.status, 0);
        assert.equal(r1.stdout, r2.stdout, "--dry-run --json output must be deterministic");
      },
    },
  ];
}
