import { Router } from "express";
import categoryRouter from "./category.route.js";
import healthRouter from "./health.route.js";
import meRouter from "./me.route.js";
import productRouter from "./product.route.js";

const apiRouter = Router();

apiRouter.use("/health", healthRouter);
apiRouter.use("/me", meRouter);
apiRouter.use("/categories", categoryRouter);
apiRouter.use("/products", productRouter);

// Future phase routes will be mounted here:
// Phase 7:  /orders, /payments, /downloads
// Phase 8:  /reviews, /seller-applications
// Phase 9:  /dashboard
// Phase 10: /admin
// Phase 11: /ai

export default apiRouter;
