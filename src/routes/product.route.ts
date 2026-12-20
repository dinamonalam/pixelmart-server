import { Router } from "express";
import {
  approveProduct,
  archiveProduct,
  createProduct,
  deleteProduct,
  getAdminProducts,
  getHomeHighlights,
  getMyProducts,
  getProductByIdOrSlug,
  getPublicProducts,
  getPublicSellerProfile,
  rejectProduct,
  updateSellerProduct,
  uploadProductAsset,
} from "../controllers/product.controller.js";
import {
  optionalAuth,
  verifyAdmin,
  verifySeller,
  verifySellerOrAdmin,
  verifyToken,
} from "../middlewares/auth.js";
import { uploadDigitalAsset } from "../services/storage.service.js";

const productRouter = Router();

// Static & role-specific routes MUST come before /:idOrSlug
productRouter.get("/highlights", getHomeHighlights);
productRouter.get("/sellers/:sellerId", getPublicSellerProfile);
productRouter.post(
  "/upload-asset",
  verifyToken,
  verifySeller,
  uploadDigitalAsset.single("file"),
  uploadProductAsset
);
productRouter.get("/mine", verifyToken, verifySeller, getMyProducts);
productRouter.get("/admin", verifyToken, verifyAdmin, getAdminProducts);

// Public catalog
productRouter.get("/", getPublicProducts);
productRouter.post("/", verifyToken, verifySeller, createProduct);

// Admin moderation actions
productRouter.patch("/:id/approve", verifyToken, verifyAdmin, approveProduct);
productRouter.patch("/:id/reject", verifyToken, verifyAdmin, rejectProduct);

// Shared archive/delete (ownership checked inside controller)
productRouter.patch("/:id/archive", verifyToken, verifySellerOrAdmin, archiveProduct);
productRouter.patch("/:id", verifyToken, verifySeller, updateSellerProduct);
productRouter.delete("/:id", verifyToken, verifySellerOrAdmin, deleteProduct);

// Public product details (supports ID or slug)
productRouter.get("/:idOrSlug", optionalAuth, getProductByIdOrSlug);

export default productRouter;
