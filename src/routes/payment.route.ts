import { Router } from "express";
import {
  createCheckoutSession,
  markOrderCancelled,
  verifyStripeSession,
} from "../controllers/order.controller.js";
import { verifyBuyer, verifyToken } from "../middlewares/auth.js";

const paymentRouter = Router();

// Note: /api/payments/webhook is mounted directly in app.ts with express.raw()
paymentRouter.post(
  "/create-checkout-session",
  verifyToken,
  verifyBuyer,
  createCheckoutSession
);
paymentRouter.post(
  "/verify-session",
  verifyToken,
  verifyBuyer,
  verifyStripeSession
);
paymentRouter.post(
  "/mark-cancelled",
  verifyToken,
  verifyBuyer,
  markOrderCancelled
);

export default paymentRouter;
