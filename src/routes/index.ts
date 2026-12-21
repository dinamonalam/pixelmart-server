import { Router } from "express";
import adminRouter from "./admin.route.js";
import aiRouter from "./ai.route.js";
import categoryRouter from "./category.route.js";
import dashboardRouter from "./dashboard.route.js";
import downloadRouter from "./download.route.js";
import healthRouter from "./health.route.js";
import meRouter from "./me.route.js";
import orderRouter from "./order.route.js";
import paymentRouter from "./payment.route.js";
import productRouter from "./product.route.js";
import reviewRouter from "./review.route.js";
import sellerApplicationRouter from "./sellerApplication.route.js";

const apiRouter = Router();

apiRouter.use("/health", healthRouter);
apiRouter.use("/me", meRouter);
apiRouter.use("/categories", categoryRouter);
apiRouter.use("/products", productRouter);
apiRouter.use("/orders", orderRouter);
apiRouter.use("/payments", paymentRouter);
apiRouter.use("/downloads", downloadRouter);
apiRouter.use("/reviews", reviewRouter);
apiRouter.use("/seller-applications", sellerApplicationRouter);
apiRouter.use("/dashboard", dashboardRouter);
apiRouter.use("/admin", adminRouter);
apiRouter.use("/ai", aiRouter);

export default apiRouter;
