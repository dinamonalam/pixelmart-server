import { Router } from "express";
import { getMyOrders, getOrderById } from "../controllers/order.controller.js";
import { verifyBuyer, verifyToken } from "../middlewares/auth.js";

const orderRouter = Router();

orderRouter.get("/mine", verifyToken, verifyBuyer, getMyOrders);
orderRouter.get("/:id", verifyToken, getOrderById);

export default orderRouter;
