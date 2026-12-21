import { Router } from "express";
import {
  approveSellerApplication,
  getAllSellerApplications,
  getMySellerApplication,
  rejectSellerApplication,
  submitSellerApplication,
} from "../controllers/sellerApplication.controller.js";
import { verifyAdmin, verifyBuyer, verifyToken } from "../middlewares/auth.js";

const sellerApplicationRouter = Router();

sellerApplicationRouter.get("/mine", verifyToken, getMySellerApplication);
sellerApplicationRouter.post("/", verifyToken, verifyBuyer, submitSellerApplication);
sellerApplicationRouter.get("/", verifyToken, verifyAdmin, getAllSellerApplications);
sellerApplicationRouter.patch("/:id/approve", verifyToken, verifyAdmin, approveSellerApplication);
sellerApplicationRouter.patch("/:id/reject", verifyToken, verifyAdmin, rejectSellerApplication);

export default sellerApplicationRouter;
