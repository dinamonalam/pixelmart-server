import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { COLLECTIONS, getCollection } from "../config/db.js";
import { AppError } from "../middlewares/errorHandler.js";
import {
  deletePrivateAsset,
  formatFileSize,
} from "../services/storage.service.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { escapeRegex, slugify } from "../utils/slug.js";

const createProductSchema = z.object({
  name: z.string().trim().min(3, "Product name must be at least 3 characters").max(120),
  category: z.string().trim().min(1, "Category is required"),
  shortDescription: z.string().trim().min(10, "Short description must be at least 10 characters").max(260),
  description: z.string().trim().min(30, "Full description must be at least 30 characters").max(8000),
  thumbnail: z.string().trim().url("Thumbnail must be a valid image URL"),
  previewImages: z.array(z.string().trim().url()).max(8).optional().default([]),
  price: z.coerce.number().min(0, "Price must be 0 or greater").max(100000),
  discountPrice: z
    .union([z.coerce.number().min(0).max(100000), z.literal(""), z.null()])
    .optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(15).optional().default([]),
  fileType: z.string().trim().min(1, "File type is required").max(40),
  fileSize: z.string().trim().min(1, "File size is required").max(40),
  storageKey: z.string().trim().min(3, "Private digital asset file is required").max(260),
  originalFileName: z.string().trim().max(260).optional(),
  versionNote: z.string().trim().max(300).optional(),
});

const updateProductSchema = createProductSchema.partial();

const rejectSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, "Please provide a clear rejection reason (at least 5 characters).")
    .max(600),
});

async function generateUniqueSlug(name: string): Promise<string> {
  const base = slugify(name) || `product-${Date.now()}`;
  const products = getCollection(COLLECTIONS.PRODUCTS);
  const exists = await products.findOne({ slug: base });
  if (!exists) return base;
  return `${base}-${Date.now().toString(36)}`;
}

/**
 * POST /api/products/upload-asset (Seller only)
 * Stores uploaded digital product file privately outside public static directories.
 */
export const uploadProductAsset = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) {
    throw new AppError("Please attach a digital product file to upload.", 400);
  }

  return sendSuccess(res, {
    statusCode: 201,
    message: "Digital asset uploaded privately",
    data: {
      storageKey: req.file.filename,
      originalFileName: req.file.originalname,
      mimeType: req.file.mimetype,
      fileSizeBytes: req.file.size,
      fileSize: formatFileSize(req.file.size),
      fileType: req.file.originalname.split(".").pop()?.toUpperCase() || "ZIP",
    },
  });
});

/**
 * POST /api/products (Seller only)
 * Always saves new products with status = "pending" for Admin review.
 */
export const createProduct = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);

  const parsed = createProductSchema.parse(req.body);
  const normalizedDiscount =
    parsed.discountPrice === "" || parsed.discountPrice === undefined
      ? null
      : parsed.discountPrice;

  if (normalizedDiscount !== null && normalizedDiscount >= parsed.price) {
    throw new AppError("Discount price must be lower than regular price.", 400);
  }

  // Verify category exists and is active
  const categories = getCollection(COLLECTIONS.CATEGORIES);
  const categoryDoc = await categories.findOne({
    slug: parsed.category,
    isActive: true,
  });
  if (!categoryDoc) {
    throw new AppError("Selected category is invalid or inactive.", 400);
  }

  const slug = await generateUniqueSlug(parsed.name);
  const now = new Date();

  const productDoc = {
    name: parsed.name,
    slug,
    category: categoryDoc.slug as string,
    categoryName: categoryDoc.name as string,
    shortDescription: parsed.shortDescription,
    description: parsed.description,
    thumbnail: parsed.thumbnail,
    previewImages: parsed.previewImages,
    price: Number(parsed.price),
    discountPrice: normalizedDiscount !== null ? Number(normalizedDiscount) : null,
    tags: Array.from(new Set(parsed.tags.map((t) => t.toLowerCase()))),
    fileType: parsed.fileType.toUpperCase(),
    fileSize: parsed.fileSize,
    storageKey: parsed.storageKey,
    originalFileName: parsed.originalFileName || `${slug}.${parsed.fileType.toLowerCase()}`,
    sellerId: req.user.id,
    sellerName: req.user.name,
    sellerImage: req.user.image ?? null,
    sellerVerified: Boolean(req.user.isVerifiedSeller),
    // Server-enforced initial states (never trust client)
    status: "pending",
    rejectionReason: "",
    rating: 0,
    reviewCount: 0,
    totalSales: 0,
    updates: parsed.versionNote
      ? [{ version: "1.0", note: parsed.versionNote, date: now }]
      : [],
    createdAt: now,
    updatedAt: now,
  };

  const products = getCollection(COLLECTIONS.PRODUCTS);
  const result = await products.insertOne(productDoc);

  return sendSuccess(res, {
    statusCode: 201,
    message: "Product submitted for Admin approval.",
    data: { _id: result.insertedId, ...productDoc },
  });
});

/**
 * GET /api/products/mine (Seller only)
 * Returns only products owned by the logged-in Seller.
 */
export const getMyProducts = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
  const status = typeof req.query.status === "string" ? req.query.status : "";
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";

  const filter: Record<string, unknown> = { sellerId: req.user.id };
  if (["pending", "approved", "rejected", "archived"].includes(status)) {
    filter.status = status;
  }
  if (search) {
    filter.name = { $regex: escapeRegex(search), $options: "i" };
  }

  const products = getCollection(COLLECTIONS.PRODUCTS);
  const [data, total] = await Promise.all([
    products
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    products.countDocuments(filter),
  ]);

  return sendSuccess(res, {
    message: "Seller products fetched successfully",
    data,
    meta: {
      total,
      page,
      pageSize: limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

/**
 * PATCH /api/products/:id (Seller only — owner check)
 * Updating key fields automatically returns product to "pending" for re-approval.
 */
export const updateSellerProduct = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);
  const { id } = req.params;
  if (!ObjectId.isValid(id)) {
    throw new AppError("Invalid product ID.", 400);
  }

  const products = getCollection(COLLECTIONS.PRODUCTS);
  const existing = await products.findOne({ _id: new ObjectId(id) });
  if (!existing) {
    throw new AppError("Product not found.", 404);
  }

  if (existing.sellerId !== req.user.id) {
    throw new AppError("You can only modify your own products.", 403);
  }

  const parsed = updateProductSchema.parse(req.body);
  const effectivePrice = parsed.price ?? existing.price;
  const normalizedDiscount =
    parsed.discountPrice === undefined
      ? existing.discountPrice
      : parsed.discountPrice === "" || parsed.discountPrice === null
      ? null
      : Number(parsed.discountPrice);

  if (normalizedDiscount !== null && normalizedDiscount >= Number(effectivePrice)) {
    throw new AppError("Discount price must be lower than regular price.", 400);
  }

  const updateSet: Record<string, unknown> = {
    updatedAt: new Date(),
  };

  if (parsed.name !== undefined) updateSet.name = parsed.name;
  if (parsed.shortDescription !== undefined) updateSet.shortDescription = parsed.shortDescription;
  if (parsed.description !== undefined) updateSet.description = parsed.description;
  if (parsed.thumbnail !== undefined) updateSet.thumbnail = parsed.thumbnail;
  if (parsed.previewImages !== undefined) updateSet.previewImages = parsed.previewImages;
  if (parsed.price !== undefined) updateSet.price = Number(parsed.price);
  if (parsed.discountPrice !== undefined) updateSet.discountPrice = normalizedDiscount;
  if (parsed.tags !== undefined) {
    updateSet.tags = Array.from(new Set(parsed.tags.map((t) => t.toLowerCase())));
  }
  if (parsed.fileType !== undefined) updateSet.fileType = parsed.fileType.toUpperCase();
  if (parsed.fileSize !== undefined) updateSet.fileSize = parsed.fileSize;
  if (parsed.storageKey !== undefined) updateSet.storageKey = parsed.storageKey;
  if (parsed.originalFileName !== undefined) updateSet.originalFileName = parsed.originalFileName;

  if (parsed.category !== undefined) {
    const categories = getCollection(COLLECTIONS.CATEGORIES);
    const catDoc = await categories.findOne({ slug: parsed.category, isActive: true });
    if (!catDoc) {
      throw new AppError("Selected category is invalid or inactive.", 400);
    }
    updateSet.category = catDoc.slug;
    updateSet.categoryName = catDoc.name;
  }

  // Significant changes require re-approval by Admin
  const majorFieldsChanged = [
    "name",
    "category",
    "description",
    "price",
    "storageKey",
    "fileType",
  ].some((field) => field in parsed);

  if (majorFieldsChanged && existing.status !== "archived") {
    updateSet.status = "pending";
    updateSet.rejectionReason = "";
  }

  const ops: Record<string, unknown> = { $set: updateSet };
  if (parsed.versionNote) {
    const nextVersion = `${Array.isArray(existing.updates) ? existing.updates.length + 1 : 1}.0`;
    ops.$push = {
      updates: { version: nextVersion, note: parsed.versionNote, date: new Date() },
    };
  }

  const updated = await products.findOneAndUpdate(
    { _id: new ObjectId(id) },
    ops,
    { returnDocument: "after" }
  );

  return sendSuccess(res, {
    message: majorFieldsChanged
      ? "Product updated and resubmitted for Admin approval."
      : "Product updated successfully.",
    data: updated,
  });
});

/**
 * PATCH /api/products/:id/archive (Seller owner or Admin)
 */
export const archiveProduct = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);
  const { id } = req.params;
  if (!ObjectId.isValid(id)) {
    throw new AppError("Invalid product ID.", 400);
  }

  const products = getCollection(COLLECTIONS.PRODUCTS);
  const existing = await products.findOne({ _id: new ObjectId(id) });
  if (!existing) throw new AppError("Product not found.", 404);

  if (req.user.role !== "admin" && existing.sellerId !== req.user.id) {
    throw new AppError("You are not authorized to archive this product.", 403);
  }

  const updated = await products.findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: { status: "archived", updatedAt: new Date() } },
    { returnDocument: "after" }
  );

  return sendSuccess(res, {
    message: "Product archived successfully.",
    data: updated,
  });
});

/**
 * DELETE /api/products/:id (Seller owner or Admin)
 * Archives instead of hard-deleting if orders reference the product.
 */
export const deleteProduct = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);
  const { id } = req.params;
  if (!ObjectId.isValid(id)) {
    throw new AppError("Invalid product ID.", 400);
  }

  const products = getCollection(COLLECTIONS.PRODUCTS);
  const existing = await products.findOne({ _id: new ObjectId(id) });
  if (!existing) throw new AppError("Product not found.", 404);

  if (req.user.role !== "admin" && existing.sellerId !== req.user.id) {
    throw new AppError("You are not authorized to delete this product.", 403);
  }

  const orders = getCollection(COLLECTIONS.ORDERS);
  const hasOrder = await orders.findOne({ "items.productId": id });

  if (hasOrder) {
    await products.updateOne(
      { _id: new ObjectId(id) },
      { $set: { status: "archived", updatedAt: new Date() } }
    );
    return sendSuccess(res, {
      message:
        "This product has existing purchases, so it was archived instead of permanently deleted.",
      data: { archived: true, _id: id },
    });
  }

  await products.deleteOne({ _id: new ObjectId(id) });
  deletePrivateAsset(existing.storageKey as string | undefined);

  return sendSuccess(res, {
    message: "Product deleted successfully.",
    data: { deleted: true, _id: id },
  });
});

/**
 * GET /api/products/admin (Admin only)
 * Lists ALL products regardless of status with search, status filter, pagination.
 */
export const getAdminProducts = asyncHandler(async (req: Request, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 15));
  const status = typeof req.query.status === "string" ? req.query.status : "";
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";

  const filter: Record<string, unknown> = {};
  if (["pending", "approved", "rejected", "archived"].includes(status)) {
    filter.status = status;
  }
  if (search) {
    const regex = { $regex: escapeRegex(search), $options: "i" };
    filter.$or = [{ name: regex }, { sellerName: regex }, { categoryName: regex }];
  }

  const products = getCollection(COLLECTIONS.PRODUCTS);
  const [data, total] = await Promise.all([
    products
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    products.countDocuments(filter),
  ]);

  return sendSuccess(res, {
    message: "Admin product catalog retrieved",
    data,
    meta: {
      total,
      page,
      pageSize: limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

/**
 * PATCH /api/products/:id/approve (Admin only)
 */
export const approveProduct = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) throw new AppError("Invalid product ID.", 400);

  const products = getCollection(COLLECTIONS.PRODUCTS);
  const updated = await products.findOneAndUpdate(
    { _id: new ObjectId(id) },
    {
      $set: {
        status: "approved",
        rejectionReason: "",
        approvedAt: new Date(),
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );

  if (!updated) throw new AppError("Product not found.", 404);

  return sendSuccess(res, {
    message: "Product approved and published to the marketplace.",
    data: updated,
  });
});

/**
 * PATCH /api/products/:id/reject (Admin only — requires reason)
 */
export const rejectProduct = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) throw new AppError("Invalid product ID.", 400);

  const { reason } = rejectSchema.parse(req.body);

  const products = getCollection(COLLECTIONS.PRODUCTS);
  const updated = await products.findOneAndUpdate(
    { _id: new ObjectId(id) },
    {
      $set: {
        status: "rejected",
        rejectionReason: reason,
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );

  if (!updated) throw new AppError("Product not found.", 404);

  return sendSuccess(res, {
    message: "Product rejected with feedback sent to the Seller.",
    data: updated,
  });
});

/**
 * GET /api/products (Public — approved products only)
 * Full server-side search, filtering, sorting, and pagination working together via URL query params.
 * Query params: search, category, minPrice, maxPrice, rating, fileType, sort, page, limit
 */
export const getPublicProducts = asyncHandler(async (req: Request, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(48, Math.max(1, Number(req.query.limit) || 12));

  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
  const fileType = typeof req.query.fileType === "string" ? req.query.fileType.trim() : "";
  const sortKey = typeof req.query.sort === "string" ? req.query.sort.trim() : "newest";

  const minPrice =
    req.query.minPrice !== undefined && req.query.minPrice !== ""
      ? Number(req.query.minPrice)
      : null;
  const maxPrice =
    req.query.maxPrice !== undefined && req.query.maxPrice !== ""
      ? Number(req.query.maxPrice)
      : null;
  const minRating =
    req.query.rating !== undefined && req.query.rating !== ""
      ? Number(req.query.rating)
      : null;

  // Base match: strictly approved products for public users
  const matchStage: Record<string, unknown> = { status: "approved" };

  if (category) {
    matchStage.category = category;
  }

  if (fileType) {
    matchStage.fileType = { $regex: `^${escapeRegex(fileType)}$`, $options: "i" };
  }

  if (minRating !== null && !Number.isNaN(minRating) && minRating > 0) {
    matchStage.rating = { $gte: minRating };
  }

  if (search) {
    const safeRegex = { $regex: escapeRegex(search), $options: "i" };
    matchStage.$or = [
      { name: safeRegex },
      { shortDescription: safeRegex },
      { description: safeRegex },
      { tags: safeRegex },
      { sellerName: safeRegex },
      { categoryName: safeRegex },
      { fileType: safeRegex },
    ];
  }

  // Compute effective selling price (uses discountPrice when valid & lower than price)
  const addEffectivePriceStage = {
    $addFields: {
      effectivePrice: {
        $cond: [
          {
            $and: [
              { $ne: ["$discountPrice", null] },
              { $gt: ["$discountPrice", 0] },
              { $lt: ["$discountPrice", "$price"] },
            ],
          },
          "$discountPrice",
          "$price",
        ],
      },
    },
  };

  const priceFilter: Record<string, number> = {};
  if (minPrice !== null && !Number.isNaN(minPrice) && minPrice >= 0) {
    priceFilter.$gte = minPrice;
  }
  if (maxPrice !== null && !Number.isNaN(maxPrice) && maxPrice >= 0) {
    priceFilter.$lte = maxPrice;
  }

  let sortStage: Record<string, 1 | -1>;
  switch (sortKey) {
    case "price_asc":
      sortStage = { effectivePrice: 1, createdAt: -1 };
      break;
    case "price_desc":
      sortStage = { effectivePrice: -1, createdAt: -1 };
      break;
    case "best_selling":
      sortStage = { totalSales: -1, rating: -1, createdAt: -1 };
      break;
    case "newest":
    default:
      sortStage = { createdAt: -1 };
      break;
  }

  const pipeline: Record<string, unknown>[] = [
    { $match: matchStage },
    addEffectivePriceStage,
  ];

  if (Object.keys(priceFilter).length > 0) {
    pipeline.push({ $match: { effectivePrice: priceFilter } });
  }

  pipeline.push(
    { $sort: sortStage },
    {
      $facet: {
        items: [
          { $skip: (page - 1) * limit },
          { $limit: limit },
          { $project: { storageKey: 0, effectivePrice: 0 } },
        ],
        totalCount: [{ $count: "count" }],
      },
    }
  );

  const products = getCollection(COLLECTIONS.PRODUCTS);
  const [facetResult] = await products.aggregate(pipeline).toArray();

  const data = (facetResult?.items as Record<string, unknown>[]) ?? [];
  const total = Number(facetResult?.totalCount?.[0]?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return sendSuccess(res, {
    message: "Approved products retrieved",
    data,
    meta: {
      total,
      page,
      totalPages,
      pageSize: limit,
    },
  });
});

/**
 * GET /api/products/highlights (Public)
 * Powers all dynamic Home Page sections in one optimized backend request:
 * featured (limit 6), trending (by totalSales), recentlyAdded, featuredCreators, customerReviews (4+).
 */
export const getHomeHighlights = asyncHandler(async (_req: Request, res: Response) => {
  const products = getCollection(COLLECTIONS.PRODUCTS);
  const reviewsCol = getCollection(COLLECTIONS.REVIEWS);
  const usersCol = getCollection(COLLECTIONS.USERS);

  const [featured, trending, recentlyAdded, rawCreators, rawReviews] =
    await Promise.all([
      products
        .find({ status: "approved" }, { projection: { storageKey: 0 } })
        .sort({ rating: -1, totalSales: -1, createdAt: -1 })
        .limit(6)
        .toArray(),
      products
        .find({ status: "approved" }, { projection: { storageKey: 0 } })
        .sort({ totalSales: -1, rating: -1 })
        .limit(4)
        .toArray(),
      products
        .find({ status: "approved" }, { projection: { storageKey: 0 } })
        .sort({ createdAt: -1 })
        .limit(4)
        .toArray(),
      products
        .aggregate([
          { $match: { status: "approved" } },
          {
            $group: {
              _id: "$sellerId",
              sellerName: { $first: "$sellerName" },
              sellerImage: { $first: "$sellerImage" },
              sellerVerified: { $first: "$sellerVerified" },
              productCount: { $sum: 1 },
              totalSales: { $sum: "$totalSales" },
              avgRating: { $avg: "$rating" },
            },
          },
          { $sort: { productCount: -1, totalSales: -1 } },
          { $limit: 4 },
        ])
        .toArray(),
      reviewsCol
        .find({ isRemoved: { $ne: true } })
        .sort({ createdAt: -1 })
        .limit(6)
        .toArray(),
    ]);

  // Enrich featured creators with fresh user avatar / verification badge when available
  const creatorIds = rawCreators.map((c) => String(c._id));
  const creatorDocs = creatorIds.length
    ? await usersCol
        .find({
          $or: [
            { id: { $in: creatorIds } },
            {
              _id: {
                $in: creatorIds
                  .filter((id) => ObjectId.isValid(id))
                  .map((id) => new ObjectId(id)),
              },
            },
          ],
        })
        .project({ name: 1, image: 1, isVerifiedSeller: 1, id: 1, bio: 1 })
        .toArray()
    : [];

  const creatorMap = new Map<string, Record<string, unknown>>();
  for (const doc of creatorDocs) {
    creatorMap.set(String(doc.id ?? doc._id), doc);
  }

  const featuredCreators = rawCreators.map((creator) => {
    const id = String(creator._id);
    const live = creatorMap.get(id);
    return {
      sellerId: id,
      name: (live?.name as string) || (creator.sellerName as string) || "Creator",
      image: (live?.image as string) || (creator.sellerImage as string) || null,
      isVerifiedSeller: Boolean(live?.isVerifiedSeller ?? creator.sellerVerified),
      bio: (live?.bio as string) || "",
      productCount: Number(creator.productCount ?? 0),
      totalSales: Number(creator.totalSales ?? 0),
      avgRating: Number(creator.avgRating ?? 0),
    };
  });

  // Enrich customer reviews with associated product info
  const productIds = rawReviews
    .map((r) => String(r.productId))
    .filter((id) => ObjectId.isValid(id))
    .map((id) => new ObjectId(id));

  const reviewedProducts = productIds.length
    ? await products
        .find({ _id: { $in: productIds } })
        .project({ name: 1, slug: 1, thumbnail: 1, categoryName: 1 })
        .toArray()
    : [];

  const productMap = new Map<string, Record<string, unknown>>();
  for (const p of reviewedProducts) {
    productMap.set(String(p._id), p);
  }

  const customerReviews = rawReviews.map((review) => {
    const p = productMap.get(String(review.productId));
    return {
      _id: review._id,
      productId: review.productId,
      productName: (p?.name as string) || (review.productName as string) || "Digital Product",
      productSlug: (p?.slug as string) || String(review.productId),
      productThumbnail: (p?.thumbnail as string) || null,
      buyerName: review.buyerName,
      buyerImage: review.buyerImage || null,
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt,
    };
  });

  return sendSuccess(res, {
    message: "Home highlights retrieved",
    data: {
      featured,
      trending,
      recentlyAdded,
      featuredCreators,
      customerReviews,
    },
  });
});

/**
 * GET /api/products/sellers/:sellerId (Public)
 * Public Seller profile & approved product listings.
 */
export const getPublicSellerProfile = asyncHandler(async (req: Request, res: Response) => {
  const { sellerId } = req.params;
  const usersCol = getCollection(COLLECTIONS.USERS);
  const productsCol = getCollection(COLLECTIONS.PRODUCTS);

  const orConditions: Record<string, unknown>[] = [{ id: sellerId }];
  if (ObjectId.isValid(sellerId)) {
    orConditions.push({ _id: new ObjectId(sellerId) });
  }

  const sellerDoc = await usersCol.findOne(
    { $or: orConditions },
    {
      projection: {
        name: 1,
        image: 1,
        bio: 1,
        isVerifiedSeller: 1,
        role: 1,
        createdAt: 1,
        id: 1,
      },
    }
  );

  if (!sellerDoc) {
    throw new AppError("Creator profile not found.", 404);
  }

  const resolvedId = String(sellerDoc.id ?? sellerDoc._id);
  const products = await productsCol
    .find({ sellerId: resolvedId, status: "approved" }, { projection: { storageKey: 0 } })
    .sort({ totalSales: -1, createdAt: -1 })
    .toArray();

  return sendSuccess(res, {
    message: "Seller public profile retrieved",
    data: {
      seller: {
        id: resolvedId,
        name: sellerDoc.name,
        image: sellerDoc.image ?? null,
        bio: sellerDoc.bio ?? "",
        isVerifiedSeller: Boolean(sellerDoc.isVerifiedSeller),
        joinedAt: sellerDoc.createdAt,
        productCount: products.length,
        totalSales: products.reduce((sum, p) => sum + Number(p.totalSales || 0), 0),
      },
      products,
    },
  });
});

/**
 * GET /api/products/:idOrSlug (Public for approved; owner/admin can preview non-approved)
 */
export const getProductByIdOrSlug = asyncHandler(async (req: Request, res: Response) => {
  const { idOrSlug } = req.params;
  const products = getCollection(COLLECTIONS.PRODUCTS);

  const query = ObjectId.isValid(idOrSlug)
    ? { $or: [{ _id: new ObjectId(idOrSlug) }, { slug: idOrSlug }] }
    : { slug: idOrSlug };

  const product = await products.findOne(query, {
    projection: { storageKey: 0 },
  });

  if (!product) {
    throw new AppError("Product not found.", 404);
  }

  const isOwner = req.user && product.sellerId === req.user.id;
  const isAdmin = req.user?.role === "admin";

  if (product.status !== "approved" && !isOwner && !isAdmin) {
    throw new AppError("Product not found.", 404);
  }

  // Include visible customer reviews & seller product count for rich Product Details UI
  const reviewsCol = getCollection(COLLECTIONS.REVIEWS);
  const [reviews, sellerProductCount] = await Promise.all([
    reviewsCol
      .find({ productId: String(product._id), isRemoved: { $ne: true } })
      .sort({ createdAt: -1 })
      .toArray(),
    products.countDocuments({ sellerId: product.sellerId, status: "approved" }),
  ]);

  return sendSuccess(res, {
    message: "Product details retrieved",
    data: {
      ...product,
      sellerProductCount,
      reviews,
    },
  });
});
