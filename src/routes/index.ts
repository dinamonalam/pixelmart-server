import { Router } from "express";
import categoryRouter from "./category.route.js";
import downloadRouter from "./download.route.js";
import healthRouter from "./health.route.js";
import meRouter from "./me.route.js";
import orderRouter from "./order.route.js";
import paymentRouter from "./payment.route.js";
import productRouter from "./product.route.js";

const apiRouter = Router();

apiRouter.use("/health", healthRouter);
apiRouter.use("/me", meRouter);
apiRouter.use("/categories", categoryRouter);
apiRouter.use("/products", productRouter);
apiRouter.use("/orders", orderRouter);
apiRouter.use("/payments", paymentRouter);
apiRouter.use("/downloads", downloadRouter);

// Future phase routes will be mounted here:
// Phase 8:  /reviews, /seller-applications
// Phase 9:  /dashboard
// Phase 10: /admin
// Phase 11: /ai

export default apiRouter;
