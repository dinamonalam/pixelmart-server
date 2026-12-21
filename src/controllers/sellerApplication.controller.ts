import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { COLLECTIONS, getCollection } from "../config/db.js";
import { AppError } from "../middlewares/errorHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const applicationSchema = z.object({
  storeName: z.string().trim().min(3, "Store name must be at least 3 characters.").max(80),
  storeDescription: z
    .string()
    .trim()
    .min(20, "Store description must be at least 20 characters.")
    .max(1000),
  specialty: z.string().trim().min(2, "Primary specialty is required.").max(80),
  portfolioUrl: z
    .string()
    .trim()
    .url("Portfolio URL must be a valid URL.")
    .or(z.literal(""))
    .optional(),
  phone: z.string().trim().max(30).optional().default(""),
});

const rejectAppSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, "Please provide a clear rejection reason (at least 5 characters).")
    .max(500),
});

function buildUserFilter(userId: string) {
  const orConditions: Record<string, unknown>[] = [{ id: userId }];
  if (ObjectId.isValid(userId)) {
    orConditions.push({ _id: new ObjectId(userId) });
  }
  orConditions.push({ _id: userId });
  return { $or: orConditions };
}

/**
 * POST /api/seller-applications (Buyer only)
 * Creates a new application or re-submits a rejected application back to "pending".
 */
export const submitSellerApplication = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);

  if (req.user.role === "seller") {
    throw new AppError("You are already an approved Seller.", 400);
  }
  if (req.user.role === "admin") {
    throw new AppError("Admin accounts do not need a seller application.", 400);
  }

  const parsed = applicationSchema.parse(req.body);
  const appsCol = getCollection(COLLECTIONS.SELLER_APPLICATIONS);
  const existing = await appsCol.findOne({ userId: req.user.id });

  if (existing && existing.status === "pending") {
    throw new AppError(
      "You already have a pending seller application under review.",
      409
    );
  }

  const now = new Date();
  const payload = {
    userId: req.user.id,
    applicantName: req.user.name,
    applicantEmail: req.user.email,
    applicantImage: req.user.image ?? null,
    storeName: parsed.storeName,
    storeDescription: parsed.storeDescription,
    specialty: parsed.specialty,
    portfolioUrl: parsed.portfolioUrl || "",
    phone: parsed.phone,
    status: "pending",
    adminNote: "",
    reviewedAt: null,
    reviewedBy: null,
    updatedAt: now,
  };

  if (existing) {
    const updated = await appsCol.findOneAndUpdate(
      { _id: existing._id },
      { $set: payload },
      { returnDocument: "after" }
    );
    return sendSuccess(res, {
      message: "Seller application resubmitted for Admin review.",
      data: updated,
    });
  }

  const doc = { ...payload, createdAt: now };
  const result = await appsCol.insertOne(doc);

  return sendSuccess(res, {
    statusCode: 201,
    message: "Seller application submitted! We will review it shortly.",
    data: { _id: result.insertedId, ...doc },
  });
});

/**
 * GET /api/seller-applications/mine (Authenticated user)
 */
export const getMySellerApplication = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);

  const appsCol = getCollection(COLLECTIONS.SELLER_APPLICATIONS);
  const application = await appsCol.findOne({ userId: req.user.id });

  return sendSuccess(res, {
    message: "Seller application status retrieved",
    data: application ?? null,
  });
});

/**
 * GET /api/seller-applications (Admin only)
 */
export const getAllSellerApplications = asyncHandler(async (req: Request, res: Response) => {
  const status = typeof req.query.status === "string" ? req.query.status : "";
  const filter: Record<string, unknown> = {};
  if (["pending", "approved", "rejected"].includes(status)) {
    filter.status = status;
  }

  const appsCol = getCollection(COLLECTIONS.SELLER_APPLICATIONS);
  const data = await appsCol.find(filter).sort({ createdAt: -1 }).toArray();

  return sendSuccess(res, {
    message: "Seller applications retrieved",
    data,
  });
});

/**
 * PATCH /api/seller-applications/:id/approve (Admin only)
 * Automatically upgrades applicant role from "buyer" to "seller".
 */
export const approveSellerApplication = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);
  const { id } = req.params;
  if (!ObjectId.isValid(id)) throw new AppError("Invalid application ID.", 400);

  const appsCol = getCollection(COLLECTIONS.SELLER_APPLICATIONS);
  const usersCol = getCollection(COLLECTIONS.USERS);

  const existing = await appsCol.findOne({ _id: new ObjectId(id) });
  if (!existing) throw new AppError("Seller application not found.", 404);

  const now = new Date();
  const updatedApp = await appsCol.findOneAndUpdate(
    { _id: new ObjectId(id) },
    {
      $set: {
        status: "approved",
        adminNote: "Approved by PixelMart Admin team.",
        reviewedBy: req.user.id,
        reviewedAt: now,
        updatedAt: now,
      },
    },
    { returnDocument: "after" }
  );

  // Automatically promote buyer to seller (never demote an admin)
  await usersCol.updateOne(
    {
      ...buildUserFilter(String(existing.userId)),
      role: { $ne: "admin" },
    },
    {
      $set: {
        role: "seller",
        updatedAt: now,
      },
    }
  );

  return sendSuccess(res, {
    message: "Seller application approved and user role upgraded to Seller.",
    data: updatedApp,
  });
});

/**
 * PATCH /api/seller-applications/:id/reject (Admin only)
 */
export const rejectSellerApplication = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);
  const { id } = req.params;
  if (!ObjectId.isValid(id)) throw new AppError("Invalid application ID.", 400);

  const { reason } = rejectAppSchema.parse(req.body);
  const appsCol = getCollection(COLLECTIONS.SELLER_APPLICATIONS);

  const updated = await appsCol.findOneAndUpdate(
    { _id: new ObjectId(id) },
    {
      $set: {
        status: "rejected",
        adminNote: reason,
        reviewedBy: req.user.id,
        reviewedAt: new Date(),
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );

  if (!updated) throw new AppError("Seller application not found.", 404);

  return sendSuccess(res, {
    message: "Seller application rejected with feedback.",
    data: updated,
  });
});
