import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { COLLECTIONS, getCollection } from "../config/db.js";
import { AppError } from "../middlewares/errorHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { slugify } from "../utils/slug.js";

const categorySchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(240).optional().default(""),
  icon: z.string().trim().max(40).optional().default("LayoutGrid"),
  order: z.coerce.number().int().min(0).max(999).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const getCategories = asyncHandler(async (req: Request, res: Response) => {
  const showAll = req.query.all === "true" && req.user?.role === "admin";
  const categories = getCollection(COLLECTIONS.CATEGORIES);
  const filter = showAll ? {} : { isActive: true };

  const data = await categories
    .find(filter)
    .sort({ order: 1, name: 1 })
    .toArray();

  return sendSuccess(res, {
    message: "Categories fetched successfully",
    data,
  });
});

export const createCategory = asyncHandler(async (req: Request, res: Response) => {
  const parsed = categorySchema.parse(req.body);
  const slug = slugify(parsed.name);

  if (!slug) {
    throw new AppError("Category name must produce a valid slug.", 400);
  }

  const categories = getCollection(COLLECTIONS.CATEGORIES);
  const existing = await categories.findOne({ slug });
  if (existing) {
    throw new AppError("A category with this name already exists.", 409);
  }

  const now = new Date();
  const doc = {
    name: parsed.name,
    slug,
    description: parsed.description,
    icon: parsed.icon,
    order: parsed.order,
    isActive: parsed.isActive,
    createdAt: now,
    updatedAt: now,
  };

  const result = await categories.insertOne(doc);

  return sendSuccess(res, {
    statusCode: 201,
    message: "Category created successfully",
    data: { _id: result.insertedId, ...doc },
  });
});

export const updateCategory = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) {
    throw new AppError("Invalid category ID.", 400);
  }

  const parsed = categorySchema.partial().parse(req.body);
  const update: Record<string, unknown> = { updatedAt: new Date() };

  if (parsed.name !== undefined) {
    update.name = parsed.name;
    update.slug = slugify(parsed.name);
  }
  if (parsed.description !== undefined) update.description = parsed.description;
  if (parsed.icon !== undefined) update.icon = parsed.icon;
  if (parsed.order !== undefined) update.order = parsed.order;
  if (parsed.isActive !== undefined) update.isActive = parsed.isActive;

  const categories = getCollection(COLLECTIONS.CATEGORIES);
  const updated = await categories.findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: update },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new AppError("Category not found.", 404);
  }

  return sendSuccess(res, {
    message: "Category updated successfully",
    data: updated,
  });
});

export const deleteCategory = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) {
    throw new AppError("Invalid category ID.", 400);
  }

  const categories = getCollection(COLLECTIONS.CATEGORIES);
  const deleted = await categories.findOneAndDelete({ _id: new ObjectId(id) });

  if (!deleted) {
    throw new AppError("Category not found.", 404);
  }

  return sendSuccess(res, {
    message: "Category deleted successfully",
    data: deleted,
  });
});
