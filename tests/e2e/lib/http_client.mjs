import crypto from "node:crypto";
import http from "node:http";

export function sha256Hex(bufferOrString) {
  return crypto.createHash("sha256").update(bufferOrString).digest("hex");
}

export function resolveConfig(overrides = {}) {
  return {
    mlUrl: (overrides.mlUrl || process.env.E2E_ML_URL || "http://127.0.0.1:8001").replace(/\/+$/, ""),
    apiUrl: (overrides.apiUrl || process.env.E2E_API_URL || "http://127.0.0.1:3000").replace(/\/+$/, ""),
    frontendUrl: (overrides.frontendUrl || process.env.E2E_FRONTEND_URL || "http://127.0.0.1:5173").replace(/\/+$/, ""),
    timeoutMs: Number(overrides.timeoutMs || process.env.E2E_TIMEOUT_MS || 60_000),
  };
}

export async function requestRaw(url, { method = "GET", headers = {}, body, timeoutMs = 60_000 } = {}) {
  const start = Date.now();
  const finalHeaders = { ...headers };
  let finalBody = body;

  if (body !== undefined && body !== null && typeof body === "object" && !Buffer.isBuffer(body) && !(body instanceof Uint8Array)) {
    if (!finalHeaders["content-type"] && !finalHeaders["Content-Type"]) {
      finalHeaders["content-type"] = "application/json";
    }
    finalBody = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, {
      method,
      headers: finalHeaders,
      body: finalBody,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const elapsed = Date.now() - start;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`HTTP ${method} ${url} failed after ${elapsed}ms: ${msg}`);
  }

  const ab = await res.arrayBuffer();
  const buffer = Buffer.from(ab);
  const text = buffer.toString("utf8");
  let json = null;
  if (text.length > 0) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return {
    status: res.status,
    headers: Object.fromEntries(res.headers.entries()),
    buffer,
    text,
    json,
    durationMs: Date.now() - start,
  };
}

export async function requestJson(url, opts = {}) {
  const headers = { accept: "application/json", ...(opts.headers || {}) };
  return requestRaw(url, { ...opts, headers });
}

export async function streamNdjson(url, { method = "POST", headers = {}, body, timeoutMs = 120_000 } = {}) {
  const start = Date.now();
  const finalHeaders = { accept: "application/x-ndjson, application/json", ...headers };
  let finalBody = body;
  if (body !== undefined && body !== null && typeof body === "object" && !Buffer.isBuffer(body)) {
    if (!finalHeaders["content-type"] && !finalHeaders["Content-Type"]) {
      finalHeaders["content-type"] = "application/json";
    }
    finalBody = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, {
      method,
      headers: finalHeaders,
      body: finalBody,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const elapsed = Date.now() - start;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`NDJSON ${method} ${url} failed after ${elapsed}ms: ${msg}`);
  }

  const resHeaders = Object.fromEntries(res.headers.entries());
  if (!res.ok || !res.body) {
    const rawText = await res.text().catch(() => "");
    let json = null;
    try {
      json = rawText ? JSON.parse(rawText) : null;
    } catch {
      json = null;
    }
    return {
      status: res.status,
      headers: resHeaders,
      chunks: [],
      rawText,
      json,
      durationMs: Date.now() - start,
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let rawText = "";
  const chunks = [];

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    const part = decoder.decode(value, { stream: true });
    rawText += part;
    buf += part;
    let nlIdx;
    while ((nlIdx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nlIdx).trim();
      buf = buf.slice(nlIdx + 1);
      if (line.length > 0) {
        chunks.push(JSON.parse(line));
      }
    }
  }
  const tail = (buf + decoder.decode()).trim();
  if (tail.length > 0) {
    chunks.push(JSON.parse(tail));
  }

  return {
    status: res.status,
    headers: resHeaders,
    chunks,
    rawText,
    json: null,
    durationMs: Date.now() - start,
  };
}

export async function readSseEvents(url, { maxEvents = 1, timeoutMs = 10_000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`SSE timeout after ${timeoutMs}ms`)), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { accept: "text/event-stream" },
      signal: controller.signal,
    });
    const resHeaders = Object.fromEntries(res.headers.entries());
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => "");
      return { status: res.status, headers: resHeaders, events: [], text };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    const events = [];
    while (events.length < maxEvents) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let sepIdx;
      while ((sepIdx = buf.indexOf("\n\n")) !== -1) {
        const rawBlock = buf.slice(0, sepIdx);
        buf = buf.slice(sepIdx + 2);
        if (!rawBlock.trim() || rawBlock.trim().startsWith(":")) continue;
        let eventName = "message";
        const dataLines = [];
        for (const line of rawBlock.split("\n")) {
          if (line.startsWith("event:")) eventName = line.slice(6).trim();
          else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
        }
        const dataStr = dataLines.join("\n");
        let parsed = dataStr;
        try {
          parsed = JSON.parse(dataStr);
        } catch {
          // keep string
        }
        events.push({ event: eventName, data: parsed });
        if (events.length >= maxEvents) break;
      }
    }
    controller.abort();
    await reader.cancel().catch(() => {});
    return { status: res.status, headers: resHeaders, events };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`SSE ${url} timed out after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Performs a raw HTTP/1.1 WebSocket Upgrade probe so we can deterministically
 * observe pre-upgrade rejections (e.g. 401 Unauthorized, 429 Too Many Requests)
 * or 101 Switching Protocols without crashing on Node WebSocket client exceptions.
 */
export function probeWsUpgradeRaw(baseHttpUrl, wsPath, { timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(wsPath, baseHttpUrl);
    const key = crypto.randomBytes(16).toString("base64");
    const req = http.request({
      hostname: parsed.hostname,
      port: Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80)),
      path: `${parsed.pathname}${parsed.search}`,
      method: "GET",
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": key,
      },
      timeout: timeoutMs,
    });

    req.on("upgrade", (res, socket) => {
      socket.destroy();
      resolve({ statusCode: res.statusCode ?? 101, upgraded: true, headers: res.headers });
    });

    req.on("response", (res) => {
      res.resume();
      resolve({ statusCode: res.statusCode ?? 0, upgraded: false, headers: res.headers });
    });

    req.on("timeout", () => {
      req.destroy(new Error(`WS upgrade probe timed out after ${timeoutMs}ms`));
    });

    req.on("error", (err) => {
      reject(err);
    });

    req.end();
  });
}

// ============================================================================
// Canonical Request Payload Builders
// ============================================================================

export function toBase64(bufferOrBase64) {
  return Buffer.isBuffer(bufferOrBase64) ? bufferOrBase64.toString("base64") : String(bufferOrBase64);
}

export function buildPreparePayload(imageBufferOrBase64) {
  return { image_base64: toBase64(imageBufferOrBase64) };
}

export function buildInferencePayload(
  imageBufferOrBase64,
  { lang = "en", is_from_phone = false, age = null, sex = null } = {},
) {
  const payload = {
    image_base64: toBase64(imageBufferOrBase64),
    lang,
    is_from_phone,
  };
  if (age !== undefined) payload.age = age;
  if (sex !== undefined) payload.sex = sex;
  return payload;
}

export function buildAnalyzePayload(
  imageBufferOrBase64,
  { lang = "en", is_from_phone = false, age, sex, extra = {} } = {},
) {
  const payload = {
    image_base64: toBase64(imageBufferOrBase64),
    lang,
    is_from_phone,
    ...extra,
  };
  if (age !== undefined && age !== null) payload.age = age;
  if (sex !== undefined && sex !== null) payload.sex = sex;
  return payload;
}

export function buildRetinascopeCapturePayload(
  jpegBuffer,
  {
    captureId = `e2e_cap_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
    deviceId = "e2e-iphone-15",
    imageSha256 = sha256Hex(jpegBuffer),
    imageMime = "image/jpeg",
    protocolVersion = 2,
    metadata = {
      image_role: "camera-original",
      processing_profile: "fundus-original-v1",
    },
  } = {},
) {
  return {
    protocol_version: protocolVersion,
    capture_id: captureId,
    image_sha256: imageSha256,
    image_mime: imageMime,
    image_base64: jpegBuffer.toString("base64"),
    device_id: deviceId,
    metadata,
  };
}

export function buildCouncilEvidence(inferenceResponse, { age = null, sex = null } = {}) {
  return {
    diagnosis: inferenceResponse.diagnosis,
    confidence: inferenceResponse.confidence,
    quality: inferenceResponse.quality,
    cvd_experimental: inferenceResponse.cvd_experimental,
    segformer_summary: inferenceResponse.segformer_summary,
    yolo_boxes: inferenceResponse.yolo_boxes ?? [],
    model_provenance: inferenceResponse.model_provenance,
    clinical_inputs: { age, sex },
  };
}

export function buildChatPayload({
  message,
  diagnosis = "Moderate",
  risk_percent = null,
  explanation = "Retinal screening findings",
  advice = "Ophthalmic follow-up",
  history = [],
  lang = "en",
} = {}) {
  return { message, diagnosis, risk_percent, explanation, advice, history, lang };
}

export function buildTranslatePayload(texts, target_lang = "ar") {
  return { texts, target_lang };
}

export function buildCrossValidationPayload(
  imageBufferOrBase64,
  { local_diagnosis = "Moderate", risk_percent = null, yolo_findings = "Microaneurysms", lang = "en" } = {},
) {
  return {
    image_base64: toBase64(imageBufferOrBase64),
    local_diagnosis,
    risk_percent,
    yolo_findings,
    lang,
  };
}

export function buildPeerReviewPayload({
  diagnosis = "Moderate",
  risk_percent = null,
  explanation = "Moderate NPDR signs",
  lang = "en",
  yolo_boxes = [],
  imageBufferOrBase64,
} = {}) {
  const body = { diagnosis, risk_percent, explanation, lang, yolo_boxes };
  if (imageBufferOrBase64) body.image_base64 = toBase64(imageBufferOrBase64);
  return body;
}

export function buildTtsPayload(text, { voice = "Siri Voice 4", lang = null } = {}) {
  const payload = { text, voice };
  if (lang !== null && lang !== undefined) payload.lang = lang;
  return payload;
}

export function buildFeedbackPayload({
  reportId,
  originalDiagnosis,
  doctorCorrection = "Moderate",
  doctorNotes = "E2E verification note",
}) {
  return { reportId, originalDiagnosis, doctorCorrection, doctorNotes };
}

export function buildRetryInsightsPayload({ report_id, token, lang = "en" }) {
  return { report_id, token, lang };
}
