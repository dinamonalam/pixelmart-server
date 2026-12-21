import { Router } from "express";
import {
  createReview,
  deleteOwnReview,
  getAdminReviews,
  getMyReviews,
  getSellerReviews,
  removeReviewByAdmin,
  updateOwnReview,
} from "../controllers/review.controller.js";
import {
  verifyAdmin,
  verifyBuyer,
  verifySeller,
  verifyToken,
} from "../middlewares/auth.js";

const reviewRouter = Router();

reviewRouter.get("/mine", verifyToken, verifyBuyer, getMyReviews);
reviewRouter.get("/seller", verifyToken, verifySeller, getSellerReviews);
reviewRouter.get("/admin", verifyToken, verifyAdmin, getAdminReviews);

reviewRouter.post("/", verifyToken, verifyBuyer, createReview);
reviewRouter.patch("/:id/remove", verifyToken, verifyAdmin, removeReviewByAdmin);
reviewRouter.patch("/:id", verifyToken, verifyBuyer, updateOwnReview);
reviewRouter.delete("/:id", verifyToken, verifyBuyer, deleteOwnReview);

export default reviewRouter;
