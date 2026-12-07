import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

// Used by RetinaScope5s iPhone app for Mac discovery verification
router.get("/health/ping", (_req, res) => {
  res.json({ status: "ok", service: "CardioVisionAI", pid: process.pid, runtime_id: process.env.CARDIO_RUNTIME_ID ?? null, timestamp: new Date().toISOString() });
});

export default router;
