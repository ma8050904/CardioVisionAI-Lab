import fs from "node:fs";
import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";

// Never record header values, query strings, or request/response bodies.
// Hashing is opt-in for an explicitly authorized local test session.
const tracePath = process.env.CARDIO_NETWORK_TRACE_PATH;
const hashBodies = process.env.CARDIO_LOCAL_TEST_MODE === "1" && process.env.CARDIO_ENABLE_LAN !== "1";
function write(record: object) {
  if (!tracePath) return;
  try { fs.appendFileSync(tracePath, JSON.stringify({ timestamp: new Date().toISOString(), ...record }) + "\n", { mode: 0o600 }); }
  catch { /* Diagnostic output must not interrupt inference. */ }
}
function safePath(url: string) {
  return url.split("?")[0].split("/").map(segment => segment.length > 64 ? "[redacted-long-segment]" : segment).join("/").slice(0, 256);
}
function safeHeaderName(name: string) {
  return /^[a-zA-Z0-9!#$%&'*+.^_`|~-]{1,64}$/.test(name) ? name.toLowerCase() : "[redacted-header-name]";
}
function headerCounts(headers: string[]) {
  const result = [];
  for (let i = 0; i + 1 < headers.length; i += 2) result.push({ name: safeHeaderName(headers[i]), bytes: Buffer.byteLength(headers[i + 1]) });
  return result;
}
const requestBodies = new WeakMap<Request, { bytes: number; sha256?: string }>();
export function recordRequestBody(req: Request, _res: Response, buffer: Buffer) {
  if (tracePath) requestBodies.set(req, { bytes: buffer.length, ...(hashBodies ? { sha256: crypto.createHash("sha256").update(buffer).digest("hex") } : {}) });
}
export function networkTrace(req: Request, res: Response, next: NextFunction) {
  if (!tracePath) { next(); return; }
  const responseHash = hashBodies ? crypto.createHash("sha256") : undefined;
  let responseBytes = 0;
  const writeResponse = res.write.bind(res);
  const endResponse = res.end.bind(res);
  const observe = (chunk: unknown, encoding?: unknown) => {
    if (chunk === undefined || chunk === null || typeof chunk === "function") return;
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), typeof encoding === "string" ? encoding as BufferEncoding : "utf8");
    responseBytes += data.length;
    responseHash?.update(data);
  };
  res.write = ((...args: any[]) => { observe(args[0], args[1]); return (writeResponse as any)(...args); }) as Response["write"];
  res.end = ((...args: any[]) => { observe(args[0], args[1]); return (endResponse as any)(...args); }) as Response["end"];
  res.once("finish", () => write({
    event: "http_response", method: req.method, path: safePath(req.originalUrl),
    url_bytes: Buffer.byteLength(req.originalUrl), headers: headerCounts(req.rawHeaders),
    header_bytes: req.rawHeaders.reduce((total, value) => total + Buffer.byteLength(value), 0),
    content_length: /^\d+$/.test(req.get("content-length") ?? "") ? Number(req.get("content-length")) : null,
    request_bytes: requestBodies.get(req)?.bytes ?? 0, response_bytes: responseBytes, status: res.statusCode,
    ...(hashBodies ? { request_sha256: requestBodies.get(req)?.sha256 ?? crypto.createHash("sha256").digest("hex"), response_sha256: responseHash?.digest("hex") } : {}),
  }));
  next();
}
export function traceClientError(error: Error) {
  const parsed = error as Error & { code?: string; bytesParsed?: number; rawPacket?: Buffer };
  // The HTTP parser's packet can contain credentials or image data. Only counts leave it.
  const packet = parsed.rawPacket;
  const rows = packet?.toString("latin1").split("\r\n") ?? [];
  const first = rows.shift()?.split(" ") ?? [];
  const headerEnd = rows.indexOf("");
  const headerRows = (headerEnd < 0 ? rows : rows.slice(0, headerEnd)).map(row => { const colon = row.indexOf(":"); return colon > 0 ? { name: safeHeaderName(row.slice(0, colon)), bytes: Buffer.byteLength(row.slice(colon + 1), "latin1") } : null; }).filter(Boolean);
  write({ event: "client_error", code: parsed.code ?? "UNKNOWN", bytes_parsed: parsed.bytesParsed ?? null,
    packet_bytes: packet?.length ?? null, method: /^[A-Z]{1,16}$/.test(first[0] ?? "") ? first[0] : "UNKNOWN",
    path: safePath(first[1] ?? ""), url_bytes: Buffer.byteLength(first[1] ?? "", "latin1"), headers: headerRows,
    status: parsed.code === "HPE_HEADER_OVERFLOW" ? 431 : 400 });
}
