import { Router } from "express";
import { downloadPurchasedAsset } from "../controllers/order.controller.js";
import { verifyToken } from "../middlewares/auth.js";

const downloadRouter = Router();

downloadRouter.get("/:productId", verifyToken, downloadPurchasedAsset);

export default downloadRouter;
