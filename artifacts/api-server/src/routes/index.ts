import { Router, type IRouter } from "express";
import healthRouter from "./health";
import cardioRouter from "./cardio";
import geminiRouter from "./gemini";
import retinaScopeRouter from "./retinascope-v2";

const router: IRouter = Router();

router.use(healthRouter);
router.use(cardioRouter);
router.use(geminiRouter);
router.use(retinaScopeRouter);

export default router;
