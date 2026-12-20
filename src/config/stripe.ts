import Stripe from "stripe";
import { env } from "./env.js";
import { AppError } from "../middlewares/errorHandler.js";

let stripeInstance: Stripe | null = null;

export function getStripe(): Stripe {
  if (!env.STRIPE_SECRET_KEY) {
    throw new AppError(
      "Stripe is not configured on the server. Add STRIPE_SECRET_KEY to server/.env.",
      503
    );
  }

  if (!stripeInstance) {
    stripeInstance = new Stripe(env.STRIPE_SECRET_KEY);
  }

  return stripeInstance;
}
