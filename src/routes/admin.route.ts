import { Router } from "express";
import {
  getAdminOverview,
  listAdminOrders,
  listAdminPayments,
  listAdminUsers,
  updateUserRole,
  updateUserStatus,
} from "../controllers/admin.controller.js";
import { verifyAdmin, verifyToken } from "../middlewares/auth.js";

const adminRouter = Router();

// Every route under /api/admin requires verified Admin role
adminRouter.use(verifyToken, verifyAdmin);

adminRouter.get("/overview", getAdminOverview);
adminRouter.get("/users", listAdminUsers);
adminRouter.patch("/users/:id/role", updateUserRole);
adminRouter.patch("/users/:id/status", updateUserStatus);
adminRouter.get("/orders", listAdminOrders);
adminRouter.get("/payments", listAdminPayments);

export default adminRouter;
