import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as img from "../lib/image_gen.mjs";
import {
  requestRaw,
  requestJson,
  streamNdjson,
  readSseEvents,
  buildPreparePayload,
  buildInferencePayload,
  buildAnalyzePayload,
  buildRetinascopeCapturePayload,
  buildCouncilEvidence,
  buildChatPayload,
  buildTranslatePayload,
  buildCrossValidationPayload,
  buildTtsPayload,
  buildFeedbackPayload,
  buildRetryInsightsPayload,
} from "../lib/http_client.mjs";
import {
  assertNoEmailKeys,
  validateHealth,
  validatePrepareRetinaScope,
  validateInferenceResponse,
  validateAnalyzeNdjson,
  validateReport,
  validateCouncilSession,
  validateAskCouncil,
  validateWavBase64,
  validateCrossValidation,
} from "../lib/validators.mjs";

async function pollRetinascopeUntil(apiUrl, key, targetStates, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const st = await requestJson(`${apiUrl}/api/retinascope/status`, {
      headers: { "x-retinascope-key": key },
      timeoutMs: 5000,
    });
    assert.equal(st.status, 200, `RetinaScope status failed: ${st.status} ${st.text}`);
    if (targetStates.includes(st.json.state)) {
      return st.json;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for RetinaScope state in ${JSON.stringify(targetStates)}`);
}

async function ensureRetinascopeCleanReady(apiUrl) {
  const pair = await requestJson(`${apiUrl}/api/retinascope/pairing`, { timeoutMs: 5000 });
  assert.equal(pair.status, 200, `RetinaScope pairing failed: ${pair.status} ${pair.text}`);
  const key = pair.json.key;
  const exch = await requestJson(`${apiUrl}/api/retinascope/exchange`, {
    method: "POST",
    body: { token: pair.json.token },
    timeoutMs: 5000,
  });
  assert.equal(exch.status, 200);
  assert.equal(exch.json.key, key);

  // Reset if a previous completed/failed capture lingered
  await requestJson(`${apiUrl}/api/retinascope/ready`, { method: "POST", timeoutMs: 5000 });
  const hb = await requestJson(`${apiUrl}/api/retinascope/desktop/heartbeat`, {
    method: "POST",
    timeoutMs: 5000,
  });
  assert.equal(hb.status, 200);
  assert.equal(hb.json.desktop_ready, true, `Expected desktop_ready=true, got ${JSON.stringify(hb.json)}`);
  return key;
}

export function getTier3AndTier4Tests() {
  return [
    // =========================================================================
    // TIER 3 — Pairwise Cross-Feature Combinations (8 combinations)
    // =========================================================================
    {
      id: "T3-1",
      tier: 3,
      feature: "F2+F3",
      name: "Pairwise F2+F3: /prepare-retinascope crops borderedFundusJpeg -> /inference classifies cleanly",
      async run(ctx) {
        const bordered = img.borderedFundusJpeg(800, 1000);
        const prep = await requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
          method: "POST",
          body: buildPreparePayload(bordered),
          timeoutMs: ctx.timeoutMs,
        });
        const { buffer: cropped } = validatePrepareRetinaScope(prep);
        const inf = await requestJson(`${ctx.mlUrl}/inference`, {
          method: "POST",
          body: buildInferencePayload(cropped, { lang: "en", is_from_phone: true, age: 57, sex: "female" }),
          timeoutMs: ctx.timeoutMs,
        });
        validateInferenceResponse(inf, {
          expectClinicalStatus: "CALCULATED",
          expectFusionStatus: "CALCULATED",
        });
      },
    },
    {
      id: "T3-2",
      tier: 3,
      feature: "F3+F4+F5",
      name: "Pairwise F3+F4+F5: /api/cardio/analyze -> GET /report/:id (401/403/200) -> /retry-insights",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const stream = await streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
          body: buildAnalyzePayload(jpg, { lang: "en", age: 61, sex: "male" }),
          timeoutMs: ctx.timeoutMs,
        });
        const { local, done } = validateAnalyzeNdjson(stream);

        const unauth = await requestJson(`${ctx.apiUrl}/api/cardio/report/${local.report_id}`, {
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(unauth.status, 401);

        const forbidden = await requestJson(
          `${ctx.apiUrl}/api/cardio/report/${local.report_id}?token=${"1".repeat(done.reportToken.length)}`,
          { timeoutMs: ctx.timeoutMs },
        );
        assert.equal(forbidden.status, 403);

        const repRes = await requestJson(
          `${ctx.apiUrl}/api/cardio/report/${local.report_id}?token=${done.reportToken}`,
          { timeoutMs: ctx.timeoutMs },
        );
        validateReport(repRes, local.report_id);

        const retry = await requestJson(`${ctx.apiUrl}/api/cardio/retry-insights`, {
          method: "POST",
          body: buildRetryInsightsPayload({ report_id: local.report_id, token: done.reportToken, lang: "ar" }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(retry.status, 200);
        assert.equal(retry.json.success, true);
        assert.equal(retry.json.report._accessToken, undefined);
      },
    },
    {
      id: "T3-3",
      tier: 3,
      feature: "F3+F5",
      name: "Pairwise F3+F5: /inference evidence -> /medical-council/deliberate -> /ask -> /tts WAV",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const inf = validateInferenceResponse(
          await requestJson(`${ctx.mlUrl}/inference`, {
            method: "POST",
            body: buildInferencePayload(jpg, { lang: "en", age: 64, sex: "male" }),
            timeoutMs: ctx.timeoutMs,
          }),
          { expectClinicalStatus: "CALCULATED", expectFusionStatus: "CALCULATED" },
        );
        const evidence = buildCouncilEvidence(inf, { age: 64, sex: "male" });
        const delib = validateCouncilSession(
          await requestJson(`${ctx.apiUrl}/api/cardio/medical-council/deliberate`, {
            method: "POST",
            body: { evidence },
            timeoutMs: Math.max(ctx.timeoutMs, 90_000),
          }),
        );
        const ask = validateAskCouncil(
          await requestJson(`${ctx.apiUrl}/api/cardio/medical-council/ask`, {
            method: "POST",
            body: {
              question: "How should we interpret the RETFound CVD score alongside DR grading?",
              session: delib,
              evidence,
            },
            timeoutMs: ctx.timeoutMs,
          }),
        );
        const tts = await requestJson(`${ctx.apiUrl}/api/cardio/tts`, {
          method: "POST",
          body: buildTtsPayload(ask.supervisor_verdict, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(tts.status, 200);
        validateWavBase64(tts.json.audio_base64, "council_verdict_wav");
      },
    },
    {
      id: "T3-4",
      tier: 3,
      feature: "F5+F5",
      name: "Pairwise F5+F5: /chat clinical consultation -> /translate EN to AR preserving cardinality",
      async run(ctx) {
        const health = validateHealth(await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs }));
        const chat = await requestJson(`${ctx.apiUrl}/api/cardio/chat`, {
          method: "POST",
          body: buildChatPayload({
            message: "What does Moderate DR mean for eye care follow-up?",
            diagnosis: "Moderate",
            lang: "en",
          }),
          timeoutMs: ctx.timeoutMs,
        });
        let sourceText = "Schedule a dilated ophthalmic exam.";
        if (ctx.isSelfTest || health.llm_configured) {
          assert.equal(chat.status, 200);
          sourceText = chat.json.reply;
        } else {
          assert.ok([200, 503].includes(chat.status));
          if (chat.status === 200) sourceText = chat.json.reply;
        }
        const tr = await requestJson(`${ctx.apiUrl}/api/cardio/translate`, {
          method: "POST",
          body: buildTranslatePayload([sourceText, "Follow-up in 3 months."], "ar"),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(tr.status, 200);
        assert.equal(tr.json.translated_texts.length, 2);
      },
    },
    {
      id: "T3-5",
      tier: 3,
      feature: "F2+F7+F3",
      name: "Pairwise F2+F7+F3: RetinaScope capture -> /prepare-retinascope (exact bytes) -> /analyze",
      async run(ctx) {
        const key = await ensureRetinascopeCleanReady(ctx.apiUrl);
        try {
          const clean = img.fullFrameCleanJpeg(640, 640);
          const capBody = buildRetinascopeCapturePayload(clean);
          const up = await requestJson(`${ctx.apiUrl}/api/retinascope/captures`, {
            method: "POST",
            headers: { "x-retinascope-key": key },
            body: capBody,
            timeoutMs: ctx.timeoutMs,
          });
          assert.equal(up.status, 201, `Capture upload failed: ${up.status} ${up.text}`);

          await pollRetinascopeUntil(ctx.apiUrl, key, ["prepared"], ctx.timeoutMs);
          const prepRes = await requestJson(
            `${ctx.apiUrl}/api/retinascope/captures/${capBody.capture_id}/prepared`,
            { timeoutMs: ctx.timeoutMs },
          );
          assert.equal(prepRes.status, 200);
          const preparedBuf = Buffer.from(prepRes.json.image_base64, "base64");
          assert.ok(preparedBuf.equals(clean), "Prepared capture must preserve exact fullFrameCleanJpeg bytes");

          const s1 = await requestJson(
            `${ctx.apiUrl}/api/retinascope/captures/${capBody.capture_id}/state`,
            { method: "POST", body: { state: "analyzing" }, timeoutMs: ctx.timeoutMs },
          );
          assert.equal(s1.status, 200);

          const stream = await streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
            body: buildAnalyzePayload(preparedBuf, { lang: "en", is_from_phone: true }),
            timeoutMs: ctx.timeoutMs,
          });
          validateAnalyzeNdjson(stream);

          const s2 = await requestJson(
            `${ctx.apiUrl}/api/retinascope/captures/${capBody.capture_id}/state`,
            { method: "POST", body: { state: "completed" }, timeoutMs: ctx.timeoutMs },
          );
          assert.equal(s2.status, 200);
        } finally {
          await requestJson(`${ctx.apiUrl}/api/retinascope/ready`, { method: "POST", timeoutMs: 5000 });
        }
      },
    },
    {
      id: "T3-6",
      tier: 3,
      feature: "F6a+F6b+F5",
      name: "Pairwise F6a+F6b+F5: Email-free full-stack analysis via :5173 proxy & 404 checks",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const stream = await streamNdjson(`${ctx.frontendUrl}/api/cardio/analyze`, {
          body: buildAnalyzePayload(jpg, { lang: "en", extra: { email: "ignored@test.com" } }),
          timeoutMs: ctx.timeoutMs,
        });
        const { local, done } = validateAnalyzeNdjson(stream);
        assert.equal(done.email_status, undefined);

        const gwEmail = await requestRaw(`${ctx.apiUrl}/api/cardio/email`, { method: "POST", body: "{}" });
        assert.equal(gwEmail.status, 404);
        const mlEmail = await requestRaw(`${ctx.mlUrl}/email`, { method: "POST", body: "{}" });
        assert.equal(mlEmail.status, 404);

        const rep = await requestJson(
          `${ctx.frontendUrl}/api/cardio/report/${local.report_id}?token=${done.reportToken}`,
          { timeoutMs: ctx.timeoutMs },
        );
        validateReport(rep, local.report_id);
      },
    },
    {
      id: "T3-7",
      tier: 3,
      feature: "F1+F3+F5",
      name: "Pairwise F1+F3+F5: 4-channel rgbaRetinaPng + age/sex covariates through :5173/api/cardio/analyze",
      async run(ctx) {
        const rgba = img.rgbaRetinaPng(512, 512);
        const stream = await streamNdjson(`${ctx.frontendUrl}/api/cardio/analyze`, {
          body: buildAnalyzePayload(rgba, { lang: "en", age: 62, sex: "male" }),
          timeoutMs: ctx.timeoutMs,
        });
        const { local, done } = validateAnalyzeNdjson(stream);
        assert.equal(local.cvd_experimental.clinical_tabular.status, "CALCULATED");
        assert.equal(local.cvd_experimental.multimodal_fusion.status, "CALCULATED");
        const rep = await requestJson(
          `${ctx.apiUrl}/api/cardio/report/${local.report_id}?token=${done.reportToken}`,
          { timeoutMs: ctx.timeoutMs },
        );
        validateReport(rep, local.report_id);
      },
    },
    {
      id: "T3-8",
      tier: 3,
      feature: "F7+F4",
      name: "Pairwise F7+F4: End-to-end health chain (:5173 -> :3000 -> :8001) & consistent runtime identity",
      async run(ctx) {
        const mlH = validateHealth(await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs }));
        const apiPing = await requestJson(`${ctx.apiUrl}/api/health/ping`, { timeoutMs: ctx.timeoutMs });
        const vitePing = await requestJson(`${ctx.frontendUrl}/api/health/ping`, { timeoutMs: ctx.timeoutMs });
        assert.equal(apiPing.status, 200);
        assert.equal(vitePing.status, 200);
        assert.equal(vitePing.json.pid, apiPing.json.pid);
        assert.equal(vitePing.json.runtime_id, apiPing.json.runtime_id);
        if (mlH.runtime_id !== null && apiPing.json.runtime_id !== null) {
          assert.equal(mlH.runtime_id, apiPing.json.runtime_id, "ML and API runtime_id mismatch");
        }
      },
    },

    // =========================================================================
    // TIER 4 — Real-World Clinical & System Application Scenarios (7 scenarios)
    // =========================================================================
    {
      id: "T4-1",
      tier: 4,
      feature: "F1+F3+F5+F7",
      name: "Scenario 1: English clinical screening -> encrypted report -> cross-validation -> doctor feedback",
      async run(ctx) {
        const jpg = img.loadTestImage("001.jpg");
        const stream = await streamNdjson(`${ctx.frontendUrl}/api/cardio/analyze`, {
          body: buildAnalyzePayload(jpg, { lang: "en", age: 58, sex: "female" }),
          timeoutMs: ctx.timeoutMs,
        });
        const { local, done } = validateAnalyzeNdjson(stream);

        const rep = validateReport(
          await requestJson(`${ctx.frontendUrl}/api/cardio/report/${local.report_id}?token=${done.reportToken}`, {
            timeoutMs: ctx.timeoutMs,
          }),
          local.report_id,
        );
        assert.equal(rep.cvd_experimental.multimodal_fusion.status, "CALCULATED");

        const health = validateHealth(await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs }));
        const cv = await requestJson(`${ctx.frontendUrl}/api/cardio/cross-validation`, {
          method: "POST",
          body: buildCrossValidationPayload(jpg, { local_diagnosis: local.diagnosis, lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        if (ctx.isSelfTest || health.llm_configured) {
          validateCrossValidation(cv);
        } else {
          assert.ok([200, 503].includes(cv.status));
        }

        const fb = await requestJson(`${ctx.frontendUrl}/api/cardio/feedback`, {
          method: "POST",
          body: buildFeedbackPayload({
            reportId: local.report_id,
            originalDiagnosis: local.diagnosis,
            doctorCorrection: local.diagnosis,
            doctorNotes: "Confirmed screening workflow in Tier 4 Scenario 1",
          }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(fb.status, 200);
        assert.equal(fb.json.success, true);
      },
    },
    {
      id: "T4-2",
      tier: 4,
      feature: "F3+F5+F7",
      name: "Scenario 2: Arabic screening (moderate_retina_1753_3.png) -> translate -> chat -> Arabic Siri TTS",
      async run(ctx) {
        const png = img.loadTestImage("moderate_retina_1753_3.png");
        const stream = await streamNdjson(`${ctx.frontendUrl}/api/cardio/analyze`, {
          body: buildAnalyzePayload(png, { lang: "ar", age: 52, sex: "male" }),
          timeoutMs: ctx.timeoutMs,
        });
        const { local, insights } = validateAnalyzeNdjson(stream);

        const tr = await requestJson(`${ctx.frontendUrl}/api/cardio/translate`, {
          method: "POST",
          body: buildTranslatePayload([insights.advice], "en"),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(tr.status, 200);
        assert.equal(tr.json.translated_texts.length, 1);

        const health = validateHealth(await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs }));
        const chat = await requestJson(`${ctx.frontendUrl}/api/cardio/chat`, {
          method: "POST",
          body: buildChatPayload({
            message: "ما هي الخطوة التالية للمتابعة السريرية؟",
            diagnosis: local.diagnosis,
            explanation: insights.explanation,
            advice: insights.advice,
            lang: "ar",
          }),
          timeoutMs: ctx.timeoutMs,
        });
        if (ctx.isSelfTest || health.llm_configured) {
          assert.equal(chat.status, 200);
          assert.ok(chat.json.reply.length > 0);
        } else {
          assert.ok([200, 503].includes(chat.status));
        }

        const tts = await requestJson(`${ctx.frontendUrl}/api/cardio/tts`, {
          method: "POST",
          body: buildTtsPayload(insights.advice, { lang: "ar" }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(tts.status, 200);
        validateWavBase64(tts.json.audio_base64, "scenario2_ar_tts");
      },
    },
    {
      id: "T4-3",
      tier: 4,
      feature: "F2+F3+F7",
      name: "Scenario 3: RetinaScope iPhone camera-to-clinic reject (glare) -> recovery -> clean capture -> analyze",
      async run(ctx) {
        const key = await ensureRetinascopeCleanReady(ctx.apiUrl);
        try {
          // Verify SSE stream emits initial desktop state
          const sse = await readSseEvents(`${ctx.apiUrl}/api/retinascope/events`, {
            maxEvents: 1,
            timeoutMs: 5000,
          });
          assert.equal(sse.status, 200);
          assert.equal(sse.events[0].event, "state");

          // Step 1: Upload glare-corrupted JPEG -> expect async preparation to mark state=failed
          const glare = img.glareFundusJpeg(640, 640);
          const badCap = buildRetinascopeCapturePayload(glare);
          const rBad = await requestJson(`${ctx.apiUrl}/api/retinascope/captures`, {
            method: "POST",
            headers: { "x-retinascope-key": key },
            body: badCap,
            timeoutMs: ctx.timeoutMs,
          });
          assert.equal(rBad.status, 201);
          const failedState = await pollRetinascopeUntil(ctx.apiUrl, key, ["failed"], ctx.timeoutMs);
          assert.ok(failedState.failure, "Failed capture must record failure reason");

          // Step 2: Reset desktop /ready -> refresh heartbeat -> upload clean fullFrameCleanJpeg
          const reset = await requestJson(`${ctx.apiUrl}/api/retinascope/ready`, {
            method: "POST",
            timeoutMs: ctx.timeoutMs,
          });
          assert.equal(reset.status, 200);
          await requestJson(`${ctx.apiUrl}/api/retinascope/desktop/heartbeat`, {
            method: "POST",
            timeoutMs: ctx.timeoutMs,
          });

          const clean = img.fullFrameCleanJpeg(640, 640);
          const goodCap = buildRetinascopeCapturePayload(clean);
          const rGood = await requestJson(`${ctx.apiUrl}/api/retinascope/captures`, {
            method: "POST",
            headers: { "x-retinascope-key": key },
            body: goodCap,
            timeoutMs: ctx.timeoutMs,
          });
          assert.equal(rGood.status, 201);
          await pollRetinascopeUntil(ctx.apiUrl, key, ["prepared"], ctx.timeoutMs);

          const prep = await requestJson(
            `${ctx.apiUrl}/api/retinascope/captures/${goodCap.capture_id}/prepared`,
            { timeoutMs: ctx.timeoutMs },
          );
          assert.equal(prep.status, 200);
          const preparedBuf = Buffer.from(prep.json.image_base64, "base64");
          assert.ok(preparedBuf.equals(clean));

          await requestJson(`${ctx.apiUrl}/api/retinascope/captures/${goodCap.capture_id}/state`, {
            method: "POST",
            body: { state: "analyzing" },
            timeoutMs: ctx.timeoutMs,
          });
          const stream = await streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
            body: buildAnalyzePayload(preparedBuf, { lang: "en", is_from_phone: true }),
            timeoutMs: ctx.timeoutMs,
          });
          validateAnalyzeNdjson(stream);
          await requestJson(`${ctx.apiUrl}/api/retinascope/captures/${goodCap.capture_id}/state`, {
            method: "POST",
            body: { state: "completed" },
            timeoutMs: ctx.timeoutMs,
          });
        } finally {
          await requestJson(`${ctx.apiUrl}/api/retinascope/ready`, { method: "POST", timeoutMs: 5000 });
        }
      },
    },
    {
      id: "T4-4",
      tier: 4,
      feature: "F1+F2+F3",
      name: "Scenario 4: Clinical safety guardrail rejects HTML, black frame & blue gradient fail-closed",
      async run(ctx) {
        const nr = img.nonRetinalPngs();
        const cases = [
          { label: "htmlAsPng", buf: img.corruptBytes().htmlAsPng, expectedStatuses: [400] },
          { label: "solidBlack", buf: nr.solidBlack, expectedStatuses: [422] },
          { label: "blueGradient", buf: nr.blueGradient, expectedStatuses: [422] },
        ];
        for (const c of cases) {
          const mlRes = await requestJson(`${ctx.mlUrl}/inference`, {
            method: "POST",
            body: buildInferencePayload(c.buf, { lang: "en" }),
            timeoutMs: ctx.timeoutMs,
          });
          assert.ok(
            c.expectedStatuses.includes(mlRes.status),
            `ML guardrail expected ${c.expectedStatuses} for ${c.label}, got ${mlRes.status}`,
          );

          const gwRes = await streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
            body: buildAnalyzePayload(c.buf, { lang: "en" }),
            timeoutMs: ctx.timeoutMs,
          });
          assert.notEqual(gwRes.status, 200, `Gateway must fail closed on non-retinal ${c.label}`);
          assert.equal(gwRes.chunks.length, 0, "Rejected image must never emit local/done report chunks");
        }
      },
    },
    {
      id: "T4-5",
      tier: 4,
      feature: "F3+F5",
      name: "Scenario 5: Multidisciplinary Medical Advisory Council Grand Rounds -> Ask -> Audio Briefing",
      async run(ctx) {
        const png = img.loadTestImage("moderate_retina_1753_3.png");
        const inf = validateInferenceResponse(
          await requestJson(`${ctx.mlUrl}/inference`, {
            method: "POST",
            body: buildInferencePayload(png, { lang: "en", age: 65, sex: "male" }),
            timeoutMs: ctx.timeoutMs,
          }),
          { expectClinicalStatus: "CALCULATED", expectFusionStatus: "CALCULATED" },
        );
        const evidence = buildCouncilEvidence(inf, { age: 65, sex: "male" });
        const session = validateCouncilSession(
          await requestJson(`${ctx.apiUrl}/api/cardio/medical-council/deliberate`, {
            method: "POST",
            body: { evidence },
            timeoutMs: Math.max(ctx.timeoutMs, 90_000),
          }),
        );
        const ask = validateAskCouncil(
          await requestJson(`${ctx.apiUrl}/api/cardio/medical-council/ask`, {
            method: "POST",
            body: {
              question: "What medications or clinical follow-up should cardiology and pharmacy prioritize?",
              session,
              evidence,
            },
            timeoutMs: ctx.timeoutMs,
          }),
        );
        const tts = await requestJson(`${ctx.apiUrl}/api/cardio/tts`, {
          method: "POST",
          body: buildTtsPayload(session.round_4_synthesis.final_verdict || ask.supervisor_verdict, { lang: "en" }),
          timeoutMs: ctx.timeoutMs,
        });
        assert.equal(tts.status, 200);
        validateWavBase64(tts.json.audio_base64, "grand_rounds_briefing");
      },
    },
    {
      id: "T4-6",
      tier: 4,
      feature: "F4+F5+F7",
      name: "Scenario 6: Concurrent clinic burst (8x ping + 4x prepare + 4x analyze) with zero 5xx panics",
      async run(ctx) {
        const clean = img.fullFrameCleanJpeg(640, 640);
        const jpg = img.loadTestImage("001.jpg");

        const pings = Array.from({ length: 8 }, () =>
          requestJson(`${ctx.apiUrl}/api/health/ping`, { timeoutMs: ctx.timeoutMs }),
        );
        const preps = Array.from({ length: 4 }, () =>
          requestJson(`${ctx.mlUrl}/prepare-retinascope`, {
            method: "POST",
            body: buildPreparePayload(clean),
            timeoutMs: ctx.timeoutMs,
          }),
        );
        const analyses = Array.from({ length: 4 }, (_, idx) =>
          streamNdjson(`${ctx.apiUrl}/api/cardio/analyze`, {
            body: buildAnalyzePayload(jpg, { lang: "en", age: 50 + idx, sex: idx % 2 === 0 ? "male" : "female" }),
            timeoutMs: Math.max(ctx.timeoutMs, 120_000),
          }),
        );

        const [pingRes, prepRes, analyzeRes] = await Promise.all([
          Promise.all(pings),
          Promise.all(preps),
          Promise.all(analyses),
        ]);

        for (const p of pingRes) assert.equal(p.status, 200);
        for (const pr of prepRes) validatePrepareRetinaScope(pr, { expectUnchangedBytes: clean });
        for (const an of analyzeRes) validateAnalyzeNdjson(an);

        validateHealth(await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs }), {
          requireLoaded: true,
        });
      },
    },
    {
      id: "T4-7",
      tier: 4,
      feature: "F6a+F6b+F7",
      name: "Scenario 7: Full-stack decommissioned-email & manifest provenance audit across :5173/:3000/:8001",
      async run(ctx) {
        const html = await requestRaw(`${ctx.frontendUrl}/`, { timeoutMs: ctx.timeoutMs });
        assert.equal(html.status, 200);
        assert.equal(/type=["']email["']|email_status/i.test(html.text), false);

        const health = validateHealth(await requestJson(`${ctx.mlUrl}/health`, { timeoutMs: ctx.timeoutMs }), {
          requireLoaded: true,
        });
        assert.ok(Object.keys(health.model_manifest).length === 6);

        const gwEmail = await requestRaw(`${ctx.apiUrl}/api/cardio/email`, { method: "POST", body: "{}" });
        assert.equal(gwEmail.status, 404);
        const mlEmail = await requestRaw(`${ctx.mlUrl}/email`, { method: "POST", body: "{}" });
        assert.equal(mlEmail.status, 404);

        if (!ctx.isSelfTest) {
          const launcher = fs.readFileSync(path.join(img.REPO_ROOT, "start-cardiovision.sh"), "utf8");
          assert.ok(launcher.includes("CARDIO_ML_BACKEND"), "start-cardiovision.sh must support CARDIO_ML_BACKEND");
        }
        assertNoEmailKeys(health, "health");
      },
    },
  ];
}
