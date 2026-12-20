import { Router } from "express";
import {
  createCategory,
  deleteCategory,
  getCategories,
  updateCategory,
} from "../controllers/category.controller.js";
import { optionalAuth, verifyAdmin, verifyToken } from "../middlewares/auth.js";

const categoryRouter = Router();

categoryRouter.get("/", optionalAuth, getCategories);
categoryRouter.post("/", verifyToken, verifyAdmin, createCategory);
categoryRouter.patch("/:id", verifyToken, verifyAdmin, updateCategory);
categoryRouter.delete("/:id", verifyToken, verifyAdmin, deleteCategory);

export default categoryRouter;
