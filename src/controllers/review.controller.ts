import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { COLLECTIONS, getCollection } from "../config/db.js";
import { AppError } from "../middlewares/errorHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const createReviewSchema = z.object({
  productId: z.string().trim().min(1, "Product ID is required."),
  rating: z.coerce.number().int().min(1, "Rating must be 1–5.").max(5, "Rating must be 1–5."),
  comment: z
    .string()
    .trim()
    .min(5, "Comment must be at least 5 characters.")
    .max(1000, "Comment cannot exceed 1000 characters."),
});

const updateReviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5).optional(),
  comment: z.string().trim().min(5).max(1000).optional(),
});

const moderateRemoveSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, "Moderation reason is required (at least 5 characters).")
    .max(500),
});

/**
 * Recalculates product rating & reviewCount via MongoDB aggregation pipeline.
 * Only counts visible (non-removed) reviews.
 */
async function recalculateProductRating(productId: string): Promise<void> {
  if (!ObjectId.isValid(productId)) return;

  const reviewsCol = getCollection(COLLECTIONS.REVIEWS);
  const productsCol = getCollection(COLLECTIONS.PRODUCTS);

  const stats = await reviewsCol
    .aggregate([
      { $match: { productId, isRemoved: { $ne: true } } },
      {
        $group: {
          _id: "$productId",
          avgRating: { $avg: "$rating" },
          count: { $sum: 1 },
        },
      },
    ])
    .toArray();

  const avgRating = stats[0]?.avgRating ? Number(Number(stats[0].avgRating).toFixed(2)) : 0;
  const reviewCount = Number(stats[0]?.count ?? 0);

  await productsCol.updateOne(
    { _id: new ObjectId(productId) },
    { $set: { rating: avgRating, reviewCount, updatedAt: new Date() } }
  );
}

/**
 * POST /api/reviews (Buyer only)
 * Enforces verified purchase, no self-review, and strictly one review per product per buyer.
 */
export const createReview = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);

  const parsed = createReviewSchema.parse(req.body);
  if (!ObjectId.isValid(parsed.productId)) {
    throw new AppError("Invalid product ID.", 400);
  }

  const productsCol = getCollection(COLLECTIONS.PRODUCTS);
  const product = await productsCol.findOne({
    _id: new ObjectId(parsed.productId),
    status: "approved",
  });

  if (!product) {
    throw new AppError("Product not found or not available for review.", 404);
  }

  // Sellers can never review their own products
  if (product.sellerId === req.user.id) {
    throw new AppError("Sellers cannot review their own products.", 403);
  }

  // Verify the logged-in buyer completed a PAID order containing this product
  const ordersCol = getCollection(COLLECTIONS.ORDERS);
  const paidOrder = await ordersCol.findOne({
    buyerId: req.user.id,
    paymentStatus: "paid",
    "items.productId": parsed.productId,
  });

  if (!paidOrder) {
    throw new AppError(
      "Only verified purchasers can review this product. Purchase it first to leave feedback.",
      403
    );
  }

  const reviewsCol = getCollection(COLLECTIONS.REVIEWS);
  const existing = await reviewsCol.findOne({
    productId: parsed.productId,
    buyerId: req.user.id,
  });

  if (existing) {
    throw new AppError(
      "You have already reviewed this product. You can update your existing review instead.",
      409
    );
  }

  const now = new Date();
  const reviewDoc = {
    productId: parsed.productId,
    productName: String(product.name),
    productSlug: String(product.slug),
    productThumbnail: String(product.thumbnail),
    sellerId: String(product.sellerId),
    buyerId: req.user.id,
    buyerName: req.user.name,
    buyerImage: req.user.image ?? null,
    orderId: String(paidOrder._id),
    rating: parsed.rating,
    comment: parsed.comment,
    isRemoved: false,
    moderationReason: "",
    createdAt: now,
    updatedAt: now,
  };

  const result = await reviewsCol.insertOne(reviewDoc);
  await recalculateProductRating(parsed.productId);

  return sendSuccess(res, {
    statusCode: 201,
    message: "Review submitted successfully.",
    data: { _id: result.insertedId, ...reviewDoc },
  });
});

/**
 * GET /api/reviews/mine (Buyer only)
 * Returns the logged-in buyer's reviews plus eligible purchased products not yet reviewed.
 */
export const getMyReviews = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);

  const reviewsCol = getCollection(COLLECTIONS.REVIEWS);
  const ordersCol = getCollection(COLLECTIONS.ORDERS);

  const [reviews, paidOrders] = await Promise.all([
    reviewsCol
      .find({ buyerId: req.user.id, isRemoved: { $ne: true } })
      .sort({ createdAt: -1 })
      .toArray(),
    ordersCol
      .find({ buyerId: req.user.id, paymentStatus: "paid" })
      .sort({ createdAt: -1 })
      .toArray(),
  ]);

  const reviewedProductIds = new Set(reviews.map((r) => String(r.productId)));
  const eligibleMap = new Map<
    string,
    { productId: string; productName: string; productSlug: string; thumbnail: string }
  >();

  for (const order of paidOrders) {
    const items = (order.items as Array<Record<string, unknown>>) || [];
    for (const item of items) {
      const pid = String(item.productId);
      if (!reviewedProductIds.has(pid) && !eligibleMap.has(pid)) {
        eligibleMap.set(pid, {
          productId: pid,
          productName: String(item.productName || "Digital Product"),
          productSlug: String(item.productSlug || pid),
          thumbnail: String(item.thumbnail || ""),
        });
      }
    }
  }

  return sendSuccess(res, {
    message: "Buyer reviews retrieved",
    data: {
      reviews,
      eligibleProducts: Array.from(eligibleMap.values()),
    },
  });
});

/**
 * GET /api/reviews/seller (Seller only — read-only, filterable by productId & rating)
 */
export const getSellerReviews = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);

  const productId =
    typeof req.query.productId === "string" ? req.query.productId.trim() : "";
  const ratingFilter =
    req.query.rating !== undefined && req.query.rating !== ""
      ? Number(req.query.rating)
      : null;

  const filter: Record<string, unknown> = {
    sellerId: req.user.id,
    isRemoved: { $ne: true },
  };

  if (productId) filter.productId = productId;
  if (ratingFilter !== null && !Number.isNaN(ratingFilter) && ratingFilter >= 1 && ratingFilter <= 5) {
    filter.rating = ratingFilter;
  }

  const reviewsCol = getCollection(COLLECTIONS.REVIEWS);
  const productsCol = getCollection(COLLECTIONS.PRODUCTS);

  const [reviews, products] = await Promise.all([
    reviewsCol.find(filter).sort({ createdAt: -1 }).toArray(),
    productsCol
      .find({ sellerId: req.user.id })
      .project({ name: 1 })
      .sort({ name: 1 })
      .toArray(),
  ]);

  return sendSuccess(res, {
    message: "Seller product reviews retrieved",
    data: {
      reviews,
      products: products.map((p) => ({
        _id: String(p._id),
        name: String(p.name),
      })),
    },
  });
});

/**
 * GET /api/reviews/admin (Admin only — lists all reviews including moderated/removed)
 */
export const getAdminReviews = asyncHandler(async (req: Request, res: Response) => {
  const status = typeof req.query.status === "string" ? req.query.status : "";
  const filter: Record<string, unknown> = {};

  if (status === "visible") filter.isRemoved = { $ne: true };
  if (status === "removed") filter.isRemoved = true;

  const reviewsCol = getCollection(COLLECTIONS.REVIEWS);
  const data = await reviewsCol.find(filter).sort({ createdAt: -1 }).toArray();

  return sendSuccess(res, {
    message: "All marketplace reviews retrieved",
    data,
  });
});

/**
 * PATCH /api/reviews/:id (Buyer owner only)
 */
export const updateOwnReview = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);
  const { id } = req.params;
  if (!ObjectId.isValid(id)) throw new AppError("Invalid review ID.", 400);

  const parsed = updateReviewSchema.parse(req.body);
  if (parsed.rating === undefined && parsed.comment === undefined) {
    throw new AppError("Provide a rating or comment to update.", 400);
  }

  const reviewsCol = getCollection(COLLECTIONS.REVIEWS);
  const existing = await reviewsCol.findOne({ _id: new ObjectId(id) });
  if (!existing || existing.isRemoved) {
    throw new AppError("Review not found.", 404);
  }

  if (existing.buyerId !== req.user.id) {
    throw new AppError("You can only edit your own reviews.", 403);
  }

  const updateFields: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.rating !== undefined) updateFields.rating = parsed.rating;
  if (parsed.comment !== undefined) updateFields.comment = parsed.comment;

  const updated = await reviewsCol.findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: updateFields },
    { returnDocument: "after" }
  );

  await recalculateProductRating(String(existing.productId));

  return sendSuccess(res, {
    message: "Review updated successfully.",
    data: updated,
  });
});

/**
 * DELETE /api/reviews/:id (Buyer owner only — sellers cannot delete customer reviews)
 */
export const deleteOwnReview = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);
  const { id } = req.params;
  if (!ObjectId.isValid(id)) throw new AppError("Invalid review ID.", 400);

  const reviewsCol = getCollection(COLLECTIONS.REVIEWS);
  const existing = await reviewsCol.findOne({ _id: new ObjectId(id) });
  if (!existing) throw new AppError("Review not found.", 404);

  if (existing.buyerId !== req.user.id) {
    throw new AppError("You can only delete your own reviews.", 403);
  }

  await reviewsCol.deleteOne({ _id: new ObjectId(id) });
  await recalculateProductRating(String(existing.productId));

  return sendSuccess(res, {
    message: "Review deleted successfully.",
    data: { deleted: true, _id: id },
  });
});

/**
 * PATCH /api/reviews/:id/remove (Admin moderation — requires moderation reason)
 */
export const removeReviewByAdmin = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);
  const { id } = req.params;
  if (!ObjectId.isValid(id)) throw new AppError("Invalid review ID.", 400);

  const { reason } = moderateRemoveSchema.parse(req.body);

  const reviewsCol = getCollection(COLLECTIONS.REVIEWS);
  const existing = await reviewsCol.findOne({ _id: new ObjectId(id) });
  if (!existing) throw new AppError("Review not found.", 404);

  const updated = await reviewsCol.findOneAndUpdate(
    { _id: new ObjectId(id) },
    {
      $set: {
        isRemoved: true,
        moderationReason: reason,
        removedBy: req.user.id,
        removedAt: new Date(),
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );

  await recalculateProductRating(String(existing.productId));

  return sendSuccess(res, {
    message: "Review removed with moderation reason recorded.",
    data: updated,
  });
});
