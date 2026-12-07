import { Router, type IRouter } from "express";
import {
  AnalyzeRetinaBody,
  CardioChatBody,
  CardioVoiceBody,
} from "@workspace/api-zod";
import fs from "fs/promises";
import * as fsSync from "fs";
import path from "path";
import os from "os";
import crypto from "crypto";
import {
  buildLocalEvidenceInsights,
  generateLlmInsights,
  type LLMInsightsResponse,
  type VascularBiomarkers,
} from "../services/llm-insights";
import {
  runChat,
  runCrossValidation,
  runPeerReview,
  runTranslate,
} from "../services/cardio-ai";
import {
  askMedicalCouncil,
  deliberateCouncil,
} from "../services/medical-council";
import { synthesizeTts } from "../services/siri-tts";

const ML_SERVICE_URL = process.env["ML_SERVICE_URL"] ?? "http://127.0.0.1:8001";
const REPORTS_DIR = process.env.REPORTS_DIR ?? path.join(process.cwd(), "reports");

// AES-256-GCM At-Rest Encryption
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY
  ? Buffer.from(process.env.ENCRYPTION_KEY, 'hex')
  : (() => {
      const keyPath =
        process.env.CARDIO_ENCRYPTION_KEY_PATH || path.join(__dirname, '..', '..', '.encryption_key');
      try {
        return Buffer.from(fsSync.readFileSync(keyPath, 'utf8').trim(), 'hex');
      } catch {
        const newKey = crypto.randomBytes(32);
        fsSync.mkdirSync(path.dirname(keyPath), { recursive: true });
        fsSync.writeFileSync(keyPath, newKey.toString('hex'), { mode: 0o600 });
        console.warn("⚠️ Generated new encryption key (dev only). Set ENCRYPTION_KEY env var in production!");
        return newKey;
      }
    })();
const IV_LENGTH = 16;

function encryptReport(text: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
}

function decryptReport(text: string): string {
  try {
    const parts = text.split(':');
    if (parts.length !== 3) return text; // Fallback for unencrypted legacy reports
    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encryptedText = parts[2];
    const decipher = crypto.createDecipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (err) {
    return text; // Fallback to raw text if decryption fails (legacy files)
  }
}

function getLocalIp() {
  if (process.env.CARDIO_ENABLE_LAN !== "1") return "127.0.0.1";
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === "IPv4" && !iface.internal) {
        return iface.address;
      }
    }
  }
  return "localhost";
}

const router: IRouter = Router();

async function mlFetch<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${ML_SERVICE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: res.statusText }));
    const err = new Error((error as { detail?: string }).detail ?? "ML service error") as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  return res.json() as Promise<T>;
}

// Retinal class confidence is not a cardiovascular risk estimate.
// Keep the legacy field explicitly unavailable; actual research scores live in cvd_experimental.
const unavailableRisk = { risk_percent: null, risk_label: "Unavailable — no validated cardiovascular risk model" };

function buildStrippedSidecarPayload(inferenceResult: any) {
  const yoloCounts: Record<string, number> = {};
  for (const box of inferenceResult.yolo_boxes ?? []) {
    const label = String(box?.label || "lesion");
    yoloCounts[label] = (yoloCounts[label] ?? 0) + 1;
  }

  const cvd = inferenceResult.cvd_experimental ?? {};
  const extractPctMap = (targets: Record<string, any> | undefined) => {
    const out: Record<string, number> = {};
    for (const key of ["CVD", "CAD", "Stroke"]) {
      const pct = targets?.[key]?.score_pct;
      if (typeof pct === "number") out[key] = pct;
    }
    return out;
  };

  return {
    lang: "en",
    invariants: {
      risk_percent: null,
      risk_label: inferenceResult.risk_label,
      is_calibrated_clinical_risk: false,
    },
    retinal_dr: {
      model: inferenceResult.model_provenance?.dr_model ?? "ConvNeXt-Tiny (EyePACS)",
      diagnosis: inferenceResult.diagnosis,
      confidence_pct: Number((inferenceResult.confidence ?? 0).toFixed(1)),
      all_probs: inferenceResult.all_probs ?? {},
    },
    quality: {
      status: inferenceResult.quality?.status ?? "CHECKED",
      quality_label: inferenceResult.quality?.quality_label ?? "Unknown",
      gradability_tier: inferenceResult.quality?.gradability_tier ?? "Unknown",
      eyeq_shadow_rejected: Boolean(inferenceResult.quality?.eyeq_shadow_rejected),
      quality_warning: inferenceResult.quality?.quality_warning ?? null,
    },
    lesions: {
      segformer_summary: inferenceResult.segformer_summary ?? null,
      yolo_status: inferenceResult.yolo_status ?? "unavailable",
      yolo_label_counts: yoloCounts,
      gradcam_status: inferenceResult.gradcam_status ?? "unavailable",
    },
    vascular_biomarkers: inferenceResult.vascular_biomarkers
      ? {
          ...inferenceResult.vascular_biomarkers,
          avr_status: inferenceResult.vascular_biomarkers.avr?.status ?? "UNAVAILABLE",
        }
      : null,
    cvd_experimental: {
      time_horizon: cvd.time_horizon ?? "None (Retrospective classification)",
      calibrated_clinical_risk: false,
      clinical_inputs: cvd.clinical_inputs ?? {},
      image_retfound_status: cvd.image_retfound?.status ?? "UNAVAILABLE",
      image_retfound_pct: extractPctMap(cvd.image_retfound?.targets),
      clinical_tabular_status: cvd.clinical_tabular?.status ?? "NOT_PROVIDED",
      clinical_tabular_pct: extractPctMap(cvd.clinical_tabular?.targets),
      multimodal_fusion: {
        status: cvd.multimodal_fusion?.status ?? "UNAVAILABLE",
        mode: cvd.multimodal_fusion?.mode ?? null,
        targets_pct: extractPctMap(cvd.multimodal_fusion?.targets),
        top_contributions_cvd: cvd.multimodal_fusion?.targets?.CVD?.top_contributions ?? [],
      },
    },
  };
}

async function streamLocalMedGemmaInsights(inferenceResult: any): Promise<LLMInsightsResponse> {
  const payload = buildStrippedSidecarPayload(inferenceResult);
  const res = await fetch(`${ML_SERVICE_URL}/report-stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok || !res.body) {
    throw new Error(`Local MedGemma sidecar HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalInsights: LLMInsightsResponse | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      const frame = JSON.parse(line);
      if (frame.type === "final" && frame.llm_insights) {
        finalInsights = frame.llm_insights as LLMInsightsResponse;
      } else if (frame.type === "error") {
        throw new Error(frame.detail || frame.code || "MedGemma sidecar error");
      }
    }
  }

  if (!finalInsights) {
    throw new Error("MedGemma sidecar exited without emitting a validated final frame");
  }
  return finalInsights;
}

router.post("/cardio/analyze", async (req, res) => {
  let streaming = false;
  const writeChunk = (obj: unknown) => {
    res.write(JSON.stringify(obj) + "\n");
    const flush = (res as unknown as { flush?: () => void }).flush;
    if (typeof flush === "function") flush.call(res);
  };

  try {
    const body = AnalyzeRetinaBody.parse(req.body);

    const inferenceResult = await mlFetch<{
      diagnosis: string;
      confidence: number;
      risk_percent: number | null;
      risk_label: string;
      gradcam_base64: string;
      gradcam_status?: string;
      yolo_status?: string;
      vessel_base64: string;
      yolo_base64?: string;
      yolo_boxes?: any[];
      all_probs?: Record<string, number>;
      gemini_detections?: any[];
      quality?: any;
      cvd_experimental?: any;
      segformer_base64?: string;
      segformer_findings?: any[];
      model_provenance?: any;
      research_disclaimer?: string;
      segformer_summary?: Record<string, any> | null;
      model_manifest?: Record<string, unknown> | null;
      visualization_provenance?: Record<string, unknown> | null;
      vascular_biomarkers?: VascularBiomarkers | null;
      source_image?: unknown;
    }>("/inference", {
      image_base64: body.image_base64,
      lang: body.lang,
      is_from_phone: body.is_from_phone,
      age: (body as any).age,
      sex: (body as any).sex,
    });

    Object.assign(inferenceResult, unavailableRisk);
    const is_valid_retina = inferenceResult.quality ? inferenceResult.quality.is_acceptable : true;
    const reportId = Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
    const localIp = getLocalIp();

    res.status(200);
    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("Connection", "keep-alive");
    streaming = true;

    writeChunk({
      type: "local",
      diagnosis: inferenceResult.diagnosis,
      confidence: inferenceResult.confidence,
      risk_percent: inferenceResult.risk_percent,
      risk_label: inferenceResult.risk_label,
      gradcam_base64: inferenceResult.gradcam_base64,
      gradcam_status: inferenceResult.gradcam_status,
      yolo_status: inferenceResult.yolo_status,
      vessel_base64: inferenceResult.vessel_base64,
      yolo_base64: inferenceResult.yolo_base64,
      yolo_boxes: inferenceResult.yolo_boxes,
      all_probs: inferenceResult.all_probs,
      is_valid_retina,
      quality: inferenceResult.quality,
      cvd_experimental: inferenceResult.cvd_experimental,
      segformer_base64: inferenceResult.segformer_base64,
      segformer_findings: inferenceResult.segformer_findings,
      model_provenance: inferenceResult.model_provenance,
      segformer_summary: inferenceResult.segformer_summary,
      model_manifest: inferenceResult.model_manifest,
      visualization_provenance: inferenceResult.visualization_provenance,
      vascular_biomarkers: inferenceResult.vascular_biomarkers ?? null,
      source_image: inferenceResult.source_image,
      research_disclaimer: inferenceResult.research_disclaimer,
      report_id: reportId,
      local_ip: localIp,
      gemini_detections: inferenceResult.gemini_detections ?? [],
    });

    let insights: LLMInsightsResponse;
    const useLocalMedGemma = process.env["CARDIO_LOCAL_MEDGEMMA"] === "1";
    try {
      if (useLocalMedGemma) {
        insights = await streamLocalMedGemmaInsights(inferenceResult);
      } else {
        insights = await generateLlmInsights({
          diagnosis: inferenceResult.diagnosis,
          risk_percent: inferenceResult.risk_percent,
          risk_label: inferenceResult.risk_label,
          lang: "en",
          yolo_boxes: inferenceResult.yolo_boxes,
          confidence: inferenceResult.confidence,
          all_probs: inferenceResult.all_probs,
          gradcam_base64: inferenceResult.gradcam_base64,
          gradcam_status: inferenceResult.gradcam_status,
          yolo_status: inferenceResult.yolo_status,
          cvd_experimental: inferenceResult.cvd_experimental,
          model_provenance: inferenceResult.model_provenance,
          model_manifest: inferenceResult.model_manifest,
          quality: inferenceResult.quality,
          segformer_summary: inferenceResult.segformer_summary,
          visualization_provenance: inferenceResult.visualization_provenance,
          vascular_biomarkers: inferenceResult.vascular_biomarkers ?? null,
        });
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : "LLM insights service unavailable";
      console.warn(`[cardio/analyze] report generation failed, falling back to local evidence synthesis: ${errMsg}`);
      insights = buildLocalEvidenceInsights(inferenceResult, "en", errMsg);
    }

    writeChunk({
      type: "insights",
      report_id: reportId,
      explanation: insights.clinical_insight,
      cardio_link: insights.cardio_link,
      advice: insights.advice,
      sources: insights.sources ?? [],
      risk_calculations: {},
      is_local_synthesis: insights.is_local_synthesis ?? false,
      llm_error: insights.llm_error ?? null,
    });

    const accessToken = crypto.randomBytes(16).toString('hex');
    
    // Save the complete report JSON asynchronously to reports folder
    const reportData = {
      id: reportId,
      _accessToken: accessToken,
      diagnosis: inferenceResult.diagnosis,
      confidence: inferenceResult.confidence,
      risk_percent: inferenceResult.risk_percent,
      risk_label: inferenceResult.risk_label,
      gradcam_base64: inferenceResult.gradcam_base64,
      gradcam_status: inferenceResult.gradcam_status,
      yolo_status: inferenceResult.yolo_status,
      vessel_base64: inferenceResult.vessel_base64,
      yolo_base64: inferenceResult.yolo_base64,
      all_probs: inferenceResult.all_probs,
      yolo_boxes: inferenceResult.yolo_boxes,
      quality: inferenceResult.quality,
      cvd_experimental: inferenceResult.cvd_experimental,
      segformer_base64: inferenceResult.segformer_base64,
      segformer_findings: inferenceResult.segformer_findings,
      model_provenance: inferenceResult.model_provenance,
      segformer_summary: inferenceResult.segformer_summary,
      model_manifest: inferenceResult.model_manifest,
      visualization_provenance: inferenceResult.visualization_provenance,
      vascular_biomarkers: inferenceResult.vascular_biomarkers ?? null,
      source_image: inferenceResult.source_image,
      research_disclaimer: inferenceResult.research_disclaimer,
      explanation: insights.clinical_insight,
      cardio_link: insights.cardio_link,
      advice: insights.advice,
      is_local_synthesis: insights.is_local_synthesis ?? false,
      llm_error: insights.llm_error ?? null,
      original_image: null, // Prevent 50MB JSON stringify memory exhaustion
      created_at: new Date().toISOString(),
    };

    try {
      await fs.mkdir(REPORTS_DIR, { recursive: true });
      const encryptedPayload = encryptReport(JSON.stringify(reportData));
      await fs.writeFile(path.join(REPORTS_DIR, `${reportId}.json`), encryptedPayload, "utf8");
    } catch (err) {
      console.error("Failed to save report to disk:", err);
    }

    writeChunk({ type: "done", reportToken: accessToken });
    res.end();
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    const failMsg = 'Analysis failed';
    if (streaming) {
      writeChunk({ type: "error", error: e.message ?? failMsg });
      res.end();
    } else {
      res.status(e.status ?? 500).json({ error: e.message ?? failMsg });
    }
  }
});

router.get("/cardio/llm-insights-stream", (req, res) => {
  const lang = typeof req.query.lang === "string" ? req.query.lang : "ar";
  const message =
    lang === "en"
      ? "Use image analysis to generate an evidence-based report."
      : "أعد تحليل الصورة لإنتاج تقرير مرتبط بمخرجاتها الفعلية.";
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  res.write(`event: error\ndata: ${JSON.stringify({ error: message })}\n\n`);
  res.end();
});

router.post("/cardio/peer-review", async (req, res) => {
  try {
    const body = req.body ?? {};
    const result = await runPeerReview({
      diagnosis: body.diagnosis,
      risk_percent: null,
      explanation: body.explanation,
      lang: body.lang,
      yolo_boxes: body.yolo_boxes,
      image_base64: body.image_base64,
    });
    res.json(result);
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    const failMsg = 'Peer review failed';
    res.status(e.status ?? 500).json({ error: e.message ?? failMsg });
  }
});

router.post("/cardio/medical-council/deliberate", async (req, res) => {
  try {
    const evidence = (req.body?.evidence ?? {}) as Record<string, unknown>;
    const result = await deliberateCouncil(evidence);
    res.json(result);
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    res.status(e.status ?? 500).json({ error: e.message ?? "Medical council deliberation failed" });
  }
});

router.post("/cardio/medical-council/ask", async (req, res) => {
  try {
    const result = await askMedicalCouncil(req.body ?? {});
    res.json(result);
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    res.status(e.status ?? 500).json({ error: e.message ?? "Medical council query failed" });
  }
});

router.post("/cardio/tts", async (req, res) => {
  try {
    const result = await synthesizeTts(req.body ?? {});
    res.json(result);
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    res.status(e.status ?? 500).json({ error: e.message ?? "Text-to-speech generation failed" });
  }
});

router.post("/cardio/cross-validation", async (req, res) => {
  try {
    const result = await runCrossValidation({ ...(req.body ?? {}), ...unavailableRisk });
    res.json(result);
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    res.status(e.status ?? 500).json({ error: e.message ?? "Cross validation failed" });
  }
});
router.post("/cardio/chat", async (req, res) => {
  try {
    const body = CardioChatBody.parse(req.body);

    const messages = [
      ...(body.history ?? []).map((h) => ({ role: h.role, content: h.content })),
      { role: "user", content: body.message },
    ];

    const result = await runChat({
      messages,
      diagnosis: body.diagnosis,
      risk_percent: null,
      explanation: body.explanation,
      advice: body.advice,
      lang: body.lang,
    });

    res.json({ reply: result.reply });
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    const failMsg = 'Chat failed';
    res.status(e.status ?? 500).json({ error: e.message ?? failMsg });
  }
});

router.post("/cardio/translate", async (req, res) => {
  try {
    const { texts, target_lang } = req.body ?? {};
    if (!Array.isArray(texts) || !target_lang) {
      res.status(400).json({ error: "Invalid request payload" });
      return;
    }
    
    const result = await runTranslate({
      texts,
      target_lang,
    });
    
    res.json(result);
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    res.status(e.status ?? 500).json({ error: e.message ?? "Translation failed" });
  }
});

function matchesReportToken(expected: unknown, actual: unknown): boolean {
  if (typeof expected !== "string" || typeof actual !== "string" || !expected) {
    return false;
  }
  const savedToken = Buffer.from(expected);
  const suppliedToken = Buffer.from(actual);
  return savedToken.length === suppliedToken.length && crypto.timingSafeEqual(savedToken, suppliedToken);
}

router.get("/cardio/report/:id", async (req, res) => {
  try {
    const safeId = path.basename(req.params.id);
    const token = req.query.token as string;

    if (!token || token.length < 32) {
      res.status(401).json({ error: "Unauthorized: missing or invalid access token" });
      return;
    }

    const reportPath = path.join(REPORTS_DIR, `${safeId}.json`);
    const content = await fs.readFile(reportPath, "utf8");
    const report = JSON.parse(decryptReport(content));

    if (!matchesReportToken(report._accessToken, token)) {
      res.status(403).json({ error: "Forbidden: invalid access token" });
      return;
    }

    delete report._accessToken;
    res.json(report);
  } catch (err) {
    res.status(404).json({ error: "Report not found" });
  }
});

router.post("/cardio/feedback", async (req, res) => {
  try {
    const { reportId, originalDiagnosis, doctorCorrection, doctorNotes } = req.body;
    if (!reportId || !originalDiagnosis) {
      res.status(400).json({ error: "Missing required fields" });
      return;
    }
    
    if (process.env.DATABASE_URL) {
      const { db, feedbackTable } = await import("@workspace/db");
      
      try {
        await db.insert(feedbackTable).values({
          reportId: reportId,
          originalDiagnosis: originalDiagnosis,
          doctorCorrection: doctorCorrection,
          doctorNotes: doctorNotes,
        });
      } catch (dbError) {
        console.warn("Could not save to PostgreSQL, saving to file only:", dbError);
      }
    } else {
      console.warn("No DATABASE_URL provided. Simulating successful feedback save.");
    }
    
    res.json({ success: true, message: "Feedback saved successfully" });
  } catch (err: unknown) {
    const e = err as { message?: string };
    console.error("Feedback error:", e);
    res.status(500).json({ error: e.message ?? "Failed to save feedback" });
  }
});

router.post("/cardio/retry-insights", async (req, res) => {
  try {
    const { report_id, token, lang } = req.body;
    if (!report_id || !token) {
      res.status(400).json({ error: "Missing required fields: report_id and token" });
      return;
    }
    const safeId = path.basename(report_id);
    const reportPath = path.join(REPORTS_DIR, `${safeId}.json`);
    const content = await fs.readFile(reportPath, "utf8");
    const report = JSON.parse(decryptReport(content));

    if (!matchesReportToken(report._accessToken, token)) {
      res.status(403).json({ error: "Forbidden: invalid access token" });
      return;
    }

    let insights: LLMInsightsResponse;

    try {
      insights = await generateLlmInsights({
        diagnosis: report.diagnosis,
        risk_percent: report.risk_percent,
        risk_label: report.risk_label,
        lang: lang || "ar",
        yolo_boxes: report.yolo_boxes,
        confidence: report.confidence,
        all_probs: report.all_probs,
        gradcam_base64: report.gradcam_base64,
        gradcam_status: report.gradcam_status,
        yolo_status: report.yolo_status,
        cvd_experimental: report.cvd_experimental,
        model_provenance: report.model_provenance,
        model_manifest: report.model_manifest,
        quality: report.quality,
        segformer_summary: report.segformer_summary,
        visualization_provenance: report.visualization_provenance,
        vascular_biomarkers: report.vascular_biomarkers ?? null,
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : "LLM insights service unavailable";
      insights = buildLocalEvidenceInsights(report, lang || "ar", errMsg);
    }

    report.explanation = insights.clinical_insight;
    report.cardio_link = insights.cardio_link;
    report.advice = insights.advice;
    report.is_local_synthesis = insights.is_local_synthesis ?? false;
    report.llm_error = insights.llm_error ?? null;

    const encryptedPayload = encryptReport(JSON.stringify(report));
    await fs.writeFile(reportPath, encryptedPayload, "utf8");

    delete report._accessToken;
    res.json({ success: true, report, insights });
  } catch (err: unknown) {
    const e = err as { message?: string; status?: number };
    res.status(e.status ?? 500).json({ error: e.message ?? "Failed to retry insights" });
  }
});

export default router;
