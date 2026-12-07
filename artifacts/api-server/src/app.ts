import "./lib/env";
import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import crypto from "node:crypto";
import router from "./routes";
import { logger } from "./lib/logger";
import { networkTrace, recordRequestBody } from "./lib/network-trace";

const app: Express = express();
app.use(networkTrace);

// Rate Limiting: 100 requests per 15 minutes per IP
// Skip retinascope endpoints (handled by their own auth) and local health probes
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { error: "Too many requests from this IP, please try again after 15 minutes" },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path.startsWith("/api/retinascope") || req.path.startsWith("/api/health"),
});
app.use(limiter);

// Advanced Perimeter Security
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'", "wss://generativelanguage.googleapis.com"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
const LOCAL_NET_RE = /^https?:\/\/(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})(:\d+)?$/;
app.use(cors({
  origin: (origin, callback) => {
    const local = origin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    const lan = process.env.CARDIO_ENABLE_LAN === "1" && origin && LOCAL_NET_RE.test(origin);
    callback(null, !origin || Boolean(local || lan));
  },
  credentials: true,
}));
app.post("/api/retinascope/captures", (req, res, next) => {
  // Reject unpaired large uploads before Express allocates a JSON body.
  const expected = Buffer.from(process.env.RETINASCOPE_SHARED_SECRET ?? "", "utf8");
  const offered = Buffer.from(req.get("x-retinascope-key") ?? "", "utf8");
  if (expected.length < 16) { res.status(503).json({ error: "Pairing key not configured" }); return; }
  if (expected.length !== offered.length || !crypto.timingSafeEqual(expected, offered)) {
    res.status(401).json({ error: "Invalid pairing key" }); return;
  }
  next();
}, express.json({ limit: "22mb", verify: recordRequestBody }));
app.use(express.json({ limit: "50mb", verify: recordRequestBody }));
app.use(express.urlencoded({ extended: true, limit: "50mb", verify: recordRequestBody }));

app.use("/api", router, (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Global Error Trap to prevent Stack Trace leaks
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  logger.error(err, "Unhandled exception caught by global middleware");
  const statusCode = err.status || err.statusCode || 500;
  res.status(statusCode).json({
    error: "Internal Server Error",
    message: process.env.NODE_ENV === "production" ? "An unexpected error occurred." : err.message
  });
});

export default app;
