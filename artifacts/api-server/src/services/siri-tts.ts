import crypto from "node:crypto";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  getGeminiClient,
  HttpError,
  VOICE_TTS_MODELS,
  VOICE_TTS_VOICE_NAME,
} from "./gemini-client";

const MAX_TTS_CACHE_ENTRIES = 500;
const ttsCache = new Map<string, string>();

export interface TtsRequest {
  text: string;
  voice?: string;
  lang?: string | null;
}

export interface TtsResponse {
  audio_base64: string;
}

export function resolveSiriTtsScript(): string | null {
  const dirs: string[] = [];
  const runtimeDir = (globalThis as { __dirname?: string }).__dirname;
  if (runtimeDir) dirs.push(runtimeDir);
  try {
    dirs.push(path.dirname(fileURLToPath(import.meta.url)));
  } catch {
    // ignore
  }
  const cwd = process.cwd();

  const candidates = [
    ...dirs.map((d) => path.resolve(d, "siri_tts.swift")),
    ...dirs.map((d) => path.resolve(d, "..", "assets", "siri_tts.swift")),
    ...dirs.map((d) => path.resolve(d, "..", "..", "src", "assets", "siri_tts.swift")),
    path.resolve(cwd, "siri_tts.swift"),
    path.resolve(cwd, "dist", "siri_tts.swift"),
    path.resolve(cwd, "src", "assets", "siri_tts.swift"),
    path.resolve(cwd, "..", "ml-service", "siri_tts.swift"),
    ...dirs.map((d) => path.resolve(d, "..", "..", "..", "ml-service", "siri_tts.swift")),
  ];

  for (const candidate of candidates) {
    if (fsSync.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function runSwiftSiriTts(
  scriptPath: string,
  wavPath: string,
  lang: "ar" | "en",
  text: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "/usr/bin/swift",
      [scriptPath, "--out", wavPath, "--lang", lang],
      { stdio: ["pipe", "pipe", "pipe"] },
    );

    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Siri TTS timed out after 120s"));
    }, 120_000);

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(
          new Error(`Siri TTS failed (exit ${code}): ${stderr.trim()}`),
        );
        return;
      }
      resolve();
    });

    child.stdin.write(text, "utf8");
    child.stdin.end();
  });
}

function wrapPcmAsWav(pcm: Buffer, sampleRate: number = 24000): Buffer {
  if (
    pcm.length >= 12 &&
    pcm.subarray(0, 4).toString("ascii") === "RIFF" &&
    pcm.subarray(8, 12).toString("ascii") === "WAVE"
  ) {
    return pcm;
  }
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * 2;
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function tryGeminiTtsFallback(text: string): Promise<Buffer | null> {
  const client = getGeminiClient();
  if (!client) return null;
  try {
    const response = await client.models.generateContent({
      model: VOICE_TTS_MODELS[0],
      contents: text,
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: VOICE_TTS_VOICE_NAME },
          },
        },
      },
    });
    for (const candidate of response.candidates ?? []) {
      for (const part of candidate.content?.parts ?? []) {
        const data = part.inlineData?.data;
        const mime = part.inlineData?.mimeType || "";
        if (data && (mime.startsWith("audio/") || mime === "")) {
          const buf = Buffer.from(data, "base64");
          if (buf.length > 0) {
            return wrapPcmAsWav(buf, 24000);
          }
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

function runNativeMacSayTts(
  wavPath: string,
  text: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "/usr/bin/say",
      ["-v", "Samantha", "-o", wavPath, "--data-format=LEI16@22050"],
      { stdio: ["pipe", "pipe", "pipe"] },
    );

    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("macOS say TTS timed out after 60s"));
    }, 60_000);

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`macOS say TTS failed (exit ${code}): ${stderr.trim()}`));
        return;
      }
      resolve();
    });

    child.stdin.write(text, "utf8");
    child.stdin.end();
  });
}

async function synthesizeSiriVoiceWav(
  text: string,
  lang: "en",
): Promise<Buffer> {
  const swiftAvailable =
    process.platform === "darwin" && fsSync.existsSync("/usr/bin/swift");
  const sayAvailable =
    process.platform === "darwin" && fsSync.existsSync("/usr/bin/say");
  const scriptPath = swiftAvailable ? resolveSiriTtsScript() : null;

  const wavPath = path.join(
    os.tmpdir(),
    `cardio_siri_tts_${crypto.randomUUID()}.wav`,
  );

  try {
    if (swiftAvailable && scriptPath) {
      try {
        await runSwiftSiriTts(scriptPath, wavPath, lang, text);
        const wavBytes = await fs.readFile(wavPath);
        if (wavBytes.length > 44) {
          return wavBytes;
        }
      } catch {
        // Fall through to native offline macOS /usr/bin/say
        await fs.unlink(wavPath).catch(() => {});
      }
    }

    if (sayAvailable) {
      await runNativeMacSayTts(wavPath, text);
      const wavBytes = await fs.readFile(wavPath);
      if (wavBytes.length > 44) {
        return wavBytes;
      }
    }

    const geminiWav = await tryGeminiTtsFallback(text);
    if (geminiWav) return geminiWav;

    throw new HttpError(
      500,
      "Native macOS offline speech synthesis unavailable",
    );
  } finally {
    await fs.unlink(wavPath).catch(() => {});
  }
}

export async function synthesizeTts(req: TtsRequest): Promise<TtsResponse> {
  let replyText = typeof req.text === "string" ? req.text : "";
  replyText = replyText.replace(/[*#_]/g, "");
  replyText = replyText.replace(/\b\d+\.\s*/g, " ");

  // Final release is strictly English-only.
  const effectiveLang: "en" = "en";

  replyText = replyText.replaceAll(":", ", ");
  replyText = replyText.replace(/\s+/g, " ").trim();

  if (!replyText) {
    throw new HttpError(400, "Empty text provided for TTS");
  }

  const cacheKey = crypto
    .createHash("md5")
    .update(`siri4:${effectiveLang}:${replyText}`, "utf8")
    .digest("hex");

  if (ttsCache.size > MAX_TTS_CACHE_ENTRIES) {
    ttsCache.clear();
  }
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    return { audio_base64: cached };
  }

  const wavBytes = await synthesizeSiriVoiceWav(replyText, effectiveLang);
  const audioBase64 = wavBytes.toString("base64");
  ttsCache.set(cacheKey, audioBase64);

  return { audio_base64: audioBase64 };
}
