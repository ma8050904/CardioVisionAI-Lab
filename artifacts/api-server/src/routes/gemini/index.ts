import { Router, type IRouter } from "express";

const router: IRouter = Router();

router.post("/gemini/generate-image", async (_req, res) => {
  res.status(501).json({ error: "Image generation is not available in this deployment." });
});

export default router;
