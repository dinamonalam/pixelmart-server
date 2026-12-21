import { Router } from "express";
import {
  getBuyerDashboardOverview,
  getSellerDashboardOverview,
  getSellerEarnings,
  getSellerSales,
} from "../controllers/dashboard.controller.js";
import { verifyBuyer, verifySeller, verifyToken } from "../middlewares/auth.js";

const dashboardRouter = Router();

// Buyer Dashboard APIs
dashboardRouter.get("/buyer", verifyToken, verifyBuyer, getBuyerDashboardOverview);

// Seller Dashboard APIs
dashboardRouter.get("/seller", verifyToken, verifySeller, getSellerDashboardOverview);
dashboardRouter.get("/seller/sales", verifyToken, verifySeller, getSellerSales);
dashboardRouter.get("/seller/earnings", verifyToken, verifySeller, getSellerEarnings);

export default dashboardRouter;
