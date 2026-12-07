import "./lib/env";
import http from "http";
import { WebSocketServer, WebSocket } from "ws";
import { Bonjour } from "bonjour-service";
import app from "./app";
import { logger } from "./lib/logger";
import { traceClientError } from "./lib/network-trace";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const server = http.createServer(app);

server.on("clientError", (error, socket) => {
  const overflow = (error as NodeJS.ErrnoException).code === "HPE_HEADER_OVERFLOW";
  traceClientError(error);
  if (socket.writable) socket.end(overflow
    ? "HTTP/1.1 431 Request Header Fields Too Large\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
    : "HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
});

const wss = new WebSocketServer({ noServer: true });

function getLiveVoiceApiKey(): string {
  return (
    process.env["VITE_GEMINI_LIVE_API_KEY"] ||
    process.env["GOOGLE_API_KEY"] ||
    process.env["GEMINI_API_KEY"] ||
    ""
  );
}

function getGeminiWsUrl(): string {
  return `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent?key=${getLiveVoiceApiKey()}`;
}

const MAX_CONCURRENT_WS = 5;
const MAX_MESSAGES_PER_MINUTE = 60;

wss.on("connection", (clientWs) => {
  let messageCount = 0;
  const resetInterval = setInterval(() => { messageCount = 0; }, 60_000);

  logger.info("Live voice: client connected, opening Gemini WebSocket");

  const geminiWs = new WebSocket(getGeminiWsUrl());

  // Buffer messages that arrive from the client before Gemini is ready
  const pendingToGemini: Parameters<WebSocket["send"]>[0][] = [];

  geminiWs.on("open", () => {
    logger.info("Live voice: Gemini WebSocket opened");
    // Flush any messages buffered while Gemini was still connecting
    for (const msg of pendingToGemini) {
      geminiWs.send(msg);
    }
    pendingToGemini.length = 0;
  });

  geminiWs.on("message", (data) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(data);
    }
  });

  geminiWs.on("error", (err) => {
    logger.error({ err }, "Live voice: Gemini WebSocket error");
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify({ type: "error", message: "Gemini connection lost due to upstream timeout or quota exhaustion. Attempting recovery..." }));
      clientWs.close(1011, "Gemini connection error");
    }
  });

  geminiWs.on("close", (code, reason) => {
    logger.info(`Live voice: Gemini WebSocket closed code=${code} reason=${reason.toString()}`);
    if (clientWs.readyState === WebSocket.OPEN) {
      if (code !== 1000) {
        clientWs.send(JSON.stringify({ type: "error", message: `Gemini upstream disconnect (Code: ${code}).` }));
      }
      clientWs.close(code, reason);
    }
  });

  clientWs.on("message", (data) => {
    messageCount++;
    if (messageCount > MAX_MESSAGES_PER_MINUTE) {
      clientWs.send(JSON.stringify({ type: "error", message: "Rate limit exceeded" }));
      clientWs.close(1008, "Rate limit exceeded");
      return;
    }

    if (geminiWs.readyState === WebSocket.OPEN) {
      geminiWs.send(data);
    } else {
      // Gemini not yet open — buffer the message (e.g. the setup message)
      pendingToGemini.push(data as Parameters<WebSocket["send"]>[0]);
    }
  });

  clientWs.on("close", (code) => {
    clearInterval(resetInterval);
    logger.info(`Live voice: client disconnected code=${code}`);
    if (geminiWs.readyState === WebSocket.OPEN) {
      geminiWs.close();
    }
  });

  clientWs.on("error", (err) => {
    clearInterval(resetInterval);
    logger.error({ err }, "Live voice: client WebSocket error");
    if (geminiWs.readyState === WebSocket.OPEN) {
      geminiWs.close();
    }
  });
});

server.on("upgrade", (req, socket, head) => {
  const url = req.url ?? "";
  if (url.startsWith("/api/cardio/live-voice")) {
    if (!getLiveVoiceApiKey()) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    // Connection flooding protection: check current active connections
    if (wss.clients.size >= MAX_CONCURRENT_WS) {
      logger.warn("WebSocket connection rejected: max concurrent limit reached");
      socket.write("HTTP/1.1 429 Too Many Requests\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  } else {
    socket.destroy();
  }
});

const lanEnabled = process.env.CARDIO_ENABLE_LAN === "1";
const bindHost = lanEnabled ? (process.env.RETINASCOPE_BIND_HOST ?? "0.0.0.0") : "127.0.0.1";

if ((process.env.RETINASCOPE_SHARED_SECRET?.length ?? 0) < 16) {
  const newSecret = require("crypto").randomBytes(32).toString("hex");
  process.env.RETINASCOPE_SHARED_SECRET = newSecret;
  if (process.env.CARDIO_PACKAGED !== "1") {
    try {
      const fs = require("fs");
      fs.appendFileSync("../../.env", `\nRETINASCOPE_SHARED_SECRET=${newSecret}\n`);
      logger.info("Generated new RETINASCOPE_SHARED_SECRET and saved to .env");
    } catch (e) {
      logger.warn(e, "Could not save new secret to .env");
    }
  } else {
    const userEnvPath = process.env.CARDIO_USER_ENV_PATH;
    if (userEnvPath) {
      try {
        const fs = require("fs");
        const path = require("path");
        fs.mkdirSync(path.dirname(userEnvPath), { recursive: true });
        fs.appendFileSync(userEnvPath, `\nRETINASCOPE_SHARED_SECRET=${newSecret}\n`, { mode: 0o600 });
        logger.info("Generated new RETINASCOPE_SHARED_SECRET and saved to user env");
      } catch (e) {
        logger.warn(e, "Could not save new secret to user env");
      }
    }
  }
}

const bonjour = lanEnabled ? new Bonjour() : undefined;

server.listen(port, bindHost, () => {
  logger.info({ port, host: bindHost }, "Server listening");
  if (bonjour && !["127.0.0.1", "::1", "localhost"].includes(bindHost)) {
    bonjour.publish({ name: 'CardioVisionAI-Mac', type: 'retinascope', port, protocol: 'tcp' });
    logger.info("mDNS Bonjour service _retinascope._tcp published for explicitly enabled LAN");
  }
});

server.on("error", (err: Error) => {
  logger.error({ err }, "Error listening on port");
  bonjour?.destroy();
  process.exit(1);
});
