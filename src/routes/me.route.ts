import { Router } from "express";
import { getMe, updateMe } from "../controllers/me.controller.js";
import { verifyToken } from "../middlewares/auth.js";

const meRouter = Router();

meRouter.get("/", verifyToken, getMe);
meRouter.patch("/", verifyToken, updateMe);

export default meRouter;
