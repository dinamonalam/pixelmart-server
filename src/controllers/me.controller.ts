import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { COLLECTIONS, getCollection } from "../config/db.js";
import { AppError } from "../middlewares/errorHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

// Strict allowlist: role, status, email, and isVerifiedSeller are NEVER editable here
const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(80).optional(),
    image: z
      .string()
      .trim()
      .url("Profile photo must be a valid URL")
      .or(z.literal(""))
      .nullable()
      .optional(),
    phone: z.string().trim().max(30).optional(),
    bio: z.string().trim().max(500).optional(),
  })
  .strict();

function buildUserFilter(userId: string) {
  const orConditions: Record<string, unknown>[] = [{ id: userId }];
  if (ObjectId.isValid(userId)) {
    orConditions.push({ _id: new ObjectId(userId) });
  }
  orConditions.push({ _id: userId });
  return { $or: orConditions };
}

export const getMe = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError("Authentication required.", 401);
  }

  return sendSuccess(res, {
    message: "Authenticated user profile retrieved",
    data: req.user,
  });
});

export const updateMe = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError("Authentication required.", 401);
  }

  // Block any attempt to inject protected fields even before Zod strict check
  const forbidden = ["role", "status", "isVerifiedSeller", "email", "_id", "id"];
  for (const field of forbidden) {
    if (field in (req.body ?? {})) {
      throw new AppError(`Field "${field}" cannot be modified by the user.`, 403);
    }
  }

  const parsed = updateProfileSchema.parse(req.body);
  const updateFields: Record<string, unknown> = {
    updatedAt: new Date(),
  };

  if (parsed.name !== undefined) updateFields.name = parsed.name;
  if (parsed.image !== undefined) updateFields.image = parsed.image || null;
  if (parsed.phone !== undefined) updateFields.phone = parsed.phone;
  if (parsed.bio !== undefined) updateFields.bio = parsed.bio;

  const users = getCollection(COLLECTIONS.USERS);
  await users.updateOne(buildUserFilter(req.user.id), { $set: updateFields });

  const updated = await users.findOne(buildUserFilter(req.user.id), {
    projection: {
      password: 0,
    },
  });

  return sendSuccess(res, {
    message: "Profile updated successfully",
    data: {
      id: updated?.id ?? String(updated?._id),
      name: updated?.name ?? req.user.name,
      email: updated?.email ?? req.user.email,
      image: updated?.image ?? null,
      role: req.user.role,
      status: req.user.status,
      phone: updated?.phone ?? "",
      bio: updated?.bio ?? "",
      isVerifiedSeller: Boolean(updated?.isVerifiedSeller),
      wishlist: Array.isArray(updated?.wishlist) ? updated.wishlist : [],
      createdAt: updated?.createdAt,
    },
  });
});
