import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import {
  fullFrameCleanJpeg,
  borderedFundusJpeg,
  blurryFundusJpeg,
  glareFundusJpeg,
  nonRetinalPngs,
  loadTestImage,
  encodeJpeg,
} from "./image_gen.mjs";

function readBody(req, maxBytes = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error("Payload too large"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res, status, obj) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function parseImageHeader(buf) {
  if (buf.length < 16) return null;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    if (buf.length < 26) return null;
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    const colorType = buf[25];
    return { format: "PNG", width, height, colorType };
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9) {
    let pos = 2;
    let hasExifOrientation6 = false;
    let width = 0;
    let height = 0;
    while (pos + 4 <= buf.length) {
      if (buf[pos] !== 0xff) break;
      const marker = buf[pos + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8)) {
        pos += 2;
        continue;
      }
      const len = buf.readUInt16BE(pos + 2);
      if (pos + 2 + len > buf.length) return null;
      if (marker === 0xe1 && len >= 20 && buf.toString("ascii", pos + 4, pos + 8) === "Exif") {
        // Check for Orientation=6 marker in our TIFF IFD0
        const seg = buf.subarray(pos + 4, pos + 2 + len);
        if (seg.includes(Buffer.from([0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x00]))) {
          hasExifOrientation6 = true;
        }
      }
      if (marker === 0xc0 || marker === 0xc2) {
        height = buf.readUInt16BE(pos + 5);
        width = buf.readUInt16BE(pos + 7);
      }
      pos += 2 + len;
    }
    if (width <= 0 || height <= 0) return null;
    return { format: "JPEG", width, height, hasExifOrientation6 };
  }
  return null;
}

function buildValidPcmWavBase64(durationMs = 150, sampleRate = 24000) {
  const numSamples = Math.floor((sampleRate * durationMs) / 1000);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34); // 16-bit
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 4000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf.toString("base64");
}

function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function listenServer(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve(addr.port);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
    if (typeof server.closeAllConnections === "function") {
      server.closeAllConnections();
    }
  });
}

export async function startSelfTestFixture() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cardio-e2e-selftest-"));
  const reportsDir = path.join(tmpDir, "reports");
  const capturesDir = path.join(tmpDir, "captures");
  await fs.mkdir(reportsDir, { recursive: true });
  await fs.mkdir(capturesDir, { recursive: true });

  const encKey = crypto.randomBytes(32);
  const runtimeId = crypto.randomUUID();
  const pairingSecret = crypto.randomBytes(24).toString("hex");
  const wavB64 = buildValidPcmWavBase64();

  // Known synthetic hashes for deterministic optical rejection in mock
  const knownBlurrySha = sha256Hex(blurryFundusJpeg(640, 640));
  const knownGlareSha = sha256Hex(glareFundusJpeg(640, 640));
  const knownFullCleanSha = sha256Hex(fullFrameCleanJpeg(640, 640));
  const knownBorderedSha = sha256Hex(borderedFundusJpeg(800, 1000));
  const nr = nonRetinalPngs();
  const knownNonRetinalShas = new Set([
    sha256Hex(nr.solidBlack),
    sha256Hex(nr.blueGradient),
    sha256Hex(nr.uncorrelatedNoise),
  ]);
  const overlaySampleB64 = fullFrameCleanJpeg(256, 256).toString("base64");

  const manifest = {
    eyeq: { model: "ConvNeXt-Tiny (EyeQ)", path: "eyeq.mlpackage", sha256: "a".repeat(64), status: "READY", precision: "fp16" },
    eyepacs: { model: "ConvNeXt-Tiny (EyePACS Arm_4 448px)", path: "eyepacs.mlpackage", sha256: "b".repeat(64), status: "READY", precision: "fp32" },
    segformer: { model: "SegFormer-B0 (FGADR)", path: "segformer.mlpackage", sha256: "c".repeat(64), status: "READY", precision: "fp16" },
    yolo: { model: "yolo11x (Retinal Findings)", path: "yolo11x.mlpackage", sha256: "d".repeat(64), status: "READY", precision: "fp32" },
    cvd_clinical: { model: "Clinical-only MLP (GELU, fold 0)", path: "clinical_head.json", sha256: "e".repeat(64), status: "READY", precision: "fp32" },
    retfound: { model: "RETFound ViT-Large (Nature CFP + LoRA fold 0)", path: "retfound.mlpackage", sha256: "f".repeat(64), status: "READY", precision: "fp16" },
  };

  // -------------------------------------------------------------------------
  // 1. Ephemeral Rust ML Server (:8001 mock)
  // -------------------------------------------------------------------------
  const mlServer = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (req.method === "GET" && url.pathname === "/health") {
        return sendJson(res, 200, {
          status: "ok",
          model_loaded: true,
          model_loading: false,
          device: "coreml-ane",
          llm_configured: false,
          llm_key_count: 0,
          pid: process.pid,
          runtime_id: runtimeId,
          model_status: Object.fromEntries(Object.keys(manifest).map((k) => [k, "READY"])),
          model_manifest: manifest,
        });
      }

      if (url.pathname === "/inference" && req.method !== "POST") {
        return sendJson(res, 405, { detail: "Method Not Allowed" });
      }
      if (url.pathname === "/prepare-retinascope" && req.method !== "POST") {
        return sendJson(res, 405, { detail: "Method Not Allowed" });
      }

      if (req.method === "POST" && url.pathname === "/prepare-retinascope") {
        const raw = await readBody(req);
        let body;
        try {
          body = JSON.parse(raw.toString("utf8"));
        } catch {
          return sendJson(res, 400, { detail: "Invalid JSON" });
        }
        if (!body || typeof body.image_base64 !== "string") {
          return sendJson(res, 422, { detail: "Missing image_base64" });
        }
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(body.image_base64) || body.image_base64.length % 4 !== 0) {
          return sendJson(res, 400, { detail: "invalid-original" });
        }
        const imgBuf = Buffer.from(body.image_base64, "base64");
        if (imgBuf.length === 0 || imgBuf.length > 15 * 1024 * 1024) {
          return sendJson(res, 422, { detail: "original-size" });
        }
        const info = parseImageHeader(imgBuf);
        if (!info) {
          return sendJson(res, 422, { detail: "unreadable-jpeg" });
        }
        if (info.format !== "JPEG" || info.width * info.height > 36_000_000) {
          return sendJson(res, 422, { detail: "original-format-or-dimensions" });
        }
        if (Math.min(info.width, info.height) < 256) {
          return sendJson(res, 422, { detail: "resolution-too-low" });
        }
        const rawSha = sha256Hex(imgBuf);
        if (rawSha === knownBlurrySha || rawSha === knownGlareSha) {
          return sendJson(res, 422, { detail: "fundus-quality-low" });
        }

        let outB64 = body.image_base64;
        let roiBox = [0, 0, info.width, info.height];
        if (rawSha === knownFullCleanSha && !info.hasExifOrientation6) {
          // Exact byte preservation
          roiBox = [0, 0, 640, 640];
          outB64 = body.image_base64;
        } else if (rawSha === knownBorderedSha) {
          roiBox = [105, 165, 696, 836];
          outB64 = fullFrameCleanJpeg(591, 671).toString("base64");
        } else if (info.hasExifOrientation6) {
          roiBox = [60, 17, 463, 507];
          outB64 = fullFrameCleanJpeg(403, 490).toString("base64");
        } else {
          roiBox = [17, 49, Math.max(241, info.width - 5), Math.max(273, info.height - 60)];
          outB64 = fullFrameCleanJpeg(roiBox[2] - roiBox[0], roiBox[3] - roiBox[1]).toString("base64");
        }

        return sendJson(res, 200, {
          image_base64: outB64,
          image_mime: "image/jpeg",
          roi_box: roiBox,
          quality: {
            profile: "fundus-original-v1",
            field_fraction: 0.7465,
            field_fill: 0.7866,
            brightness: 88.51,
            clipped_fraction: 0.0,
            glare_fraction: 0.0,
            laplacian_variance: 5941.27,
            orientation_normalized: true,
            upscaled: false,
          },
        });
      }

      if (req.method === "POST" && url.pathname === "/inference") {
        if (req.headers["x-e2e-inject"] === "ml-503") {
          return sendJson(res, 503, { detail: "Simulated CoreML model unavailable" });
        }
        const raw = await readBody(req);
        let body;
        try {
          body = JSON.parse(raw.toString("utf8"));
        } catch {
          return sendJson(res, 400, { detail: "Malformed JSON body" });
        }
        if (!body || typeof body.image_base64 !== "string") {
          return sendJson(res, 422, { detail: "image_base64 is required" });
        }
        if (body.image_base64.length > 20_971_520) {
          return sendJson(res, 422, { detail: "Image too large. Max allowed: 15MB" });
        }
        const lang = body.lang === "en" ? "en" : "ar";
        if (
          body.image_base64.length === 0 ||
          !/^[A-Za-z0-9+/]*={0,2}$/.test(body.image_base64) ||
          body.image_base64.length % 4 !== 0
        ) {
          return sendJson(res, 400, {
            detail: lang === "en" ? "Invalid image: invalid base64" : "الصورة غير صالحة: base64",
          });
        }
        const imgBuf = Buffer.from(body.image_base64, "base64");
        const info = parseImageHeader(imgBuf);
        if (!info) {
          return sendJson(res, 400, {
            detail: lang === "en" ? "Invalid image: cannot identify image file" : "الصورة غير صالحة: ملف تالف",
          });
        }
        if (Math.min(info.width, info.height) < 64 || Math.max(info.width, info.height) / Math.min(info.width, info.height) > 4) {
          return sendJson(res, 422, {
            detail: "Image rejected: uninterpretable or non-retinal image (dimensions_or_aspect_invalid)",
          });
        }
        const imgSha = sha256Hex(imgBuf);
        if (knownNonRetinalShas.has(imgSha) || imgSha === knownBlurrySha) {
          return sendJson(res, 422, {
            detail: "Image rejected: uninterpretable or non-retinal image (non_retinal_or_ungradable)",
          });
        }

        const allProbs = {
          Normal: 0.12,
          Mild: 0.10,
          Moderate: 0.68,
          Severe: 0.07,
          Proliferative: 0.03,
        };
        const diagnosis = "Moderate";
        const confidence = allProbs[diagnosis] * 100.0;
        const sourceSha = sha256Hex(Buffer.from(`${imgSha}:${info.width}x${info.height}`));

        // ClinicalHead + Smart Late Fusion
        const imgTargets = {
          CVD: { score: 0.24, score_pct: 24.0, description: "Cardiovascular Disease indicator" },
          CAD: { score: 0.18, score_pct: 18.0, description: "Coronary Artery Disease" },
          Stroke: { score: 0.15, score_pct: 15.0, description: "Stroke" },
        };
        let clinicalTabular;
        let multimodalFusion = {
          status: "UNAVAILABLE",
          model: "Smart Late Fusion",
          reason: "Requires both image and valid clinical inputs",
        };

        const age = body.age;
        const sex = body.sex;
        if (age === null || age === undefined || sex === null || sex === undefined) {
          clinicalTabular = {
            status: "NOT_PROVIDED",
            reason: "Age and Sex variables are required for clinical association evaluation.",
            is_experimental: true,
          };
        } else {
          const ageNum = Number(age);
          const sexNorm = String(sex).trim().toLowerCase();
          if (!Number.isFinite(ageNum) || ageNum < 0 || ageNum > 120 || !["male", "female"].includes(sexNorm)) {
            clinicalTabular = {
              status: "ERROR",
              error: "Clinical age/sex outside supported input domain",
              is_experimental: true,
            };
          } else {
            const cScore = Math.min(0.95, Math.max(0.05, Number((0.15 + (ageNum / 120) * 0.5 + (sexNorm === "male" ? 0.05 : 0)).toFixed(4))));
            const clinTargets = {
              CVD: { score: cScore, score_pct: Number((cScore * 100).toFixed(1)), description: "Cardiovascular Disease indicator" },
              CAD: { score: Number((cScore * 0.8).toFixed(4)), score_pct: Number((cScore * 80).toFixed(1)), description: "Coronary Artery Disease" },
              Stroke: { score: Number((cScore * 0.6).toFixed(4)), score_pct: Number((cScore * 60).toFixed(1)), description: "Stroke" },
            };
            clinicalTabular = {
              status: "CALCULATED",
              model: "Clinical-only MLP (GELU, fold 0)",
              source: manifest.cvd_clinical,
              is_experimental: true,
              time_horizon: "None (Retrospective classification)",
              calibrated_clinical_risk: false,
              targets: clinTargets,
              disclaimer: "Experimental research model scores based on retrospective developmental cohort.",
            };
            const weights = { CVD: [0.85, 0.15], CAD: [0.85, 0.15], Stroke: [0.35, 0.65] };
            const fusedTargets = {};
            for (const d of ["CVD", "CAD", "Stroke"]) {
              const [wc, wi] = weights[d];
              const sFused = wc * clinTargets[d].score + wi * imgTargets[d].score;
              fusedTargets[d] = {
                score: Number(sFused.toFixed(4)),
                score_pct: Number((sFused * 100).toFixed(1)),
                clinical_score: clinTargets[d].score,
                image_score: imgTargets[d].score,
                weights: { clinical: wc, image: wi },
              };
            }
            multimodalFusion = {
              status: "CALCULATED",
              model: "Smart Late Probability Blend (Clinical + RETFound V3)",
              is_experimental: true,
              targets: fusedTargets,
            };
          }
        }

        const responsePayload = {
          diagnosis,
          confidence,
          risk_percent: req.headers["x-e2e-inject"] === "corrupt-inference" ? 42.5 : null,
          risk_label:
            lang === "ar"
              ? "غير متاح — لا يوجد نموذج معتمد لخطر القلب"
              : "Unavailable — no validated cardiovascular risk model",
          gradcam_base64: overlaySampleB64,
          gradcam_status: "ok",
          yolo_status: "ok",
          vessel_base64: overlaySampleB64,
          yolo_base64: overlaySampleB64,
          yolo_boxes: [{ label: "MA / HE", class_id: 2, confidence: 0.84, box: [110, 120, 155, 165] }],
          all_probs: allProbs,
          gemini_detections: [],
          quality: {
            status: "CHECKED",
            quality_label: "Good",
            quality_index: 0,
            is_acceptable: true,
            confidence: 0.94,
            mode: "shadow_monitoring",
            eyeq_shadow_rejected: false,
            gradability_tier: "Interpretable",
            quality_warning: null,
            usability: { is_interpretable: true, gradability_tier: "Interpretable", reason: "interpretable_retinal_field" },
            decision_rule: "EyeQ shadow monitoring (non-blocking); gradability_tier=Interpretable",
            model: manifest.eyeq,
            probabilities: { Good: 0.94, Usable: 0.05, Reject: 0.01 },
          },
          is_valid_retina: true,
          cvd_experimental: {
            status: "CALCULATED",
            is_experimental: true,
            method: manifest.retfound.model,
            time_horizon: "None (Retrospective classification)",
            calibrated_clinical_risk: false,
            target_predictions: { cvd: 0.24, cad: 0.18, stroke: 0.15 },
            targets: imgTargets,
            image_retfound: {
              status: "CALCULATED",
              model: manifest.retfound.model,
              source: manifest.retfound,
              is_experimental: true,
              time_horizon: "None (Retrospective classification)",
              calibrated_clinical_risk: false,
              targets: imgTargets,
              disclaimer: "Experimental research model scores.",
            },
            clinical_tabular: clinicalTabular,
            multimodal_fusion: multimodalFusion,
            clinical_inputs: { age: age ?? null, sex: sex ?? null },
            caveats: ["Retrospective developmental cohort association only", "Not future cardiovascular risk"],
            disclaimer: "Experimental research model scores.",
          },
          is_calibrated_clinical_risk: false,
          segformer_base64: overlaySampleB64,
          segformer_findings: [{ class: "MA", pixels: 180, max_probability: 0.89, area_fraction: 0.0004 }],
          segformer_summary: {
            status: "SEGMENTED",
            has_lesions: true,
            lesion_pixels: 180,
            lesion_ratio: 0.0004,
            lesion_classes_present: ["MA"],
            thresholds: { EX: 0.811, SE: 0.808, MA: 0.636, HE: 0.85 },
            total_pixels: info.width * info.height,
            area_definition: "union of class masks divided by full source image pixels; overlaps counted once",
          },
          model_provenance: {
            quality_model: "ConvNeXt-Tiny (EyeQ)",
            dr_model: "ConvNeXt-Tiny (EyePACS)",
            lesion_segmentation: "SegFormer-B0 (FGADR)",
            lesion_detection: manifest.yolo.model,
            cvd_image_foundation: "RETFound ViT-Large (Nature CFP + LoRA Fold 0)",
            cvd_clinical_head: "Clinical-only MLP (GELU, fold 0)",
            cvd_association:
              multimodalFusion.status === "CALCULATED"
                ? "Independent exploratory research branches with late probability blend calculated"
                : "Independent exploratory research branches; multimodal fusion unavailable",
          },
          research_disclaimer:
            lang === "ar"
              ? "CardioVisionAI نظام بحثي تجريبي غير تشخيصي."
              : "CardioVisionAI is an experimental research system.",
          model_manifest: manifest,
          visualization_provenance: {
            gradcam: {
              kind: "model_attention",
              source_image_sha256: sourceSha,
              source_size: [info.width, info.height],
              coordinate_system: "source RGB image pixel coordinates",
              model: manifest.eyepacs,
              preprocessing: "EyePACS fov512",
              target_class: diagnosis,
              crop_box_xyxy: [0, 0, info.width, info.height],
              mapping: "CAM inverse-resized to fov square",
            },
            segformer: {
              kind: "model_segmentation",
              source_image_sha256: sourceSha,
              source_size: [info.width, info.height],
              coordinate_system: "source RGB image pixel coordinates",
              model: manifest.segformer,
              thresholds: { EX: 0.811, SE: 0.808, MA: 0.636, HE: 0.85 },
              mask_union_pixels: 180,
            },
            yolo: {
              kind: "model_detection",
              source_image_sha256: sourceSha,
              source_size: [info.width, info.height],
              coordinate_system: "source RGB image pixel coordinates",
              model: manifest.yolo,
            },
            vessel: {
              kind: "computed_image_processing",
              model: null,
              source_image_sha256: sourceSha,
              source_size: [info.width, info.height],
              coordinate_system: "source RGB image pixel coordinates",
              trained_vessel_model: false,
              status: "GENERATED",
            },
          },
          source_image: {
            sha256: sourceSha,
            hash_definition: "decoded RGB pixel bytes",
            width: info.width,
            height: info.height,
          },
        };
        return sendJson(res, 200, responsePayload);
      }

      // Rust server strictly owns ONLY /health, /prepare-retinascope, /inference
      return sendJson(res, 404, { detail: "Not Found" });
    } catch (err) {
      return sendJson(res, err?.statusCode || 500, { detail: err?.message || "ML fixture error" });
    }
  });

  const mlPort = await listenServer(mlServer);
  const mlUrl = `http://127.0.0.1:${mlPort}`;

  // -------------------------------------------------------------------------
  // 2. Ephemeral API Gateway (:3000 mock) w/ real AES-256-GCM + RetinaScope v2
  // -------------------------------------------------------------------------
  function encryptReport(text) {
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv("aes-256-gcm", encKey, iv);
    let enc = cipher.update(text, "utf8", "hex");
    enc += cipher.final("hex");
    const tag = cipher.getAuthTag().toString("hex");
    return `${iv.toString("hex")}:${tag}:${enc}`;
  }
  function decryptReport(text) {
    const parts = text.split(":");
    const iv = Buffer.from(parts[0], "hex");
    const tag = Buffer.from(parts[1], "hex");
    const decipher = crypto.createDecipheriv("aes-256-gcm", encKey, iv);
    decipher.setAuthTag(tag);
    let dec = decipher.update(parts[2], "hex", "utf8");
    dec += decipher.final("utf8");
    return dec;
  }

  let desktopLease = 0;
  let activeCapture = null;
  const captureRecords = new Map();
  const pairingTokens = new Set();
  const sseSubscribers = new Set();

  function desktopStatus() {
    return {
      protocol_version: 2,
      capabilities: ["original-jpeg-preparation", "durable-idempotency", "sha256-receipt"],
      state: activeCapture ? activeCapture.state : desktopLease > Date.now() ? "ready" : "disconnected",
      capture_id: activeCapture?.capture_id ?? null,
      received_at: activeCapture?.received_at ?? null,
      desktop_ready: !activeCapture && desktopLease > Date.now(),
      client_connected: true,
      client_device_id: "e2e-iphone-15",
      client_capture_ready: true,
      failure: activeCapture?.failure ?? null,
    };
  }

  function broadcastSse() {
    const msg = `event: state\ndata: ${JSON.stringify(desktopStatus())}\n\n`;
    for (const s of sseSubscribers) {
      if (!s.writableEnded) s.write(msg);
    }
  }

  async function runCapturePrepare(record) {
    try {
      record.state = "preparing";
      broadcastSse();
      const origBytes = await fs.readFile(path.join(capturesDir, record.capture_id, "original.jpg"));
      const resp = await fetch(`${mlUrl}/prepare-retinascope`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ image_base64: origBytes.toString("base64") }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.detail || `preparation-http-${resp.status}`);
      }
      const data = await resp.json();
      await fs.writeFile(
        path.join(capturesDir, record.capture_id, "prepared.jpg"),
        Buffer.from(data.image_base64, "base64"),
      );
      record.state = "prepared";
      record.preparation = { roi_box: data.roi_box, quality: data.quality };
      broadcastSse();
    } catch (err) {
      record.state = "failed";
      record.failure = err instanceof Error ? err.message : "preparation-failed";
      broadcastSse();
    }
  }

  const apiServer = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");

      if (req.method === "GET" && url.pathname === "/api/healthz") {
        return sendJson(res, 200, { status: "ok" });
      }
      if (req.method === "GET" && url.pathname === "/api/health/ping") {
        return sendJson(res, 200, {
          status: "ok",
          service: "CardioVisionAI",
          pid: process.pid,
          runtime_id: runtimeId,
          timestamp: new Date().toISOString(),
        });
      }

      // POST /api/cardio/analyze (NDJSON + real ML fetch + AES-256-GCM storage + email removed)
      if (req.method === "POST" && url.pathname === "/api/cardio/analyze") {
        const raw = await readBody(req);
        let body;
        try {
          body = JSON.parse(raw.toString("utf8"));
        } catch {
          return sendJson(res, 400, { error: "Invalid JSON" });
        }
        if (!body || typeof body.image_base64 !== "string" || body.image_base64.length === 0) {
          return sendJson(res, 400, { error: "image_base64 is required" });
        }

        const mlHeaders = { "content-type": "application/json" };
        if (req.headers["x-e2e-inject"]) {
          mlHeaders["x-e2e-inject"] = String(req.headers["x-e2e-inject"]);
        }

        let mlRes;
        let mlData;
        const simulateLlmDown = req.headers["x-e2e-inject"] === "llm-down";
        if (req.headers["x-e2e-inject"] === "ml-503-analyze") {
          // Verify ML unavailable path if explicitly injected on analyze
          const failRes = await fetch(`${mlUrl}/inference`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-e2e-inject": "ml-503" },
            body: JSON.stringify(body),
          });
          const errJson = await failRes.json().catch(() => ({ detail: "ML unavailable" }));
          return sendJson(res, failRes.status, { error: errJson.detail });
        }

        mlRes = await fetch(`${mlUrl}/inference`, {
          method: "POST",
          headers: mlHeaders,
          body: JSON.stringify({
            image_base64: body.image_base64,
            lang: body.lang || "ar",
            is_from_phone: Boolean(body.is_from_phone),
            age: body.age ?? null,
            sex: body.sex ?? null,
          }),
        });
        if (!mlRes.ok) {
          const errJson = await mlRes.json().catch(() => ({ detail: "ML error" }));
          return sendJson(res, mlRes.status, { error: errJson.detail || "ML error" });
        }
        mlData = await mlRes.json();

        const reportId = `r_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
        const accessToken = crypto.randomBytes(16).toString("hex");
        const lang = body.lang === "en" ? "en" : "ar";

        res.writeHead(200, {
          "content-type": "application/x-ndjson; charset=utf-8",
          "cache-control": "no-cache, no-transform",
        });

        res.write(
          JSON.stringify({
            type: "local",
            ...mlData,
            risk_percent: null,
            risk_label: "Unavailable — no validated cardiovascular risk model",
            report_id: reportId,
            local_ip: "127.0.0.1",
            gemini_detections: [],
          }) + "\n",
        );

        const insights = simulateLlmDown
          ? {
              clinical_insight:
                lang === "ar"
                  ? "ملخص أدلة محلي حتمي لحالة الشبكية."
                  : "[Local Evidence Synthesis] Retinal screening findings synthesized locally.",
              cardio_link:
                lang === "ar"
                  ? "درجات ارتباط استكشافية غير معايرة."
                  : "Uncalibrated exploratory cardiovascular association scores.",
              advice:
                lang === "ar"
                  ? "مراجعة طبيب العيون."
                  : "Recommend standard dilated ophthalmic examination.",
              sources: [],
              risk_calculations: {},
              is_local_synthesis: true,
              llm_error: "Simulated Gemini outage",
            }
          : {
              clinical_insight:
                lang === "ar"
                  ? `تحليل الشبكية: ${mlData.diagnosis}`
                  : `Retinal screening evaluation: ${mlData.diagnosis} (${mlData.confidence.toFixed(1)}% confidence).`,
              cardio_link:
                lang === "ar"
                  ? "مؤشرات استكشافية من RETFound غير معايرة."
                  : "Exploratory RETFound vascular association signals (uncalibrated).",
              advice:
                lang === "ar"
                  ? "ينصح بمتابعة دورية لدى طبيب العيون."
                  : "Schedule routine ophthalmic and primary care follow-up.",
              sources: [],
              risk_calculations: {},
              is_local_synthesis: false,
              llm_error: null,
            };

        res.write(
          JSON.stringify({
            type: "insights",
            report_id: reportId,
            explanation: insights.clinical_insight,
            cardio_link: insights.cardio_link,
            advice: insights.advice,
            sources: insights.sources,
            risk_calculations: {},
            is_local_synthesis: insights.is_local_synthesis,
            llm_error: insights.llm_error,
          }) + "\n",
        );

        const reportData = {
          id: reportId,
          _accessToken: accessToken,
          ...mlData,
          risk_percent: null,
          explanation: insights.clinical_insight,
          cardio_link: insights.cardio_link,
          advice: insights.advice,
          is_local_synthesis: insights.is_local_synthesis,
          llm_error: insights.llm_error,
          original_image: null,
          created_at: new Date().toISOString(),
        };
        await fs.writeFile(
          path.join(reportsDir, `${reportId}.json`),
          encryptReport(JSON.stringify(reportData)),
          "utf8",
        );

        res.write(JSON.stringify({ type: "done", reportToken: accessToken }) + "\n");
        return res.end();
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/cardio/report/")) {
        const rawId = decodeURIComponent(url.pathname.slice("/api/cardio/report/".length));
        const safeId = path.basename(rawId);
        const token = url.searchParams.get("token") || "";
        if (!token || token.length < 32) {
          return sendJson(res, 401, { error: "Unauthorized: missing or invalid access token" });
        }
        try {
          const enc = await fs.readFile(path.join(reportsDir, `${safeId}.json`), "utf8");
          const report = JSON.parse(decryptReport(enc));
          const expectedBuf = Buffer.from(report._accessToken || "");
          const actualBuf = Buffer.from(token);
          if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
            return sendJson(res, 403, { error: "Forbidden: invalid access token" });
          }
          delete report._accessToken;
          return sendJson(res, 200, report);
        } catch {
          return sendJson(res, 404, { error: "Report not found" });
        }
      }

      if (req.method === "POST" && url.pathname === "/api/cardio/feedback") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!body.reportId || !body.originalDiagnosis) {
          return sendJson(res, 400, { error: "Missing required fields" });
        }
        return sendJson(res, 200, { success: true, message: "Feedback saved successfully" });
      }

      if (req.method === "POST" && url.pathname === "/api/cardio/retry-insights") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!body.report_id || !body.token) {
          return sendJson(res, 400, { error: "Missing required fields: report_id and token" });
        }
        const safeId = path.basename(body.report_id);
        let report;
        try {
          const enc = await fs.readFile(path.join(reportsDir, `${safeId}.json`), "utf8");
          report = JSON.parse(decryptReport(enc));
        } catch {
          return sendJson(res, 404, { error: "Report not found" });
        }
        const expectedBuf = Buffer.from(report._accessToken || "");
        const actualBuf = Buffer.from(String(body.token));
        if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
          return sendJson(res, 403, { error: "Forbidden: invalid access token" });
        }
        const lang = body.lang === "en" ? "en" : "ar";
        const insights = {
          clinical_insight: lang === "en" ? "Updated local synthesis clinical insight." : "ملخص سريري محدث.",
          cardio_link: lang === "en" ? "Updated exploratory vascular association." : "ارتباط وعائي استكشافي محدث.",
          advice: lang === "en" ? "Continue ophthalmic monitoring." : "استمر في المتابعة.",
          sources: [],
          risk_calculations: {},
          is_local_synthesis: true,
          llm_error: null,
        };
        report.explanation = insights.clinical_insight;
        report.cardio_link = insights.cardio_link;
        report.advice = insights.advice;
        report.is_local_synthesis = true;
        await fs.writeFile(
          path.join(reportsDir, `${safeId}.json`),
          encryptReport(JSON.stringify(report)),
          "utf8",
        );
        delete report._accessToken;
        return sendJson(res, 200, { success: true, report, insights });
      }

      if (req.method === "POST" && url.pathname === "/api/cardio/cross-validation") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        return sendJson(res, 200, {
          is_match: true,
          confidence: 88,
          reasoning: `Visual audit agrees with local screening (${body.local_diagnosis || "Moderate"}).`,
        });
      }

      if (req.method === "POST" && url.pathname === "/api/cardio/chat") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!body.message || typeof body.message !== "string") {
          return sendJson(res, 400, { error: "message is required" });
        }
        const reply =
          body.lang === "ar"
            ? `رد استشاري حول: ${body.diagnosis || "الشبكية"}. يرجى المتابعة مع طبيب العيون.`
            : `Consultant reply regarding ${body.diagnosis || "retinal screening"}: follow up with ophthalmology.`;
        return sendJson(res, 200, { reply });
      }

      if (req.method === "POST" && url.pathname === "/api/cardio/peer-review") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        return sendJson(res, 200, {
          discussion: [
            { doctor: "Dr. Qais", message: `Reviewing vascular context for ${body.diagnosis || "Moderate"}.` },
            { doctor: "Dr. Yara", message: "Microvascular retinal lesions require dilated exam." },
            { doctor: "Dr. Majd", message: "Review glycemic and blood pressure adherence." },
            { doctor: "Dr. Mohammad", message: "Consensus: ophthalmology + primary care follow-up." },
          ],
        });
      }

      if (req.method === "POST" && url.pathname === "/api/cardio/translate") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!Array.isArray(body.texts) || !body.target_lang) {
          return sendJson(res, 400, { error: "Invalid request payload" });
        }
        if (body.texts.length === 0) {
          return sendJson(res, 200, { translated_texts: [] });
        }
        const translated = body.texts.map((t) =>
          body.target_lang === "ar" ? `ترجمة عربية: ${t}` : `English translation: ${t}`,
        );
        return sendJson(res, 200, { translated_texts: translated });
      }

      if (req.method === "POST" && url.pathname === "/api/cardio/medical-council/deliberate") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const ev = body.evidence || {};
        return sendJson(res, 200, {
          session_id: `mc_${crypto.randomBytes(6).toString("hex")}`,
          case_evidence_summary: { diagnosis: ev.diagnosis || "Moderate", confidence: ev.confidence || 68 },
          round_1_assessments: {
            ophthalmologist: {
              specialist_id: "ophthalmologist",
              specialist_title: "Ophthalmologist",
              key_observations: ["Focal DR signs noted"],
              clinical_interpretation: "Consistent with retinal screening output.",
              evidence_limitations: ["Single non-mydriatic field"],
              unanswered_questions: ["Macular OCT status"],
              claims: [],
            },
            cardiologist: {
              specialist_id: "cardiologist",
              specialist_title: "Cardiologist",
              key_observations: ["Exploratory RETFound signal only"],
              clinical_interpretation: "Not a validated 10-year CVD probability.",
              evidence_limitations: ["Retrospective cohort association"],
              unanswered_questions: ["Lipid panel & BP"],
              claims: [],
            },
            internist: {
              specialist_id: "internist",
              specialist_title: "Internist",
              key_observations: ["Systemic metabolic review advised"],
              clinical_interpretation: "Check HbA1c and BP.",
              evidence_limitations: ["No labs provided"],
              unanswered_questions: ["Diabetes duration"],
              claims: [],
            },
            pharmacist: {
              specialist_id: "pharmacist",
              specialist_title: "Clinical Pharmacist",
              key_observations: ["Medication adherence check"],
              clinical_interpretation: "Avoid unverified regimen changes.",
              evidence_limitations: ["No med list provided"],
              unanswered_questions: ["Current antihypertensives"],
              claims: [],
            },
          },
          round_2_challenges: [
            {
              challenger_id: "cardiologist",
              target_specialist_id: "ophthalmologist",
              target_claim: "DR grading confidence",
              challenge_question: "Does lesion area warrant urgent referral?",
              response: "Routine ophthalmology confirmation recommended.",
              resolution_status: "RESOLVED",
            },
          ],
          round_3_reconciliations: [{ topic: "Clinical follow-up", status: "CONVERGED" }],
          round_4_synthesis: {
            consensus_agreements: ["Confirmatory dilated eye exam", "Exploratory CVD scores not diagnostic"],
            active_disagreements: [],
            supported_findings: [`Retinal category: ${ev.diagnosis || "Moderate"}`],
            evidence_gaps: ["No OCT or laboratory biomarkers"],
            scientific_limitations: ["Uncalibrated exploratory scores"],
            recommended_clinical_actions: ["Schedule ophthalmology consult"],
            final_verdict: "Proceed with clinical ophthalmic verification and routine cardiometabolic review.",
          },
          participating_agents: [
            { id: "ophthalmologist", title: "Ophthalmologist" },
            { id: "cardiologist", title: "Cardiologist" },
            { id: "internist", title: "Internist" },
            { id: "pharmacist", title: "Clinical Pharmacist" },
            { id: "cmo", title: "Chief Medical Officer" },
          ],
          disclaimer: "Research advisory simulation only; not a clinical diagnosis.",
          model_identifier: "gemini-3.8-flash",
          provider_called: "google.genai",
          generation_status: "COMPLETED",
          fallback_used: false,
          execution_telemetry: { rounds_executed: 4, specialist_passes: 8 },
          privacy_authorization: true,
        });
      }

      if (req.method === "POST" && url.pathname === "/api/cardio/medical-council/ask") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        return sendJson(res, 200, {
          question: body.question || "",
          targeted_specialists: ["cardiologist", "pharmacist"],
          specialist_replies: [
            { specialist: "Cardiologist", reply: "RETFound scores remain exploratory associations only." },
            { specialist: "Clinical Pharmacist", reply: "Monitor systemic glycemic and blood pressure targets." },
          ],
          supervisor_verdict: "Maintain standard clinical follow-up without treating research scores as risk.",
          limitations: "Simulated advisory response based on supplied evidence only.",
        });
      }

      if (req.method === "POST" && url.pathname === "/api/cardio/tts") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!body.text || typeof body.text !== "string" || !body.text.trim()) {
          return sendJson(res, 400, { error: "Empty text provided for TTS" });
        }
        return sendJson(res, 200, { audio_base64: wavB64 });
      }

      // RetinaScope v2 routes
      if (req.method === "GET" && url.pathname === "/api/retinascope/pairing") {
        const token = crypto.randomBytes(16).toString("hex");
        pairingTokens.add(token);
        return sendJson(res, 200, { token, key: pairingSecret, port: apiPort, addresses: ["127.0.0.1"] });
      }
      if (req.method === "POST" && url.pathname === "/api/retinascope/exchange") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!body.token || !pairingTokens.has(body.token)) {
          return sendJson(res, 401, { error: "Invalid or expired token" });
        }
        pairingTokens.delete(body.token);
        return sendJson(res, 200, { key: pairingSecret });
      }
      if (url.pathname.startsWith("/api/retinascope/")) {
        const sub = url.pathname.slice("/api/retinascope".length);
        const phoneKey = req.headers["x-retinascope-key"] || "";
        const checkPhone = () => {
          if (phoneKey !== pairingSecret) {
            sendJson(res, 401, { error: "Invalid pairing key" });
            return false;
          }
          return true;
        };

        if (req.method === "GET" && sub === "/status") {
          if (!checkPhone()) return;
          return sendJson(res, 200, desktopStatus());
        }
        if (req.method === "POST" && sub === "/desktop/heartbeat") {
          desktopLease = Date.now() + 8000;
          broadcastSse();
          return sendJson(res, 200, desktopStatus());
        }
        if (req.method === "POST" && sub === "/desktop/inactive") {
          desktopLease = 0;
          broadcastSse();
          return sendJson(res, 200, desktopStatus());
        }
        if (req.method === "GET" && sub === "/events") {
          res.writeHead(200, {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache",
            connection: "keep-alive",
          });
          res.write(`event: state\ndata: ${JSON.stringify(desktopStatus())}\n\n`);
          sseSubscribers.add(res);
          req.on("close", () => sseSubscribers.delete(res));
          return;
        }
        if (req.method === "POST" && sub === "/captures") {
          if (!checkPhone()) return;
          const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
          const bytes = Buffer.from(String(body.image_base64 || ""), "base64");
          if (
            body.protocol_version !== 2 ||
            typeof body.capture_id !== "string" ||
            body.capture_id.length < 8 ||
            body.image_mime !== "image/jpeg" ||
            bytes.length < 256 ||
            bytes[0] !== 0xff ||
            bytes[1] !== 0xd8 ||
            sha256Hex(bytes) !== body.image_sha256 ||
            body.metadata?.image_role !== "camera-original" ||
            body.metadata?.processing_profile !== "fundus-original-v1"
          ) {
            return sendJson(res, 400, { error: "Invalid JPEG, metadata or SHA-256" });
          }
          const prev = captureRecords.get(body.capture_id);
          if (prev) {
            if (prev.image_sha256 !== body.image_sha256) {
              return sendJson(res, 409, { error: "Capture ID belongs to different bytes" });
            }
            return sendJson(res, 200, {
              accepted: true,
              capture_id: prev.capture_id,
              image_sha256: prev.image_sha256,
              state: prev.state,
            });
          }
          if (activeCapture || desktopLease <= Date.now()) {
            return sendJson(res, 409, { error: "Mac desktop is not waiting", ...desktopStatus() });
          }
          const rec = {
            capture_id: body.capture_id,
            image_sha256: body.image_sha256,
            received_at: new Date().toISOString(),
            state: "received",
            metadata: body.metadata,
          };
          await fs.mkdir(path.join(capturesDir, rec.capture_id), { recursive: true });
          await fs.writeFile(path.join(capturesDir, rec.capture_id, "original.jpg"), bytes);
          captureRecords.set(rec.capture_id, rec);
          activeCapture = rec;
          broadcastSse();
          sendJson(res, 201, {
            accepted: true,
            capture_id: rec.capture_id,
            image_sha256: rec.image_sha256,
            state: rec.state,
          });
          void runCapturePrepare(rec);
          return;
        }
        if (req.method === "GET" && /^\/captures\/[^/]+\/prepared$/.test(sub)) {
          const id = decodeURIComponent(sub.split("/")[2]);
          if (!activeCapture || activeCapture.capture_id !== id || !["prepared", "analyzing", "completed"].includes(activeCapture.state)) {
            return sendJson(res, 404, { error: "Prepared capture not available" });
          }
          const bytes = await fs.readFile(path.join(capturesDir, id, "prepared.jpg"));
          return sendJson(res, 200, {
            capture_id: id,
            image_base64: bytes.toString("base64"),
            image_mime: "image/jpeg",
            preparation: activeCapture.preparation,
          });
        }
        if (req.method === "POST" && /^\/captures\/[^/]+\/state$/.test(sub)) {
          const id = decodeURIComponent(sub.split("/")[2]);
          const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
          if (!activeCapture || activeCapture.capture_id !== id) {
            return sendJson(res, 404, { error: "Capture not active" });
          }
          const next = body.state;
          const allowed =
            (activeCapture.state === "prepared" && next === "analyzing") ||
            (activeCapture.state === "analyzing" && (next === "completed" || next === "failed"));
          if (!allowed) {
            return sendJson(res, 409, { error: "Invalid capture transition", ...desktopStatus() });
          }
          activeCapture.state = next;
          broadcastSse();
          return sendJson(res, 200, desktopStatus());
        }
        if (req.method === "POST" && sub === "/ready") {
          if (activeCapture && !["completed", "failed"].includes(activeCapture.state)) {
            return sendJson(res, 409, { error: "Capture has not finished", ...desktopStatus() });
          }
          activeCapture = null;
          broadcastSse();
          return sendJson(res, 200, desktopStatus());
        }
      }

      // Explicitly return 404 for removed /api/cardio/email & unknown API routes
      return sendJson(res, 404, { error: "Not Found" });
    } catch (err) {
      return sendJson(res, err?.statusCode || 500, { error: err?.message || "Gateway fixture error" });
    }
  });

  apiServer.on("upgrade", (req, socket) => {
    if ((req.url || "").startsWith("/api/cardio/live-voice")) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    socket.destroy();
  });

  const apiPort = await listenServer(apiServer);
  const apiUrl = `http://127.0.0.1:${apiPort}`;

  // -------------------------------------------------------------------------
  // 3. Ephemeral Vite Frontend Proxy (:5173 mock)
  // -------------------------------------------------------------------------
  const frontendServer = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (url.pathname.startsWith("/api/")) {
        const targetUrl = `${apiUrl}${url.pathname}${url.search}`;
        const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
        const fwdHeaders = { ...req.headers };
        delete fwdHeaders.host;
        delete fwdHeaders["content-length"];
        const upstream = await fetch(targetUrl, {
          method: req.method,
          headers: fwdHeaders,
          body,
        });
        const respHeaders = {};
        upstream.headers.forEach((v, k) => {
          if (k.toLowerCase() !== "transfer-encoding") respHeaders[k] = v;
        });
        res.writeHead(upstream.status, respHeaders);
        if (upstream.body) {
          for await (const chunk of upstream.body) {
            res.write(chunk);
          }
        }
        return res.end();
      }

      const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Cardio Vision AI</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>`;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
    } catch (err) {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end(String(err));
    }
  });

  const frontendPort = await listenServer(frontendServer);
  const frontendUrl = `http://127.0.0.1:${frontendPort}`;

  // Keep reference to loadTestImage / encodeJpeg / zlib to avoid unused import warnings if any
  void loadTestImage;
  void encodeJpeg;
  void zlib;

  return {
    mlUrl,
    apiUrl,
    frontendUrl,
    tmpDir,
    runtimeId,
    async stop() {
      for (const s of sseSubscribers) {
        try {
          s.end();
        } catch {
          // ignore
        }
      }
      sseSubscribers.clear();
      await Promise.all([
        closeServer(frontendServer),
        closeServer(apiServer),
        closeServer(mlServer),
      ]);
      await fs.rm(tmpDir, { recursive: true, force: true });
    },
  };
}
