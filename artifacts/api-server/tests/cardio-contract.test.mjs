import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const base = path.resolve(import.meta.dirname, '..');
const repoRoot = path.resolve(base, '../..');
const openApiPath = path.resolve(repoRoot, 'lib/api-spec/openapi.yaml');

// Helper for finding free ephemeral port
async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

// Helper to poll until HTTP server is ready
async function waitFor(url) {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Server failed to start at: ${url}`);
}

function createMockGeminiServer() {
  const requests = [];
  let mode = 'normal'; // 'normal' | 'quota_error' | 'invalid_json' | 'truncated_insights' | 'server_error'

  const server = http.createServer(async (req, res) => {
    let rawBody = '';
    for await (const chunk of req) rawBody += chunk;
    const body = rawBody ? JSON.parse(rawBody) : {};
    requests.push({ method: req.method, url: req.url, body });

    if (mode === 'quota_error') {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        error: { code: 429, message: 'Resource exhausted: Gemini Quota Exceeded', status: 'RESOURCE_EXHAUSTED' }
      }));
      return;
    }
    if (mode === 'server_error') {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 500, message: 'Upstream Gemini failure' } }));
      return;
    }

    const contentsStr = JSON.stringify(body.contents ?? '');

    if (mode === 'invalid_json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'NOT_VALID_JSON_OUTPUT' }] } }]
      }));
      return;
    }

    if (mode === 'truncated_insights') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        candidates: [{
          content: {
            parts: [
              { thought: true, text: 'Internal thinking should be skipped' },
              { text: '{"clinical_insight":"Recovered retinal insight","cardio_link":"Recovered cardio link","advice":"Truncated' }
            ]
          }
        }]
      }));
      return;
    }

    let replyText = 'Mock Gemini default response';

    if (contentsStr.includes('Write a concise research report in')) {
      const isEn = contentsStr.includes('Write a concise research report in English');
      replyText = JSON.stringify({
        clinical_insight: isEn
          ? 'Retinal ConvNeXt-Tiny classification indicates Mild class with Grad-CAM attention.'
          : 'تشير الملاحظات الشبكية إلى استقرار نسبي في الأوعية.',
        cardio_link: isEn
          ? 'Exploratory RETFound scores are retrospective associations only.'
          : 'ارتباط استكشافي عبر RETFound وليس خطراً سريرياً.',
        advice: isEn
          ? 'Schedule dilated ophthalmic review.'
          : 'إجراء متابعة دورية بعد 6 أشهر.',
      });
    } else if (contentsStr.includes('Chief Medical Validator')) {
      replyText = JSON.stringify({
        is_match: true,
        confidence: 92,
        reasoning: 'تتوافق العلامات الشبكية المرئية مع التصنيف المحلي.',
      });
    } else if (contentsStr.includes('simulating a medical board discussion') || contentsStr.includes('يحاكي نقاشاً طبياً حياً')) {
      const isEn = contentsStr.includes('Dr. Qais');
      replyText = JSON.stringify(
        isEn
          ? [
              { doctor: 'Dr. Qais', message: 'Validated cardiac risk remains unavailable from retinal class.' },
              { doctor: 'Dr. Yara', message: 'Mild microaneurysm pattern requires slit-lamp confirmation.' },
              { doctor: 'Dr. Majd', message: 'Review current regimens with primary physician.' },
              { doctor: 'Dr. Mohammad', message: 'Recommend standard clinical ophthalmology follow-up.' },
            ]
          : [
              { doctor: 'د. قيس', message: 'الخطر القلبي المثبت غير متاح من فئة الشبكية.' },
              { doctor: 'د. يارا', message: 'يوصى بفحص قاع العين المباشر.' },
              { doctor: 'د. مجد', message: 'مراجعة الخطة العلاجية مع الطبيب المختص.' },
              { doctor: 'د. محمد', message: 'متابعة سريرية شاملة مع الرعاية الأولية.' },
            ]
      );
    } else if (contentsStr.includes('Translate the following JSON array of strings')) {
      const marker = 'Input: ';
      const textPart = body.contents?.[0]?.parts?.[0]?.text ?? '';
      const idx = textPart.indexOf(marker);
      const inputArr = idx >= 0 ? JSON.parse(textPart.slice(idx + marker.length)) : [];
      replyText = JSON.stringify(inputArr.map(t => `[TR] ${t}`));
    } else if (contentsStr.includes('VALIDATED SPECIALIST REVIEWS')) {
      replyText = JSON.stringify({
        consensus_agreements: ['Optical quality is usable for automated screening.', 'Exploratory retinal-vascular signals are retrospective only.'],
        active_disagreements: ['Metabolic laboratory panels are missing to clarify etiology.'],
        supported_findings: ['Automated retinal screening recorded Mild grade at 91.2% confidence.'],
        evidence_gaps: ['Lipid panel and longitudinal blood pressure missing.'],
        scientific_limitations: ['Retrospective associations are not prospective 10-year risk calculators.'],
        recommended_clinical_actions: ['Arrange dilated fundus exam and primary care evaluation.'],
        final_verdict: 'Council synthesis: confirm automated retinal screening findings clinically; cardiovascular associations remain retrospective only.',
      });
    } else if (contentsStr.includes('Return ONLY a single valid JSON object') && contentsStr.includes('three keys:')) {
      replyText = JSON.stringify({
        interpretation: 'Specialist evaluation grounded strictly in supplied canonical screening outputs and clinical limitations.',
        observations: ['Automated retinal screening requires in-person dilated confirmation.', 'Retrospective signals are exploratory research outputs only.'],
        limitation: 'Blood pressure, HbA1c, and lipid panels are absent.',
      });
    } else if (contentsStr.includes('Peer inquiry from') || contentsStr.includes('Clinician Question:')) {
      replyText = 'Specialist response grounded strictly in canonical evidence: automated screening outputs require in-person clinical correlation and missing metabolic panels prevent prospective risk stratification.';
    } else if (contentsStr.includes('Cardio Vision AI')) {
      replyText = 'Hello from your Cardio Vision AI consultant. Validated cardiac risk is unavailable; consult your physician.';
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      candidates: [{
        content: {
          parts: [
            { thought: true, text: '{"ignored_thought":true}' },
            { text: replyText },
          ]
        }
      }]
    }));
  });

  return {
    server,
    requests,
    setMode(next) { mode = next; },
    clearRequests() { requests.length = 0; },
  };
}

test('1. OpenAPI Specification Contract & Email Removal Alignment', async () => {
  assert.ok(fsSync.existsSync(openApiPath), 'lib/api-spec/openapi.yaml must exist');
  const yamlContent = await fs.readFile(openApiPath, 'utf8');

  const requiredPaths = [
    '/healthz',
    '/cardio/analyze',
    '/cardio/chat',
    '/cardio/voice',
    '/cardio/peer-review',
    '/cardio/cross-validation',
    '/cardio/translate',
    '/cardio/report/{id}',
    '/cardio/feedback',
    '/gemini/generate-image',
  ];

  for (const p of requiredPaths) {
    assert.ok(yamlContent.includes(p), `openapi.yaml must declare path: ${p}`);
  }

  const requiredSchemas = [
    'AnalyzeRetinaBody',
    'AnalysisStreamChunk',
    'CardioChatBody',
    'CardioPeerReviewBody',
    'CardioPeerReviewResponse',
    'CardioCrossValidationBody',
    'CardioTranslateBody',
    'CardioReportResponse',
    'CardioFeedbackBody',
  ];

  for (const s of requiredSchemas) {
    assert.ok(yamlContent.includes(s), `openapi.yaml must declare schema: ${s}`);
  }

  // Verify complete Email removal from OpenAPI contract
  for (const forbidden of ['/cardio/email', 'sendCardioEmail', 'CardioEmailBody', 'CardioEmailResponse', 'email_status']) {
    assert.ok(!yamlContent.includes(forbidden), `openapi.yaml must NOT contain removed Email symbol: ${forbidden}`);
  }

  // Verify CardioPeerReviewResponse matches migrated { discussion: [{ doctor, message }] } shape
  const peerSchemaIdx = yamlContent.indexOf('CardioPeerReviewResponse:');
  assert.ok(peerSchemaIdx >= 0);
  const peerSnippet = yamlContent.slice(peerSchemaIdx, peerSchemaIdx + 400);
  assert.ok(peerSnippet.includes('doctor:'), 'CardioPeerReviewResponse must include doctor field');
  assert.ok(peerSnippet.includes('message:'), 'CardioPeerReviewResponse must include message field');
});

test('2. End-to-End Gateway, Migrated Non-ML Services, Email Removal & Decryption', async () => {
  const reportsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cardiovision-reports-'));
  const apiPort = await freePort();
  const mlPort = await freePort();
  const geminiPort = await freePort();
  const api = `http://127.0.0.1:${apiPort}/api`;
  const encryptionKey = crypto.randomBytes(32).toString('hex');

  const mockGemini = createMockGeminiServer();
  const nonMlCallsToMockMl = [];
  const metadata = {
    quality: { class: "usable", confidence: 0.82, is_acceptable: true, all_probs: { good: 0.1, usable: 0.82, reject: 0.08 } },
    cvd_experimental: { image_retfound: { status: "available", research_only: true, targets: { CVD: { score_pct: 32.0 } } }, clinical_tabular: { status: "unavailable", reason: "required_inputs_missing" }, multimodal_fusion: { status: "unavailable", reason: "not_deployed" } },
    model_provenance: { dr: "verified-dr-architecture", eyeq: "verified-quality-checkpoint" },
    model_manifest: { dr: { architecture: "ConvNeXt-Tiny", checkpoint_sha256: "fixture-model-hash" } },
    segformer_summary: { lesion_count: 1, area_percent: 4.2, status: "ok" },
    visualization_provenance: { vessel: { source: "image-processing", model: null }, segformer: { source: "model", coordinate_system: "source-image" } },
    source_image: { sha256: "fixture-image-hash", width: 256, height: 256 },
  };

  // Mock ML service running on mlPort — ONLY owns /inference and /prepare-retinascope
  const mockMlServer = http.createServer(async (req, res) => {
    let rawBody = '';
    for await (const chunk of req) rawBody += chunk;

    if (req.url === '/inference') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        diagnosis: "Mild",
        confidence: 91.2,
        risk_percent: 28.4,
        risk_label: "منخفض (Low)",
        gradcam_base64: "data:image/jpeg;base64,bW9ja0dyYWRDYW0=",
        gradcam_status: "ok",
        yolo_status: "ok",
        vessel_base64: "data:image/jpeg;base64,mockVessel",
        yolo_base64: "data:image/jpeg;base64,mockYolo",
        yolo_boxes: [{ label: "optic_disc", confidence: 0.95, box: [100, 100, 200, 200] }],
        all_probs: { "Normal": 0.05, "Mild": 0.912, "Moderate": 0.03, "Severe": 0.008 },
        gemini_detections: [],
        ...metadata,
      }));
      return;
    }

    nonMlCallsToMockMl.push(req.url);
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `Non-ML endpoint ${req.url} must not be proxied to ML service` }));
  });

  await new Promise(resolve => mockMlServer.listen(mlPort, '127.0.0.1', resolve));
  await new Promise(resolve => mockGemini.server.listen(geminiPort, '127.0.0.1', resolve));

  const child = spawn(process.execPath, ['dist/index.mjs'], {
    cwd: base,
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: String(apiPort),
      RETINASCOPE_BIND_HOST: '127.0.0.1',
      RETINASCOPE_SHARED_SECRET: 'test-pairing-key-for-cardio-test',
      ML_SERVICE_URL: `http://127.0.0.1:${mlPort}`,
      GEMINI_API_KEY: 'test-mock-gemini-key',
      GEMINI_API_BASE_URL: `http://127.0.0.1:${geminiPort}`,
      ENCRYPTION_KEY: encryptionKey,
      REPORTS_DIR: reportsDir,
      CARDIO_ENABLE_LAN: "0",
      CARDIO_LOCAL_MEDGEMMA: "0",
      CARDIO_NETWORK_TRACE_PATH: path.join(reportsDir, "network.ndjson"),
      CARDIO_LOCAL_TEST_MODE: "1",
      CARDIO_RUNTIME_ID: "gateway-contract-fixture",
    }
  });

  try {
    await waitFor(`${api}/health/ping`);

    // --- Sub-test A: Email Route Removed & Input Validation ---
    const emailRouteRes = await fetch(`${api}/cardio/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'patient@example.com',
        diagnosis: 'Mild',
        risk_percent: null,
        explanation: 'x',
        cardio_link: 'y',
        advice: 'z',
      })
    });
    assert.equal(emailRouteRes.status, 404, 'POST /api/cardio/email must be removed (404)');

    const invalidTranslateRes = await fetch(`${api}/cardio/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_lang: 'en' })
    });
    assert.equal(invalidTranslateRes.status, 400, 'Translate should reject payload missing texts array');

    const invalidFeedbackRes = await fetch(`${api}/cardio/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reportId: 'only_id' })
    });
    assert.equal(invalidFeedbackRes.status, 400, 'Feedback should reject payload missing originalDiagnosis');

    // --- Sub-test B: Full NDJSON Streaming Flow (In-Process Gemini Insights + No Email) ---
    mockGemini.clearRequests();
    const analyzeRes = await fetch(`${api}/cardio/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/x-ndjson' },
      body: JSON.stringify({
        image_base64: 'mock_valid_retina_image_base64_data',
        lang: 'ar',
      })
    });

    assert.equal(analyzeRes.status, 200, 'Stream request must return 200 OK');
    assert.ok(analyzeRes.headers.get('content-type')?.includes('application/x-ndjson'), 'Must return NDJSON content type');

    const streamText = await analyzeRes.text();
    const lines = streamText.trim().split('\n').filter(Boolean);
    assert.ok(lines.length >= 3, `Expected at least 3 NDJSON chunks, got ${lines.length}`);

    const chunks = lines.map(l => JSON.parse(l));
    const localChunk = chunks.find(c => c.type === 'local');
    const insightsChunk = chunks.find(c => c.type === 'insights');
    const doneChunk = chunks.find(c => c.type === 'done');

    assert.ok(localChunk, 'Must emit local chunk');
    assert.equal(localChunk.diagnosis, "Mild");
    assert.equal(localChunk.confidence, 91.2);
    assert.equal(localChunk.risk_percent, null, 'Legacy retinal lookup risk must never reach the stream');
    assert.match(localChunk.risk_label, /Unavailable/);
    for (const [key, value] of Object.entries(metadata)) assert.deepEqual(localChunk[key], value, `${key} must survive gateway serialization`);
    assert.ok(localChunk.report_id, 'Local chunk must provide report_id');

    // Verify Gemini insights request included evidence and Grad-CAM JPEG inlineData
    assert.equal(mockGemini.requests.length, 1);
    const geminiInsightParts = mockGemini.requests[0].body.contents[0].parts;
    assert.ok(geminiInsightParts.some(p => p.text?.includes('convnext') || p.text?.includes('verified-dr-architecture') || p.text?.includes('cvd_research_branches')));
    assert.ok(geminiInsightParts.some(p => p.inlineData?.mimeType === 'image/jpeg' && p.inlineData?.data === 'bW9ja0dyYWRDYW0='));

    assert.ok(insightsChunk, 'Must emit insights chunk');
    assert.ok(insightsChunk.explanation.includes('Mild'), 'Insights must have English clinical explanation');
    assert.ok(insightsChunk.advice.includes('dilated ophthalmic review'), 'Insights must have English advice');
    assert.deepEqual(insightsChunk.risk_calculations, {}, 'Unverified LLM arithmetic must not reach the results');
    assert.deepEqual(insightsChunk.sources, []);
    assert.equal(insightsChunk.is_local_synthesis, false);

    assert.ok(doneChunk, 'Must emit done chunk');
    assert.ok(doneChunk.reportToken, 'Done chunk must provide reportToken');
    assert.equal(doneChunk.email_status, undefined, 'Done chunk must NOT carry email_status');

    // --- Sub-test C: Encrypted Persistence & Decryption Access Control ---
    const reportId = localChunk.report_id;
    const token = doneChunk.reportToken;

    const unauthRes = await fetch(`${api}/cardio/report/${reportId}`);
    assert.equal(unauthRes.status, 401);

    const fakeToken = crypto.randomBytes(16).toString('hex');
    const forbiddenRes = await fetch(`${api}/cardio/report/${reportId}?token=${fakeToken}`);
    assert.equal(forbiddenRes.status, 403);

    const validReportRes = await fetch(`${api}/cardio/report/${reportId}?token=${token}`);
    assert.equal(validReportRes.status, 200);
    const reportData = await validReportRes.json();
    assert.equal(reportData.id, reportId);
    assert.equal(reportData.diagnosis, "Mild");
    assert.equal(reportData._accessToken, undefined);
    assert.equal(reportData.risk_percent, null);
    for (const [key, value] of Object.entries(metadata)) assert.deepEqual(reportData[key], value);
    assert.ok((await fs.readFile(path.join(reportsDir, `${reportId}.json`), 'utf8')).includes(':'));

    const trace = await fs.readFile(path.join(reportsDir, 'network.ndjson'), 'utf8');
    assert.ok(!trace.includes(token));
    assert.ok(!trace.includes('mock_valid_retina_image_base64_data'));
    const ping = await (await fetch(`${api}/health/ping`)).json();
    assert.equal(ping.pid, child.pid);
    assert.equal(ping.runtime_id, 'gateway-contract-fixture');

    // Synthetic parser-overflow regression
    const oversizedValue = 'secret-canary-'.repeat(2000);
    const rawResponse = await new Promise((resolve, reject) => {
      const socket = net.connect(apiPort, '127.0.0.1');
      let response = '';
      socket.on('connect', () => socket.write(`GET /api/health/ping?token=hidden-overflow-token HTTP/1.1\r\nHost: localhost\r\nCookie: ${oversizedValue}\r\n\r\n`));
      socket.on('data', chunk => response += chunk);
      socket.on('end', () => resolve(response));
      socket.on('error', reject);
    });
    assert.match(rawResponse, /431 Request Header Fields Too Large/);
    const overflowTrace = await fs.readFile(path.join(reportsDir, 'network.ndjson'), 'utf8');
    assert.ok(!overflowTrace.includes('secret-canary-'));
    assert.ok(!overflowTrace.includes('hidden-overflow-token'));

    // --- Sub-test D: All 9 Migrated Non-ML Endpoints Contract Verification ---

    // 1. Truncated JSON repair in /llm-insights (skipping thought part)
    mockGemini.setMode('truncated_insights');
    const repairedRes = await fetch(`${api}/cardio/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/x-ndjson' },
      body: JSON.stringify({ image_base64: 'mock_data', lang: 'en' })
    });
    assert.equal(repairedRes.status, 200);
    const repairedChunks = (await repairedRes.text()).trim().split('\n').map(l => JSON.parse(l));
    const repairedInsights = repairedChunks.find(c => c.type === 'insights');
    assert.equal(repairedInsights.is_local_synthesis, false);
    assert.equal(repairedInsights.explanation, 'Recovered retinal insight');
    assert.equal(repairedInsights.cardio_link, 'Recovered cardio link');
    assert.ok(repairedInsights.advice.length > 0, 'Missing field filled from local fallback');
    mockGemini.setMode('normal');

    // 2. GET /api/cardio/llm-insights-stream SSE stub (English-only final release)
    const sseEnRes = await fetch(`${api}/cardio/llm-insights-stream?diagnosis=Mild&lang=en`);
    assert.equal(sseEnRes.status, 200);
    assert.ok(sseEnRes.headers.get('content-type')?.includes('text/event-stream'));
    const sseEnBody = await sseEnRes.text();
    assert.match(sseEnBody, /event: error/);
    assert.match(sseEnBody, /Use image analysis to generate an evidence-based report/);

    const sseFallbackRes = await fetch(`${api}/cardio/llm-insights-stream?diagnosis=Mild`);
    assert.equal(sseFallbackRes.status, 200);
    const sseFallbackBody = await sseFallbackRes.text();
    assert.match(sseFallbackBody, /event: error/);
    assert.match(sseFallbackBody, /Use image analysis to generate an evidence-based report/);

    // 3. POST /api/cardio/cross-validation (200, 502 invalid JSON, 503 upstream error, 400 >15MB)
    const cvRes = await fetch(`${api}/cardio/cross-validation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image_base64: 'data:image/jpeg;base64,bW9ja0ltYWdl',
        local_diagnosis: 'Mild',
        risk_percent: 99.9,
        yolo_findings: 'optic_disc',
        lang: 'ar',
      })
    });
    assert.equal(cvRes.status, 200);
    const cvData = await cvRes.json();
    assert.equal(cvData.is_match, true);
    assert.equal(cvData.confidence, 92);
    assert.ok(typeof cvData.reasoning === 'string' && cvData.reasoning.length > 0);

    mockGemini.setMode('invalid_json');
    const cvBadJsonRes = await fetch(`${api}/cardio/cross-validation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_base64: 'bW9jaw==', local_diagnosis: 'Mild', yolo_findings: 'none' })
    });
    assert.equal(cvBadJsonRes.status, 502);

    mockGemini.setMode('server_error');
    const cvErrRes = await fetch(`${api}/cardio/cross-validation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_base64: 'bW9jaw==', local_diagnosis: 'Mild', yolo_findings: 'none' })
    });
    assert.equal(cvErrRes.status, 503);
    mockGemini.setMode('normal');

    const oversizedB64 = 'A'.repeat(21 * 1024 * 1024);
    const cvTooBigRes = await fetch(`${api}/cardio/cross-validation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_base64: oversizedB64, local_diagnosis: 'Mild', yolo_findings: 'none' })
    });
    assert.equal(cvTooBigRes.status, 400);

    // 4. POST /api/cardio/chat (RAG + history assistant->model + 429 preservation)
    mockGemini.clearRequests();
    const chatRes = await fetch(`${api}/cardio/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'What does Mild mean?',
        diagnosis: 'Mild',
        history: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello!' }],
        lang: 'en',
      })
    });
    assert.equal(chatRes.status, 200);
    const chatData = await chatRes.json();
    assert.match(chatData.reply, /Cardio Vision AI consultant/);
    const chatReqContents = mockGemini.requests[0].body.contents;
    assert.ok(chatReqContents[0].parts[0].text.includes('[RETINAL RESEARCH CONTEXT]'));
    assert.equal(chatReqContents[3].role, 'model', 'assistant history role must map to Gemini model role');

    mockGemini.setMode('quota_error');
    const chatQuotaRes = await fetch(`${api}/cardio/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hi', lang: 'en' })
    });
    assert.equal(chatQuotaRes.status, 429, 'Chat must preserve 429 quota status for frontend detection');
    mockGemini.setMode('normal');

    // 5. POST /api/cardio/peer-review (4-doctor discussion + fallback)
    const peerRes = await fetch(`${api}/cardio/peer-review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diagnosis: 'Mild', risk_percent: 28.4, lang: 'en' })
    });
    assert.equal(peerRes.status, 200);
    const peerData = await peerRes.json();
    assert.equal(peerData.discussion.length, 4);
    assert.equal(peerData.discussion[0].doctor, 'Dr. Qais');
    assert.ok(peerData.discussion.every(d => typeof d.doctor === 'string' && typeof d.message === 'string'));

    mockGemini.setMode('server_error');
    const peerFallbackRes = await fetch(`${api}/cardio/peer-review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diagnosis: 'Mild', lang: 'en' })
    });
    assert.equal(peerFallbackRes.status, 200);
    const peerFallbackData = await peerFallbackRes.json();
    assert.equal(peerFallbackData.discussion[0].doctor, 'Chief Medical Officer');
    mockGemini.setMode('normal');

    // 6. POST /api/cardio/translate (normal, empty short-circuit, error fallback)
    const transRes = await fetch(`${api}/cardio/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: ['Hello doctor'], target_lang: 'ar' })
    });
    assert.equal(transRes.status, 200);
    const transData = await transRes.json();
    assert.equal(transData.translated_texts[0], '[TR] Hello doctor');

    mockGemini.clearRequests();
    const emptyTransRes = await fetch(`${api}/cardio/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: [], target_lang: 'ar' })
    });
    assert.equal(emptyTransRes.status, 200);
    assert.deepEqual((await emptyTransRes.json()).translated_texts, []);
    assert.equal(mockGemini.requests.length, 0, 'Empty texts array must short-circuit without calling Gemini');

    mockGemini.setMode('server_error');
    const fallbackTransRes = await fetch(`${api}/cardio/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: ['Original text'], target_lang: 'ar' })
    });
    assert.equal(fallbackTransRes.status, 200);
    assert.deepEqual((await fallbackTransRes.json()).translated_texts, ['Original text']);
    mockGemini.setMode('normal');

    // 7. POST /api/cardio/medical-council/deliberate (4 rounds, 8 passes)
    mockGemini.clearRequests();
    const deliberateRes = await fetch(`${api}/cardio/medical-council/deliberate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        evidence: {
          diagnosis: 'Mild',
          confidence: 91.2,
          quality: { status: 'PASS', quality_label: 'Usable', confidence: 0.82 },
          cvd_experimental: metadata.cvd_experimental,
        }
      })
    });
    assert.equal(deliberateRes.status, 200);
    const councilSession = await deliberateRes.json();
    assert.match(councilSession.session_id, /^council_[0-9a-f]{12}$/);
    assert.deepEqual(
      Object.keys(councilSession.round_1_assessments).sort(),
      ['cardiologist', 'internist', 'ophthalmologist', 'pharmacist']
    );
    assert.equal(councilSession.round_2_challenges.length, 2);
    assert.equal(councilSession.round_3_reconciliations.length, 2);
    assert.ok(councilSession.round_4_synthesis.final_verdict.includes('Council synthesis'));
    assert.equal(councilSession.participating_agents.length, 5);
    assert.equal(councilSession.model_identifier, 'gemini-3.8-flash');
    assert.equal(councilSession.provider_called, 'google.genai');
    assert.equal(councilSession.generation_status, 'COMPLETED');
    assert.equal(councilSession.execution_telemetry.rounds_executed, 4);
    assert.equal(councilSession.execution_telemetry.specialist_passes, 7);
    assert.equal(mockGemini.requests.length, 7, 'Deliberation must execute 7 specialist/CMO passes');

    // 8. POST /api/cardio/medical-council/ask (keyword routing + CMO verdict)
    const askRes = await fetch(`${api}/cardio/medical-council/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'How do the retina lesions relate to heart risk?',
        session: councilSession,
        evidence: { diagnosis: 'Mild', confidence: 91.2 }
      })
    });
    assert.equal(askRes.status, 200);
    const askData = await askRes.json();
    assert.deepEqual(askData.targeted_specialists, ['Retina Specialist (Simulated AI)', 'Cardiologist (Simulated AI)']);
    assert.equal(askData.specialist_replies.length, 2);
    assert.ok(askData.supervisor_verdict.length > 0);
    assert.ok(askData.limitations.length > 0);

    // 9. POST /api/cardio/tts (real macOS /usr/bin/swift siri_tts.swift + empty rejection)
    const emptyTtsRes = await fetch(`${api}/cardio/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '*** # _', lang: 'en' })
    });
    assert.equal(emptyTtsRes.status, 400);

    if (process.platform === 'darwin' && fsSync.existsSync('/usr/bin/swift')) {
      const ttsRes = await fetch(`${api}/cardio/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: '**1. CardioVision** test: mild findings.', lang: 'en' })
      });
      assert.equal(ttsRes.status, 200, 'Siri TTS must succeed on macOS');
      const ttsData = await ttsRes.json();
      assert.ok(typeof ttsData.audio_base64 === 'string' && ttsData.audio_base64.length > 100);
      const wavBuf = Buffer.from(ttsData.audio_base64, 'base64');
      assert.equal(wavBuf.subarray(0, 4).toString('ascii'), 'RIFF');
      assert.equal(wavBuf.subarray(8, 12).toString('ascii'), 'WAVE');
      assert.ok(wavBuf.length > 44);
    }

    // --- Sub-test E: Downstream Resilience (Local Evidence Fallback + Retry Recovery) ---
    mockGemini.setMode('quota_error');
    const fallbackAnalyzeRes = await fetch(`${api}/cardio/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/x-ndjson' },
      body: JSON.stringify({ image_base64: 'mock_data', lang: 'en' })
    });
    assert.equal(fallbackAnalyzeRes.status, 200);
    const fallbackText = await fallbackAnalyzeRes.text();
    const fallbackChunks = fallbackText.trim().split('\n').map(l => JSON.parse(l));
    const fallbackInsights = fallbackChunks.find(c => c.type === 'insights');
    assert.ok(fallbackInsights, 'Must still emit insights chunk during Gemini failure');
    assert.ok(fallbackInsights.explanation.includes('Mild'), 'Must synthesize retinal findings from model');
    assert.ok(fallbackInsights.cardio_link.includes('RETFound') || fallbackInsights.cardio_link.includes('cardiovascular'));
    assert.equal(fallbackInsights.is_local_synthesis, true);
    assert.ok(fallbackInsights.llm_error && (fallbackInsights.llm_error.includes('429') || fallbackInsights.llm_error.includes('Quota')));
    assert.ok(fallbackInsights.advice.length > 0);

    mockGemini.setMode('normal');
    const retryRes = await fetch(`${api}/cardio/retry-insights`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ report_id: reportId, token: token, lang: 'ar' })
    });
    assert.equal(retryRes.status, 200);
    const retryData = await retryRes.json();
    assert.equal(retryData.success, true);
    assert.equal(retryData.insights.is_local_synthesis, false);
    assert.ok(retryData.insights.clinical_insight.includes('تشير الملاحظات'));

    // Prove zero non-ML routes hit mockMlServer
    assert.deepEqual(nonMlCallsToMockMl, [], 'api-server must NEVER proxy migrated non-ML routes to ML_SERVICE_URL');
  } finally {
    child.kill();
    mockMlServer.close();
    mockGemini.server.close();
    await fs.rm(reportsDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('3. Unconfigured Gemini Credentials Contract (503 & Local Synthesis Fallback)', async () => {
  const reportsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cardiovision-nokey-'));
  const apiPort = await freePort();
  const mlPort = await freePort();
  const api = `http://127.0.0.1:${apiPort}/api`;
  const encryptionKey = crypto.randomBytes(32).toString('hex');

  const mockMlServer = http.createServer(async (req, res) => {
    for await (const _chunk of req) {}
    if (req.url === '/inference') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        diagnosis: 'Normal',
        confidence: 95.0,
        risk_percent: null,
        risk_label: 'Unavailable',
        gradcam_base64: '',
        gradcam_status: 'unavailable',
        yolo_status: 'unavailable',
        vessel_base64: '',
        cvd_experimental: { targets: { CVD: { score: 0.142 } } },
      }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve => mockMlServer.listen(mlPort, '127.0.0.1', resolve));

  const child = spawn(process.execPath, ['dist/index.mjs'], {
    cwd: base,
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: String(apiPort),
      RETINASCOPE_BIND_HOST: '127.0.0.1',
      RETINASCOPE_SHARED_SECRET: 'test-pairing-key-for-nokey-test',
      ML_SERVICE_URL: `http://127.0.0.1:${mlPort}`,
      CARDIO_PACKAGED: '1',
      CARDIO_USER_ENV_PATH: path.join(reportsDir, 'nonexistent.env'),
      GEMINI_API_KEY: '',
      GOOGLE_API_KEY: '',
      VITE_GEMINI_LIVE_API_KEY: '',
      GEMINI_API_BASE_URL: '',
      ENCRYPTION_KEY: encryptionKey,
      REPORTS_DIR: reportsDir,
      CARDIO_ENABLE_LAN: '0',
      CARDIO_LOCAL_TEST_MODE: '1',
    }
  });

  try {
    await waitFor(`${api}/health/ping`);

    const cvRes = await fetch(`${api}/cardio/cross-validation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_base64: 'bW9jaw==', local_diagnosis: 'Normal', yolo_findings: 'none' })
    });
    assert.equal(cvRes.status, 503);

    const chatRes = await fetch(`${api}/cardio/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'hello', lang: 'en' })
    });
    assert.equal(chatRes.status, 503);

    const peerRes = await fetch(`${api}/cardio/peer-review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diagnosis: 'Normal', lang: 'en' })
    });
    assert.equal(peerRes.status, 503);

    const delibRes = await fetch(`${api}/cardio/medical-council/deliberate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ evidence: { diagnosis: 'Normal' } })
    });
    assert.equal(delibRes.status, 503);

    const askRes = await fetch(`${api}/cardio/medical-council/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'heart risk?', evidence: { diagnosis: 'Normal' } })
    });
    assert.equal(askRes.status, 503);

    // /analyze falls back to local synthesis and handles score -> score*100 conversion (14.2%)
    const analyzeRes = await fetch(`${api}/cardio/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/x-ndjson' },
      body: JSON.stringify({ image_base64: 'mock_data', lang: 'en' })
    });
    assert.equal(analyzeRes.status, 200);
    const chunks = (await analyzeRes.text()).trim().split('\n').map(l => JSON.parse(l));
    const insights = chunks.find(c => c.type === 'insights');
    assert.equal(insights.is_local_synthesis, true);
    assert.equal(insights.llm_error, 'Gemini client is not configured');
    assert.ok(insights.cardio_link.includes('14.2%'), 'Local synthesis must convert raw 0..1 score to percentage');
  } finally {
    child.kill();
    mockMlServer.close();
    await fs.rm(reportsDir, { recursive: true, force: true }).catch(() => {});
  }
});
