import {
  GoogleGenAI,
  type GenerateContentConfig,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from "@google/genai";

// Product Owner Architecture Decision: Gemini 3.8 Flash is the ONLY authorized LLM.
export const PREFERRED_MODELS = ["gemini-3.8-flash"] as const;
export const VOICE_TTS_MODELS = ["gemini-3.8-flash-tts"] as const;
export const VOICE_TTS_VOICE_NAME = "Aoede";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

export function getGeminiApiKey(): string {
  return (
    process.env["GEMINI_API_KEY"] ||
    process.env["GOOGLE_API_KEY"] ||
    ""
  ).trim();
}

export function getGeminiBaseUrl(): string {
  return (process.env["GEMINI_API_BASE_URL"] || "").trim();
}

const ML_SERVICE_URL = process.env["ML_SERVICE_URL"] ?? "http://127.0.0.1:8001";

function isLocalMedGemmaEnabled(): boolean {
  return process.env["CARDIO_LOCAL_MEDGEMMA"] === "1";
}

function flattenContentsToText(contents: GenerateContentParameters["contents"]): string {
  if (typeof contents === "string") return contents;
  if (Array.isArray(contents)) {
    return contents
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          if ("text" in item && typeof (item as any).text === "string") return (item as any).text;
          if ("parts" in item && Array.isArray((item as any).parts)) {
            const role = "role" in item && (item as any).role ? `[${(item as any).role}] ` : "";
            const body = (item as any).parts
              .map((p: any) => (typeof p?.text === "string" ? p.text : ""))
              .filter(Boolean)
              .join("\n");
            return body ? `${role}${body}` : "";
          }
        }
        return "";
      })
      .filter(Boolean)
      .join("\n\n");
  }
  if (contents && typeof contents === "object" && "parts" in contents && Array.isArray((contents as any).parts)) {
    return (contents as any).parts
      .map((p: any) => (typeof p?.text === "string" ? p.text : ""))
      .filter(Boolean)
      .join("\n");
  }
  return String(contents ?? "");
}

async function generateLocalMedGemmaContent(
  contents: GenerateContentParameters["contents"],
  config?: GenerateContentConfig,
): Promise<GenerateContentResponse> {
  const promptText = flattenContentsToText(contents);
  const sysInstruction =
    typeof config?.systemInstruction === "string"
      ? config.systemInstruction
      : "You are MedGemma 2, an on-device clinical AI specialist for Ophthalmology, Cardiology, and Oculomics. Respond strictly in clear, flowing professional clinical English without markdown bullets, asterisks, or internal reasoning text.";

  const res = await fetch(`${ML_SERVICE_URL}/report-stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "chat",
      system_prompt: sysInstruction,
      prompt: promptText,
      max_tokens: config?.maxOutputTokens ? Math.min(config.maxOutputTokens, 1536) : 512,
      temperature: typeof config?.temperature === "number" ? config.temperature : 0.15,
      json_mode: config?.responseMimeType === "application/json",
    }),
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = (await res.json()) as { detail?: string };
      if (errJson?.detail) detail = errJson.detail;
    } catch {
      // Ignore non-JSON error body
    }
    throw new HttpError(res.status, `On-device MedGemma service unavailable (${detail})`);
  }

  const bodyText = await res.text();
  let generated = "";
  for (const rawLine of bodyText.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const frame = JSON.parse(line);
    if (frame.type === "final" && typeof frame.text === "string") {
      generated = frame.text;
    } else if (frame.type === "error") {
      throw new HttpError(502, frame.detail || frame.code || "On-device MedGemma error");
    }
  }
  if (!generated) {
    throw new HttpError(502, "On-device MedGemma returned empty text");
  }

  return {
    text: generated,
    candidates: [{ content: { role: "model", parts: [{ text: generated }] } }],
  } as unknown as GenerateContentResponse;
}

let cachedClientKey = "";
let cachedClient: GoogleGenAI | null = null;
const LOCAL_MEDGEMMA_SENTINEL = {
  models: {
    generateContent: async () => {
      throw new HttpError(503, "Cloud Gemini disabled: running 100% offline on local MedGemma 2 E4B.");
    },
  },
} as unknown as GoogleGenAI;

export function getGeminiClient(): GoogleGenAI | null {
  if (isLocalMedGemmaEnabled()) {
    return LOCAL_MEDGEMMA_SENTINEL;
  }
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;

  const baseUrl = getGeminiBaseUrl();
  const cacheIdentity = `${apiKey}::${baseUrl}`;
  if (cachedClient && cachedClientKey === cacheIdentity) {
    return cachedClient;
  }

  cachedClient = baseUrl
    ? new GoogleGenAI({ apiKey, httpOptions: { baseUrl } })
    : new GoogleGenAI({ apiKey });
  cachedClientKey = cacheIdentity;
  return cachedClient;
}

export function extractTextParts(response: GenerateContentResponse): string {
  const parts: string[] = [];
  for (const candidate of response.candidates ?? []) {
    for (const part of candidate.content?.parts ?? []) {
      if (part.thought === true) continue;
      if (typeof part.text === "string" && part.text.length > 0) {
        parts.push(part.text);
      }
    }
  }
  if (parts.length > 0) {
    return parts.join("");
  }
  return typeof response.text === "string" ? response.text : "";
}

export function stripMarkdownFences(text: string): string {
  let s = text.trim();
  if (s.startsWith("```")) {
    s = s.replace(/^```(?:json)?\s*/i, "");
  }
  if (s.endsWith("```")) {
    s = s.slice(0, -3);
  }
  return s.trim();
}

export function stripDataUriPrefix(b64: string): string {
  return b64.replace(/^data:[^;]+;base64,/i, "").trim();
}

export async function generateGeminiContent(
  contents: GenerateContentParameters["contents"],
  config?: GenerateContentConfig,
): Promise<GenerateContentResponse> {
  if (isLocalMedGemmaEnabled()) {
    return generateLocalMedGemmaContent(contents, config);
  }
  const client = getGeminiClient();
  if (!client) {
    throw new HttpError(503, "Gemini client is not configured.");
  }

  let lastErr: unknown;
  for (const model of PREFERRED_MODELS) {
    try {
      return await client.models.generateContent({
        model,
        contents,
        config,
      });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}
