import { Router, type IRouter, type Request, type Response } from "express";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

type State =
  | "received"
  | "preparing"
  | "prepared"
  | "analyzing"
  | "completed"
  | "failed";
type RecordData = {
  capture_id: string;
  image_sha256: string;
  received_at: string;
  state: State;
  metadata: Record<string, unknown>;
  device_id?: string;
  preparation?: Record<string, unknown>;
  failure?: string;
};
const router: IRouter = Router();
const root =
  process.env.RETINASCOPE_CAPTURES_DIR ?? path.join(process.cwd(), "captures");
const activePath = path.join(root, "active.json");
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const maxBytes = 15 * 1024 * 1024;
const capabilities = [
  "original-jpeg-preparation",
  "durable-idempotency",
  "sha256-receipt",
];
const subscribers = new Set<Response>();
let active: RecordData | null = null;
let reserved = false;
let loaded: Promise<void> | null = null;
let desktopLease = 0;

let lastClientHeartbeat = 0;
let clientDeviceId: string | null = null;
let clientAddress: string | null = null;
let clientCaptureReady = false;
const CLIENT_HEARTBEAT_TIMEOUT_MS = Number(process.env.RETINASCOPE_CLIENT_TIMEOUT_MS ?? 60_000);
let clientExpirationTimer: NodeJS.Timeout | null = null;

function isClientConnected(): boolean {
  return lastClientHeartbeat > 0 && Date.now() - lastClientHeartbeat < CLIENT_HEARTBEAT_TIMEOUT_MS;
}

function touchClientSession(req: Request) {
  const wasConnected = isClientConnected();
  const prevReady = clientCaptureReady;
  lastClientHeartbeat = Date.now();
  clientAddress = req.socket.remoteAddress ?? null;
  const devId =
    req.get("x-device-id") ||
    (typeof (req.body as Record<string, unknown> | undefined)?.device_id === "string"
      ? ((req.body as Record<string, unknown>).device_id as string)
      : null);
  if (devId) clientDeviceId = devId;

  const readyHeader = req.get("x-camera-ready") ?? req.get("x-retinascope-ready");
  const readyQuery = req.query.ready;
  const readyBody = (req.body as Record<string, unknown> | undefined)?.camera_ready;

  if (readyHeader !== undefined) {
    clientCaptureReady = readyHeader === "1" || readyHeader === "true";
  } else if (readyQuery !== undefined) {
    clientCaptureReady = readyQuery === "true" || readyQuery === "1";
  } else if (typeof readyBody === "boolean") {
    clientCaptureReady = readyBody;
  }

  if (clientExpirationTimer) {
    clearTimeout(clientExpirationTimer);
  }
  clientExpirationTimer = setTimeout(() => {
    if (!isClientConnected()) {
      clientCaptureReady = false;
      publish();
    }
  }, CLIENT_HEARTBEAT_TIMEOUT_MS + 100);

  if (!wasConnected || clientCaptureReady !== prevReady) {
    publish();
  }
}

const folder = (id: string) => path.join(root, id);
const recordFile = (id: string) => path.join(folder(id), "record.json");
function isLocal(req: Request) {
  return ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
    req.socket.remoteAddress ?? "",
  );
}
function isPrivateLan(req: Request) {
  const raw = (req.socket.remoteAddress ?? "").trim();
  const addr = raw.startsWith("::ffff:") ? raw.slice(7) : raw;
  return (
    addr === "127.0.0.1" ||
    addr === "::1" ||
    addr.startsWith("192.168.") ||
    addr.startsWith("10.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(addr) ||
    addr.startsWith("169.254.") ||
    /^f[cd][0-9a-f]{2}:/i.test(addr) ||
    /^fe80:/i.test(addr)
  );
}
function localOnly(req: Request, res: Response) {
  if (isLocal(req)) return true;
  res.status(403).json({ error: "Desktop-only receiver endpoint" });
  return false;
}
function localOrLanOnly(req: Request, res: Response) {
  if (isLocal(req)) return true;
  if (process.env.CARDIO_ENABLE_LAN === "1" && isPrivateLan(req)) return true;
  res.status(403).json({ error: "Local network receiver endpoint" });
  return false;
}
function phoneOnly(req: Request, res: Response) {
  const expected = Buffer.from(
    process.env.RETINASCOPE_SHARED_SECRET ?? "",
    "utf8",
  );
  if (expected.length < 16) {
    res.status(503).json({ error: "Pairing key not configured" });
    return false;
  }
  const offered = Buffer.from(req.get("x-retinascope-key") ?? "", "utf8");
  if (
    expected.length !== offered.length ||
    !crypto.timingSafeEqual(expected, offered)
  ) {
    res.status(401).json({ error: "Invalid pairing key" });
    return false;
  }
  return true;
}
async function atomicFile(file: string, data: Buffer | string) {
  const temporary = `${file}.${crypto.randomBytes(8).toString("hex")}.part`;
  const handle = await fs.open(temporary, "wx", 0o600);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(temporary, file);
}
async function saveRecord(record: RecordData) {
  await atomicFile(recordFile(record.capture_id), JSON.stringify(record));
}
async function readRecord(id: string): Promise<RecordData | null> {
  try {
    return JSON.parse(await fs.readFile(recordFile(id), "utf8")) as RecordData;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
function status() {
  return {
    protocol_version: 2,
    capabilities,
    state: active?.state ?? "ready",
    capture_id: active?.capture_id ?? null,
    received_at: active?.received_at ?? null,
    desktop_ready: !active && !reserved && desktopLease > Date.now(),
    client_connected: isClientConnected(),
    failure: active?.failure ?? null,
  };
}
function desktopStatus() {
  const connected = isClientConnected();
  const isDesktopReady = !active && !reserved && desktopLease > Date.now();

  let connectionState: State | "ready" | "connected" | "disconnected";
  if (active) {
    connectionState = active.state;
  } else if (connected && clientCaptureReady && isDesktopReady) {
    connectionState = "ready";
  } else if (connected) {
    connectionState = "connected";
  } else {
    connectionState = "disconnected";
  }

  return {
    protocol_version: 2,
    capabilities,
    state: connectionState,
    capture_id: active?.capture_id ?? null,
    received_at: active?.received_at ?? null,
    desktop_ready: isDesktopReady,
    client_connected: connected,
    client_device_id: connected ? clientDeviceId : null,
    client_capture_ready: connected ? clientCaptureReady : false,
    failure: active?.failure ?? null,
  };
}
function publish() {
  const event = `event: state\ndata: ${JSON.stringify(desktopStatus())}\n\n`;
  for (const response of subscribers) {
    if (response.writableEnded || response.destroyed)
      subscribers.delete(response);
    else response.write(event);
  }
}
function receipt(record: RecordData) {
  return {
    accepted: true,
    capture_id: record.capture_id,
    image_sha256: record.image_sha256,
    state: record.state,
  };
}

async function load() {
  if (!loaded)
    loaded = (async () => {
      await fs.mkdir(root, { recursive: true });
      try {
        const pointer = JSON.parse(await fs.readFile(activePath, "utf8")) as {
          capture_id: string;
        };
        if (!idPattern.test(pointer.capture_id))
          throw new Error("Invalid active capture pointer");
        active = await readRecord(pointer.capture_id);
        if (!active) throw new Error("Active capture record missing");
        if (active.state === "completed") {
          // A completed receipt stays available, but must not reserve the receiver after restart.
          await fs.rm(activePath, { force: true });
          active = null;
        } else if (active.state === "analyzing") {
          active = {
            ...active,
            state: "failed",
            failure: "analysis-interrupted-by-restart",
          };
          await saveRecord(active);
        } else if (
          active.state === "received" ||
          active.state === "preparing"
        ) {
          const pending = active;
          setImmediate(() => {
            void prepare(pending);
          });
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    })().catch((error) => {
      loaded = null;
      throw error;
    });
  await loaded;
}

function parse(body: Record<string, unknown>) {
  const id = body.capture_id,
    sha = body.image_sha256,
    b64 = body.image_base64;
  if (
    body.protocol_version !== 2 ||
    typeof id !== "string" ||
    !idPattern.test(id) ||
    typeof sha !== "string" ||
    !hashPattern.test(sha) ||
    body.image_mime !== "image/jpeg" ||
    typeof b64 !== "string" ||
    b64.length > Math.ceil(maxBytes / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(b64) ||
    b64.length % 4 !== 0
  )
    return null;
  const bytes = Buffer.from(b64, "base64");
  if (
    bytes.length < 256 ||
    bytes.length > maxBytes ||
    bytes[0] !== 255 ||
    bytes[1] !== 216 ||
    bytes[bytes.length - 2] !== 255 ||
    bytes[bytes.length - 1] !== 217 ||
    crypto.createHash("sha256").update(bytes).digest("hex") !== sha
  )
    return null;
  const metadata = body.metadata;
  if (
    !metadata ||
    typeof metadata !== "object" ||
    Array.isArray(metadata) ||
    JSON.stringify(metadata).length > 8192 ||
    (metadata as Record<string, unknown>).image_role !== "camera-original" ||
    (metadata as Record<string, unknown>).processing_profile !==
      "fundus-original-v1"
  )
    return null;
  return {
    id,
    sha,
    bytes,
    metadata: metadata as Record<string, unknown>,
    device:
      typeof body.device_id === "string"
        ? body.device_id.slice(0, 128)
        : undefined,
  };
}

async function prepare(record: RecordData) {
  if (
    !active ||
    active.capture_id !== record.capture_id ||
    !["received", "preparing"].includes(active.state)
  )
    return;
  try {
    active = { ...active, state: "preparing" };
    await saveRecord(active);
    publish();
    const original = await fs.readFile(
      path.join(folder(record.capture_id), "original.jpg"),
    );
    const mlURL = process.env.ML_SERVICE_URL ?? "http://127.0.0.1:8001";
    const response = await fetch(`${mlURL}/prepare-retinascope`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image_base64: original.toString("base64") }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) {
      const error = (await response.json().catch(() => ({}))) as {
        detail?: string;
      };
      throw new Error(error.detail ?? `preparation-http-${response.status}`);
    }
    const image = (await response.json()) as {
      image_base64: string;
      image_mime: string;
      roi_box: number[];
      quality: Record<string, unknown>;
    };
    if (
      image.image_mime !== "image/jpeg" ||
      !Array.isArray(image.roi_box) ||
      image.roi_box.length !== 4 ||
      image.quality?.profile !== "fundus-original-v1"
    )
      throw new Error("invalid-preparation-response");
    const bytes = Buffer.from(image.image_base64, "base64");
    if (bytes.length < 256 || bytes.length > maxBytes)
      throw new Error("invalid-prepared-image-size");
    await atomicFile(
      path.join(folder(record.capture_id), "prepared.jpg"),
      bytes,
    );
    if (!active || active.capture_id !== record.capture_id) return;
    active = {
      ...active,
      state: "prepared",
      preparation: { roi_box: image.roi_box, quality: image.quality },
    };
    await saveRecord(active);
    publish();
  } catch (error) {
    if (!active || active.capture_id !== record.capture_id) return;
    active = {
      ...active,
      state: "failed",
      failure:
        error instanceof Error
          ? error.message.slice(0, 120)
          : "preparation-failed",
    };
    await saveRecord(active).catch(() => undefined);
    publish();
  }
}

router.get("/retinascope/status", async (req, res) => {
  if (!phoneOnly(req, res)) return;
  touchClientSession(req);
  await load();
  res.json(status());
});

router.post("/retinascope/client/ready", (req, res) => {
  if (!phoneOnly(req, res)) return;
  touchClientSession(req);
  clientCaptureReady = true;
  publish();
  res.json({ ok: true, ...status(), state: "ready" });
});

router.post("/retinascope/client/standby", (req, res) => {
  if (!phoneOnly(req, res)) return;
  touchClientSession(req);
  clientCaptureReady = false;
  publish();
  res.json({ ok: true, ...status(), state: "connected" });
});

router.post("/retinascope/client/disconnect", (req, res) => {
  if (!phoneOnly(req, res)) return;
  lastClientHeartbeat = 0;
  clientCaptureReady = false;
  if (clientExpirationTimer) {
    clearTimeout(clientExpirationTimer);
    clientExpirationTimer = null;
  }
  publish();
  res.json({ ok: true, state: "disconnected" });
});
const pairingTokens = new Set<string>();

router.get("/retinascope/pairing", (req, res) => {
  if (!localOrLanOnly(req, res)) return;
  const key = process.env.RETINASCOPE_SHARED_SECRET ?? "";
  if (key.length < 16) {
    res.status(503).json({ error: "Pairing key not configured" });
    return;
  }
  const addresses = process.env.CARDIO_ENABLE_LAN !== "1" ? ["127.0.0.1"] : Object.values(os.networkInterfaces())
    .flatMap((value) => value ?? [])
    .filter((value) => value.family === "IPv4" && !value.internal)
    .map((value) => value.address)
    .filter(
      (address) =>
        address.startsWith("192.168.") ||
        address.startsWith("10.") ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(address) ||
        address.startsWith("169.254."),
    )
    .sort(
      (a, b) =>
        Number(b.startsWith("192.168.")) - Number(a.startsWith("192.168.")),
    );

  const token = crypto.randomBytes(16).toString("hex");
  pairingTokens.add(token);
  setTimeout(() => pairingTokens.delete(token), 5 * 60 * 1000); // 5 min expiry

  res.json({ token, key, port: Number(process.env.PORT ?? 8080), addresses });
});

router.post("/retinascope/exchange", (req, res) => {
  if (!localOrLanOnly(req, res)) return;
  const { token } = req.body;
  if (!token || typeof token !== "string") {
    res.status(400).json({ error: "Missing token" });
    return;
  }
  if (!pairingTokens.has(token)) {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }

  pairingTokens.delete(token); // Single use
  touchClientSession(req);
  res.json({ key: process.env.RETINASCOPE_SHARED_SECRET ?? "" });
});

router.post("/retinascope/desktop/heartbeat", async (req, res) => {
  if (!localOnly(req, res)) return;
  await load();
  desktopLease = Date.now() + 8_000;
  res.json(desktopStatus());
});
router.post("/retinascope/desktop/inactive", (req, res) => {
  if (!localOnly(req, res)) return;
  desktopLease = 0;
  res.json(desktopStatus());
});
router.get("/retinascope/events", async (req, res) => {
  if (!localOnly(req, res)) return;
  await load();
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  res.write(`event: state\ndata: ${JSON.stringify(desktopStatus())}\n\n`);
  subscribers.add(res);
  const timer = setInterval(() => res.write(": heartbeat\n\n"), 15_000);
  req.on("close", () => {
    clearInterval(timer);
    subscribers.delete(res);
  });
});
router.post("/retinascope/captures", async (req, res) => {
  if (!phoneOnly(req, res)) return;
  touchClientSession(req);
  await load();
  const image = parse(req.body as Record<string, unknown>);
  if (!image) {
    res.status(400).json({ error: "Invalid JPEG, metadata or SHA-256" });
    return;
  }
  const previous = await readRecord(image.id);
  if (previous) {
    if (previous.image_sha256 !== image.sha) {
      res.status(409).json({ error: "Capture ID belongs to different bytes" });
      return;
    }
    if (
      !active &&
      ["received", "preparing", "prepared"].includes(previous.state)
    ) {
      await atomicFile(activePath, JSON.stringify({ capture_id: image.id }));
      active = previous;
      publish();
      if (previous.state !== "prepared") void prepare(previous);
    }
    res.status(200).json(receipt(previous));
    return;
  }
  if (active || reserved || desktopLease <= Date.now()) {
    res.status(409).json({ error: "Mac desktop is not waiting", ...status() });
    return;
  }
  reserved = true;
  const record: RecordData = {
    capture_id: image.id,
    image_sha256: image.sha,
    received_at: new Date().toISOString(),
    state: "received",
    device_id: image.device,
    metadata: image.metadata,
  };
  try {
    await fs.rm(folder(image.id), { recursive: true, force: true });
    await fs.mkdir(folder(image.id), { recursive: false });
    await atomicFile(path.join(folder(image.id), "original.jpg"), image.bytes);
    await saveRecord(record);
    await atomicFile(activePath, JSON.stringify({ capture_id: image.id }));
    active = record;
    reserved = false;
    publish();
    res.status(201).json(receipt(record));
    void prepare(record);
  } catch {
    reserved = false;
    await fs
      .rm(folder(image.id), { recursive: true, force: true })
      .catch(() => undefined);
    await fs.rm(activePath, { force: true }).catch(() => undefined);
    res.status(500).json({ error: "Could not commit original locally" });
  }
});
router.get("/retinascope/captures/:id/prepared", async (req, res) => {
  if (!localOnly(req, res)) return;
  await load();
  if (
    !idPattern.test(req.params.id) ||
    active?.capture_id !== req.params.id ||
    !["prepared", "analyzing", "completed"].includes(active.state)
  ) {
    res.status(404).json({ error: "Prepared capture not available" });
    return;
  }
  try {
    const bytes = await fs.readFile(
      path.join(folder(req.params.id), "prepared.jpg"),
    );
    res.json({
      capture_id: req.params.id,
      image_base64: bytes.toString("base64"),
      image_mime: "image/jpeg",
      preparation: active.preparation,
    });
  } catch {
    res.status(500).json({ error: "Prepared image missing" });
  }
});
router.post("/retinascope/captures/:id/state", async (req, res) => {
  if (!localOnly(req, res)) return;
  await load();
  if (!active || active.capture_id !== req.params.id) {
    res.status(404).json({ error: "Capture not active" });
    return;
  }
  const next = req.body?.state;
  const allowed =
    (active.state === "prepared" && next === "analyzing") ||
    (active.state === "analyzing" &&
      (next === "completed" || next === "failed"));
  if (!allowed) {
    res.status(409).json({ error: "Invalid capture transition", ...desktopStatus() });
    return;
  }
  active = { ...active, state: next as State };
  await saveRecord(active);
  publish();
  res.json(desktopStatus());
});
router.post("/retinascope/ready", async (req, res) => {
  if (!localOnly(req, res)) return;
  await load();
  if (active && !["completed", "failed"].includes(active.state)) {
    res.status(409).json({ error: "Capture has not finished", ...desktopStatus() });
    return;
  }
  await fs.rm(activePath, { force: true });
  active = null;
  publish();
  res.json(desktopStatus());
});
export default router;
