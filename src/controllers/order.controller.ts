import fs from "fs";
import path from "path";
import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { COLLECTIONS, getCollection } from "../config/db.js";
import { env } from "../config/env.js";
import { getStripe } from "../config/stripe.js";
import { AppError } from "../middlewares/errorHandler.js";
import {
  calculateCommissionSplit,
  generateOrderNumber,
  markOrderAsPaid,
  type OrderItemDoc,
} from "../services/order.service.js";
import { resolvePrivateAssetPath } from "../services/storage.service.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const createCheckoutSchema = z.object({
  productIds: z
    .array(z.string().trim().min(1))
    .min(1, "Your cart is empty.")
    .max(20),
  couponCode: z.string().trim().max(40).optional(),
});

const verifySessionSchema = z.object({
  sessionId: z.string().trim().min(3, "Stripe session ID is required."),
});

const cancelOrderSchema = z.object({
  orderId: z.string().trim().optional(),
  sessionId: z.string().trim().optional(),
});

interface EmbeddedCoupon {
  code: string;
  discountType: "percent" | "fixed";
  value: number;
  maxUses: number;
  usedCount: number;
  usedBy?: string[];
  expiresAt?: Date | string;
  isActive: boolean;
}

/**
 * Validates an embedded coupon stored on the Admin user document (`coupons[]`).
 * Keeps total MongoDB collections strictly at 6.
 */
async function validateEmbeddedCoupon(code: string, userId: string, amount: number) {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return null;

  const users = getCollection(COLLECTIONS.USERS);
  const adminWithCoupon = await users.findOne({
    role: "admin",
    "coupons.code": normalized,
  });

  if (!adminWithCoupon || !Array.isArray(adminWithCoupon.coupons)) {
    throw new AppError(`Coupon "${normalized}" is invalid.`, 400);
  }

  const coupon = (adminWithCoupon.coupons as EmbeddedCoupon[]).find(
    (c) => c.code === normalized
  );
  if (!coupon || !coupon.isActive) {
    throw new AppError(`Coupon "${normalized}" is no longer active.`, 400);
  }
  if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
    throw new AppError(`Coupon "${normalized}" has expired.`, 400);
  }
  if (coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) {
    throw new AppError(`Coupon "${normalized}" has reached its usage limit.`, 400);
  }
  if (Array.isArray(coupon.usedBy) && coupon.usedBy.includes(userId)) {
    throw new AppError("You have already used this coupon.", 400);
  }

  const discount =
    coupon.discountType === "percent"
      ? Number(((amount * coupon.value) / 100).toFixed(2))
      : Number(Math.min(amount, coupon.value).toFixed(2));

  return {
    adminId: adminWithCoupon._id,
    code: coupon.code,
    discount: Math.min(amount, Math.max(0, discount)),
    discountType: coupon.discountType,
    value: coupon.value,
  };
}

/**
 * POST /api/payments/create-checkout-session (Buyer only)
 * Computes all prices server-side from MongoDB and initiates a Stripe Checkout Session.
 */
export const createCheckoutSession = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);

  const parsed = createCheckoutSchema.parse(req.body);
  const uniqueIds = Array.from(new Set(parsed.productIds));
  const objectIds = uniqueIds
    .filter((id) => ObjectId.isValid(id))
    .map((id) => new ObjectId(id));

  if (objectIds.length === 0) {
    throw new AppError("No valid products found in checkout request.", 400);
  }

  const productsCol = getCollection(COLLECTIONS.PRODUCTS);
  const dbProducts = await productsCol
    .find({ _id: { $in: objectIds }, status: "approved" })
    .toArray();

  if (dbProducts.length === 0) {
    throw new AppError("Selected products are unavailable or not approved.", 404);
  }

  // Reject buying own product
  const ownProduct = dbProducts.find((p) => p.sellerId === req.user!.id);
  if (ownProduct) {
    throw new AppError("You cannot purchase your own product.", 400);
  }

  let subtotal = 0;
  let productDiscountTotal = 0;

  const items: OrderItemDoc[] = dbProducts.map((product) => {
    const regularPrice = Number(product.price || 0);
    const hasDiscount =
      product.discountPrice !== null &&
      product.discountPrice !== undefined &&
      Number(product.discountPrice) > 0 &&
      Number(product.discountPrice) < regularPrice;
    const unitPrice = hasDiscount ? Number(product.discountPrice) : regularPrice;

    subtotal += regularPrice;
    productDiscountTotal += regularPrice - unitPrice;

    const { grossSale, commission, netEarnings } = calculateCommissionSplit(unitPrice);

    return {
      productId: String(product._id),
      productSlug: String(product.slug),
      productName: String(product.name),
      thumbnail: String(product.thumbnail),
      category: String(product.category),
      fileType: String(product.fileType || "ZIP"),
      fileSize: String(product.fileSize || "N/A"),
      originalFileName: String(product.originalFileName || `${product.slug}.zip`),
      sellerId: String(product.sellerId),
      sellerName: String(product.sellerName),
      quantity: 1,
      unitPrice,
      regularPrice,
      grossSale,
      commission,
      netEarnings,
      downloadCount: 0,
      lastDownloadedAt: null,
    };
  });

  const amountAfterProductDiscount = Number(
    Math.max(0, subtotal - productDiscountTotal).toFixed(2)
  );

  // Optional embedded coupon validation
  let couponApplied: { code: string; discount: number } | null = null;
  let couponAdminId: ObjectId | string | null = null;
  if (parsed.couponCode?.trim()) {
    const validated = await validateEmbeddedCoupon(
      parsed.couponCode,
      req.user.id,
      amountAfterProductDiscount
    );
    if (validated) {
      couponApplied = { code: validated.code, discount: validated.discount };
      couponAdminId = validated.adminId;
    }
  }

  const couponDiscount = couponApplied?.discount ?? 0;
  const finalAmount = Number(
    Math.max(0, amountAfterProductDiscount - couponDiscount).toFixed(2)
  );

  const now = new Date();
  const orderNumber = generateOrderNumber();

  const orderDoc = {
    orderNumber,
    buyerId: req.user.id,
    buyerName: req.user.name,
    buyerEmail: req.user.email,
    items,
    subtotal: Number(subtotal.toFixed(2)),
    productDiscount: Number(productDiscountTotal.toFixed(2)),
    couponCode: couponApplied?.code ?? null,
    couponDiscount: Number(couponDiscount.toFixed(2)),
    discountAmount: Number((productDiscountTotal + couponDiscount).toFixed(2)),
    totalAmount: finalAmount,
    currency: "USD",
    paymentStatus: "pending",
    orderStatus: "pending",
    payment: {
      gateway: "stripe",
      status: "pending",
      transactionId: null as string | null,
      stripeSessionId: null as string | null,
      paymentIntentId: null as string | null,
      validatedAt: null as Date | null,
    },
    createdAt: now,
    updatedAt: now,
  };

  const ordersCol = getCollection(COLLECTIONS.ORDERS);
  const insertResult = await ordersCol.insertOne(orderDoc);
  const orderId = String(insertResult.insertedId);

  // Handle free ($0) order immediately on the server without hitting Stripe
  if (finalAmount === 0) {
    await markOrderAsPaid(
      { orderId },
      {
        transactionId: `FREE-${orderNumber}`,
        gateway: "free",
        rawStatus: "paid",
      }
    );

    if (couponApplied && couponAdminId) {
      await getCollection(COLLECTIONS.USERS).updateOne(
        { _id: couponAdminId as ObjectId, "coupons.code": couponApplied.code },
        {
          $inc: { "coupons.$.usedCount": 1 },
          $addToSet: { "coupons.$.usedBy": req.user.id },
        }
      );
    }

    return sendSuccess(res, {
      statusCode: 201,
      message: "Free order completed successfully!",
      data: {
        orderId,
        orderNumber,
        freeOrder: true,
        url: `${env.CLIENT_URL.replace(/\/+$/, "")}/payment/success?order_id=${orderId}`,
      },
    });
  }

  // Create Stripe Checkout Session
  const stripe = getStripe();
  const clientBase = env.CLIENT_URL.replace(/\/+$/, "");

  // Proportionally distribute coupon discount across Stripe line items so total matches server calculation
  const ratio =
    amountAfterProductDiscount > 0
      ? finalAmount / amountAfterProductDiscount
      : 1;

  const lineItems = items.map((item) => {
    const unitCents = Math.max(50, Math.round(item.unitPrice * ratio * 100));
    return {
      price_data: {
        currency: "usd",
        unit_amount: unitCents,
        product_data: {
          name: item.productName,
          description: `${item.category} • ${item.fileType} (${item.fileSize})`,
          images: item.thumbnail.startsWith("https://")
            ? [item.thumbnail]
            : undefined,
        },
      },
      quantity: 1,
    };
  });

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: req.user.email,
    payment_method_types: ["card"],
    line_items: lineItems,
    metadata: {
      orderId,
      orderNumber,
      buyerId: req.user.id,
      couponCode: couponApplied?.code ?? "",
    },
    success_url: `${clientBase}/payment/success?session_id={CHECKOUT_SESSION_ID}&order_id=${orderId}`,
    cancel_url: `${clientBase}/payment/cancelled?order_id=${orderId}`,
  });

  await ordersCol.updateOne(
    { _id: insertResult.insertedId },
    {
      $set: {
        "payment.stripeSessionId": session.id,
        updatedAt: new Date(),
      },
    }
  );

  // Record coupon consumption atomically when applied
  if (couponApplied && couponAdminId) {
    await getCollection(COLLECTIONS.USERS).updateOne(
      { _id: couponAdminId as ObjectId, "coupons.code": couponApplied.code },
      {
        $inc: { "coupons.$.usedCount": 1 },
        $addToSet: { "coupons.$.usedBy": req.user.id },
      }
    );
  }

  return sendSuccess(res, {
    statusCode: 201,
    message: "Stripe checkout session created",
    data: {
      orderId,
      orderNumber,
      sessionId: session.id,
      url: session.url,
    },
  });
});

/**
 * POST /api/payments/webhook
 * Mounted with express.raw({ type: "application/json" }) BEFORE express.json()!
 */
export const handleStripeWebhook = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const stripe = getStripe();
    const signature = req.headers["stripe-signature"];

    if (!env.STRIPE_WEBHOOK_SECRET || !signature) {
      res.status(400).send("Missing Stripe webhook secret or signature.");
      return;
    }

    const event = stripe.webhooks.constructEvent(
      req.body as Buffer,
      signature,
      env.STRIPE_WEBHOOK_SECRET
    );

    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      const orderId = session.metadata?.orderId;
      await markOrderAsPaid(
        { orderId, stripeSessionId: session.id },
        {
          transactionId:
            typeof session.payment_intent === "string"
              ? session.payment_intent
              : session.id,
          paymentIntentId:
            typeof session.payment_intent === "string"
              ? session.payment_intent
              : undefined,
          gateway: "stripe",
          rawStatus: session.payment_status,
        }
      );
    } else if (event.type === "checkout.session.expired") {
      const session = event.data.object;
      const ordersCol = getCollection(COLLECTIONS.ORDERS);
      await ordersCol.updateOne(
        { "payment.stripeSessionId": session.id, paymentStatus: "pending" },
        {
          $set: {
            paymentStatus: "cancelled",
            orderStatus: "cancelled",
            "payment.status": "cancelled",
            updatedAt: new Date(),
          },
        }
      );
    } else if (event.type === "payment_intent.payment_failed") {
      const pi = event.data.object;
      const ordersCol = getCollection(COLLECTIONS.ORDERS);
      await ordersCol.updateOne(
        { "payment.paymentIntentId": pi.id, paymentStatus: "pending" },
        {
          $set: {
            paymentStatus: "failed",
            orderStatus: "failed",
            "payment.status": "failed",
            updatedAt: new Date(),
          },
        }
      );
    }

    res.status(200).json({ received: true });
  } catch (err) {
    console.error("Stripe webhook error:", err);
    res.status(400).send("Webhook verification failed.");
  }
};

/**
 * POST /api/payments/verify-session (Buyer only)
 * Server-side confirmation directly from Stripe API when redirected to /payment/success.
 */
export const verifyStripeSession = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);

  const { sessionId } = verifySessionSchema.parse(req.body);
  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId);

  const ordersCol = getCollection(COLLECTIONS.ORDERS);
  const existingOrder = await ordersCol.findOne({
    "payment.stripeSessionId": session.id,
  });

  if (!existingOrder) {
    throw new AppError("Order associated with this payment was not found.", 404);
  }

  if (existingOrder.buyerId !== req.user.id && req.user.role !== "admin") {
    throw new AppError("You are not authorized to verify this order.", 403);
  }

  if (session.payment_status === "paid") {
    const paidOrder = await markOrderAsPaid(
      { orderId: String(existingOrder._id), stripeSessionId: session.id },
      {
        transactionId:
          typeof session.payment_intent === "string"
            ? session.payment_intent
            : session.id,
        paymentIntentId:
          typeof session.payment_intent === "string"
            ? session.payment_intent
            : undefined,
        gateway: "stripe",
        rawStatus: session.payment_status,
      }
    );

    return sendSuccess(res, {
      message: "Payment verified successfully!",
      data: paidOrder,
    });
  }

  throw new AppError(
    `Payment is not completed yet (status: ${session.payment_status}).`,
    400
  );
});

/**
 * POST /api/payments/mark-cancelled (Buyer only — never marks an order paid!)
 */
export const markOrderCancelled = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);

  const { orderId, sessionId } = cancelOrderSchema.parse(req.body);
  const filter: Record<string, unknown> = {
    buyerId: req.user.id,
    paymentStatus: "pending",
  };

  if (orderId && ObjectId.isValid(orderId)) {
    filter._id = new ObjectId(orderId);
  } else if (sessionId) {
    filter["payment.stripeSessionId"] = sessionId;
  } else {
    throw new AppError("Order ID or session ID is required.", 400);
  }

  const ordersCol = getCollection(COLLECTIONS.ORDERS);
  await ordersCol.updateOne(filter, {
    $set: {
      paymentStatus: "cancelled",
      orderStatus: "cancelled",
      "payment.status": "cancelled",
      updatedAt: new Date(),
    },
  });

  return sendSuccess(res, { message: "Order marked as cancelled." });
});

/**
 * GET /api/orders/mine (Buyer only)
 */
export const getMyOrders = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);

  const ordersCol = getCollection(COLLECTIONS.ORDERS);
  const data = await ordersCol
    .find({ buyerId: req.user.id })
    .sort({ createdAt: -1 })
    .toArray();

  return sendSuccess(res, {
    message: "Your orders retrieved",
    data,
  });
});

/**
 * GET /api/orders/:id (Buyer owner or Admin)
 */
export const getOrderById = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);
  const { id } = req.params;
  if (!ObjectId.isValid(id)) throw new AppError("Invalid order ID.", 400);

  const ordersCol = getCollection(COLLECTIONS.ORDERS);
  const order = await ordersCol.findOne({ _id: new ObjectId(id) });
  if (!order) throw new AppError("Order not found.", 404);

  if (order.buyerId !== req.user.id && req.user.role !== "admin") {
    throw new AppError("You are not authorized to view this order.", 403);
  }

  return sendSuccess(res, {
    message: "Order details retrieved",
    data: order,
  });
});

/**
 * GET /api/downloads/:productId
 * Proxies private digital asset ONLY to verified paid Buyers (or product Seller / Admin).
 */
export const downloadPurchasedAsset = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);
  const { productId } = req.params;

  if (!ObjectId.isValid(productId)) {
    throw new AppError("Invalid product ID.", 400);
  }

  const productsCol = getCollection(COLLECTIONS.PRODUCTS);
  const product = await productsCol.findOne({ _id: new ObjectId(productId) });
  if (!product) throw new AppError("Product not found.", 404);

  const isSellerOwner = product.sellerId === req.user.id;
  const isAdmin = req.user.role === "admin";

  if (!isSellerOwner && !isAdmin) {
    const ordersCol = getCollection(COLLECTIONS.ORDERS);
    const paidOrder = await ordersCol.findOne({
      buyerId: req.user.id,
      paymentStatus: "paid",
      "items.productId": productId,
    });

    if (!paidOrder) {
      throw new AppError(
        "Purchase verification failed. Only paid buyers can download this asset.",
        403
      );
    }

    // Track download access inside buyer's order item
    await ordersCol.updateOne(
      { _id: paidOrder._id, "items.productId": productId },
      {
        $inc: { "items.$.downloadCount": 1 },
        $set: { "items.$.lastDownloadedAt": new Date(), updatedAt: new Date() },
      }
    );
  }

  const storageKey = product.storageKey as string | undefined;
  if (!storageKey) {
    throw new AppError("No downloadable file is attached to this product.", 404);
  }

  const fullPath = resolvePrivateAssetPath(storageKey);
  if (!fs.existsSync(fullPath)) {
    throw new AppError(
      "Asset file is currently unavailable on storage. Please contact support.",
      404
    );
  }

  const downloadName = String(
    product.originalFileName || `${product.slug}${path.extname(fullPath)}`
  ).replace(/["\r\n]/g, "");

  res.download(fullPath, downloadName);
});
