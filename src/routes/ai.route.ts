import { Router } from "express";
import { getAiRecommendations } from "../controllers/ai.controller.js";

const aiRouter = Router();

aiRouter.post("/recommendations", getAiRecommendations);

export default aiRouter;
