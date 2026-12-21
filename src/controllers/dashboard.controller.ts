import { Request, Response } from "express";
import { COLLECTIONS, getCollection } from "../config/db.js";
import { AppError } from "../middlewares/errorHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

function buildLastSixMonths(): Array<{ key: string; label: string }> {
  const now = new Date();
  const months: Array<{ key: string; label: string }> = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const label = d.toLocaleString("en-US", { month: "short", year: "2-digit" });
    months.push({ key, label });
  }
  return months;
}

/**
 * GET /api/dashboard/buyer (Buyer only)
 * Calculates Buyer overview statistics, recent purchases, and recently accessed downloads
 * using MongoDB Aggregation Pipelines directly on the database.
 */
export const getBuyerDashboardOverview = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) throw new AppError("Authentication required.", 401);
    const buyerId = req.user.id;

    const ordersCol = getCollection(COLLECTIONS.ORDERS);
    const reviewsCol = getCollection(COLLECTIONS.REVIEWS);

    const [orderStatsAgg, totalReviews, recentPurchases, recentDownloads] =
      await Promise.all([
        ordersCol
          .aggregate([
            { $match: { buyerId, paymentStatus: "paid" } },
            {
              $group: {
                _id: null,
                totalPurchases: { $sum: 1 },
                totalSpent: { $sum: "$totalAmount" },
                downloadableProducts: { $sum: { $size: "$items" } },
              },
            },
          ])
          .toArray(),
        reviewsCol.countDocuments({ buyerId, isRemoved: { $ne: true } }),
        ordersCol
          .find({ buyerId })
          .sort({ createdAt: -1 })
          .limit(5)
          .toArray(),
        ordersCol
          .aggregate([
            { $match: { buyerId, paymentStatus: "paid" } },
            { $unwind: "$items" },
            {
              $project: {
                _id: 0,
                orderId: { $toString: "$_id" },
                orderNumber: "$orderNumber",
                purchasedAt: { $ifNull: ["$paidAt", "$createdAt"] },
                productId: "$items.productId",
                productSlug: "$items.productSlug",
                productName: "$items.productName",
                thumbnail: "$items.thumbnail",
                category: "$items.category",
                fileType: "$items.fileType",
                fileSize: "$items.fileSize",
                downloadCount: { $ifNull: ["$items.downloadCount", 0] },
                lastDownloadedAt: "$items.lastDownloadedAt",
              },
            },
            {
              $sort: {
                lastDownloadedAt: -1,
                purchasedAt: -1,
              },
            },
            { $limit: 6 },
          ])
          .toArray(),
      ]);

    const stats = orderStatsAgg[0] || {
      totalPurchases: 0,
      totalSpent: 0,
      downloadableProducts: 0,
    };

    return sendSuccess(res, {
      message: "Buyer dashboard overview retrieved",
      data: {
        stats: {
          totalPurchases: Number(stats.totalPurchases || 0),
          totalSpent: Number(Number(stats.totalSpent || 0).toFixed(2)),
          downloadableProducts: Number(stats.downloadableProducts || 0),
          totalReviews: Number(totalReviews || 0),
        },
        recentPurchases,
        recentDownloads,
      },
    });
  }
);

/**
 * GET /api/dashboard/seller (Seller only)
 * Calculates Seller product counts, sales, net earnings, avg rating, monthly chart series,
 * and best-selling products purely via MongoDB Aggregation Pipelines.
 */
export const getSellerDashboardOverview = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) throw new AppError("Authentication required.", 401);
    const sellerId = req.user.id;

    const productsCol = getCollection(COLLECTIONS.PRODUCTS);
    const ordersCol = getCollection(COLLECTIONS.ORDERS);

    const months = buildLastSixMonths();
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
    sixMonthsAgo.setDate(1);
    sixMonthsAgo.setHours(0, 0, 0, 0);

    const [productStatsAgg, salesTotalsAgg, monthlySalesAgg, bestSellingProducts] =
      await Promise.all([
        productsCol
          .aggregate([
            { $match: { sellerId } },
            {
              $group: {
                _id: null,
                totalProducts: { $sum: 1 },
                approvedProducts: {
                  $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] },
                },
                pendingProducts: {
                  $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
                },
                rejectedProducts: {
                  $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] },
                },
                avgRatingSum: {
                  $sum: {
                    $cond: [{ $gt: ["$rating", 0] }, "$rating", 0],
                  },
                },
                ratedCount: {
                  $sum: { $cond: [{ $gt: ["$rating", 0] }, 1, 0] },
                },
              },
            },
          ])
          .toArray(),
        ordersCol
          .aggregate([
            { $match: { paymentStatus: "paid", "items.sellerId": sellerId } },
            { $unwind: "$items" },
            { $match: { "items.sellerId": sellerId } },
            {
              $group: {
                _id: null,
                totalSales: { $sum: { $ifNull: ["$items.quantity", 1] } },
                grossSales: { $sum: { $ifNull: ["$items.grossSale", 0] } },
                platformCommission: { $sum: { $ifNull: ["$items.commission", 0] } },
                netEarnings: { $sum: { $ifNull: ["$items.netEarnings", 0] } },
              },
            },
          ])
          .toArray(),
        ordersCol
          .aggregate([
            {
              $match: {
                paymentStatus: "paid",
                "items.sellerId": sellerId,
                createdAt: { $gte: sixMonthsAgo },
              },
            },
            { $unwind: "$items" },
            { $match: { "items.sellerId": sellerId } },
            {
              $group: {
                _id: {
                  $dateToString: {
                    format: "%Y-%m",
                    date: { $ifNull: ["$paidAt", "$createdAt"] },
                  },
                },
                sales: { $sum: { $ifNull: ["$items.quantity", 1] } },
                gross: { $sum: { $ifNull: ["$items.grossSale", 0] } },
                earnings: { $sum: { $ifNull: ["$items.netEarnings", 0] } },
              },
            },
            { $sort: { _id: 1 } },
          ])
          .toArray(),
        productsCol
          .find({ sellerId, status: { $ne: "archived" } })
          .sort({ totalSales: -1, rating: -1, createdAt: -1 })
          .limit(5)
          .project({
            name: 1,
            slug: 1,
            category: 1,
            categoryName: 1,
            thumbnail: 1,
            price: 1,
            discountPrice: 1,
            totalSales: 1,
            rating: 1,
            reviewCount: 1,
            status: 1,
          })
          .toArray(),
      ]);

    const pStats = productStatsAgg[0] || {
      totalProducts: 0,
      approvedProducts: 0,
      pendingProducts: 0,
      rejectedProducts: 0,
      avgRatingSum: 0,
      ratedCount: 0,
    };

    const sTotals = salesTotalsAgg[0] || {
      totalSales: 0,
      grossSales: 0,
      platformCommission: 0,
      netEarnings: 0,
    };

    const avgProductRating =
      pStats.ratedCount > 0
        ? Number((pStats.avgRatingSum / pStats.ratedCount).toFixed(2))
        : 0;

    const monthlyMap = new Map<
      string,
      { sales: number; gross: number; earnings: number }
    >();
    for (const row of monthlySalesAgg) {
      monthlyMap.set(String(row._id), {
        sales: Number(row.sales || 0),
        gross: Number(Number(row.gross || 0).toFixed(2)),
        earnings: Number(Number(row.earnings || 0).toFixed(2)),
      });
    }

    const monthlyStats = months.map((m) => {
      const entry = monthlyMap.get(m.key) || { sales: 0, gross: 0, earnings: 0 };
      return {
        month: m.label,
        key: m.key,
        ...entry,
      };
    });

    return sendSuccess(res, {
      message: "Seller dashboard overview retrieved",
      data: {
        stats: {
          totalProducts: Number(pStats.totalProducts || 0),
          approvedProducts: Number(pStats.approvedProducts || 0),
          pendingProducts: Number(pStats.pendingProducts || 0),
          rejectedProducts: Number(pStats.rejectedProducts || 0),
          totalSales: Number(sTotals.totalSales || 0),
          grossSales: Number(Number(sTotals.grossSales || 0).toFixed(2)),
          platformCommission: Number(
            Number(sTotals.platformCommission || 0).toFixed(2)
          ),
          netEarnings: Number(Number(sTotals.netEarnings || 0).toFixed(2)),
          avgProductRating,
        },
        monthlyStats,
        bestSellingProducts,
      },
    });
  }
);

/**
 * GET /api/dashboard/seller/sales (Seller only)
 * Lists paid order items belonging exclusively to the authenticated Seller.
 */
export const getSellerSales = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);
  const sellerId = req.user.id;

  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 15));
  const skip = (page - 1) * pageSize;

  const ordersCol = getCollection(COLLECTIONS.ORDERS);

  const [items, countAgg] = await Promise.all([
    ordersCol
      .aggregate([
        { $match: { paymentStatus: "paid", "items.sellerId": sellerId } },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        { $sort: { paidAt: -1, createdAt: -1 } },
        { $skip: skip },
        { $limit: pageSize },
        {
          $project: {
            _id: 0,
            orderId: { $toString: "$_id" },
            orderNumber: "$orderNumber",
            purchaseDate: { $ifNull: ["$paidAt", "$createdAt"] },
            buyerName: "$buyerName",
            productId: "$items.productId",
            productName: "$items.productName",
            productSlug: "$items.productSlug",
            thumbnail: "$items.thumbnail",
            quantity: { $ifNull: ["$items.quantity", 1] },
            grossSale: { $ifNull: ["$items.grossSale", 0] },
            commission: { $ifNull: ["$items.commission", 0] },
            netEarnings: { $ifNull: ["$items.netEarnings", 0] },
          },
        },
      ])
      .toArray(),
    ordersCol
      .aggregate([
        { $match: { paymentStatus: "paid", "items.sellerId": sellerId } },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        { $count: "total" },
      ])
      .toArray(),
  ]);

  const total = Number(countAgg[0]?.total || 0);

  return sendSuccess(res, {
    message: "Seller sales retrieved",
    data: items,
    meta: {
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  });
});

/**
 * GET /api/dashboard/seller/earnings (Seller only)
 * Aggregated gross sales, 10% platform commission, 90% net earnings, monthly breakdown, and history.
 */
export const getSellerEarnings = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Authentication required.", 401);
  const sellerId = req.user.id;

  const ordersCol = getCollection(COLLECTIONS.ORDERS);
  const months = buildLastSixMonths();
  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
  sixMonthsAgo.setDate(1);
  sixMonthsAgo.setHours(0, 0, 0, 0);

  const [totalsAgg, monthlyAgg, history] = await Promise.all([
    ordersCol
      .aggregate([
        { $match: { paymentStatus: "paid", "items.sellerId": sellerId } },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        {
          $group: {
            _id: null,
            totalItemsSold: { $sum: { $ifNull: ["$items.quantity", 1] } },
            grossSales: { $sum: { $ifNull: ["$items.grossSale", 0] } },
            platformCommission: { $sum: { $ifNull: ["$items.commission", 0] } },
            netEarnings: { $sum: { $ifNull: ["$items.netEarnings", 0] } },
          },
        },
      ])
      .toArray(),
    ordersCol
      .aggregate([
        {
          $match: {
            paymentStatus: "paid",
            "items.sellerId": sellerId,
            createdAt: { $gte: sixMonthsAgo },
          },
        },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m",
                date: { $ifNull: ["$paidAt", "$createdAt"] },
              },
            },
            grossSales: { $sum: { $ifNull: ["$items.grossSale", 0] } },
            commission: { $sum: { $ifNull: ["$items.commission", 0] } },
            netEarnings: { $sum: { $ifNull: ["$items.netEarnings", 0] } },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    ordersCol
      .aggregate([
        { $match: { paymentStatus: "paid", "items.sellerId": sellerId } },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        { $sort: { paidAt: -1, createdAt: -1 } },
        { $limit: 50 },
        {
          $project: {
            _id: 0,
            orderId: { $toString: "$_id" },
            orderNumber: "$orderNumber",
            transactionId: "$payment.transactionId",
            date: { $ifNull: ["$paidAt", "$createdAt"] },
            productName: "$items.productName",
            quantity: { $ifNull: ["$items.quantity", 1] },
            grossSale: { $ifNull: ["$items.grossSale", 0] },
            commission: { $ifNull: ["$items.commission", 0] },
            netEarnings: { $ifNull: ["$items.netEarnings", 0] },
          },
        },
      ])
      .toArray(),
  ]);

  const t = totalsAgg[0] || {
    totalItemsSold: 0,
    grossSales: 0,
    platformCommission: 0,
    netEarnings: 0,
  };

  const monthlyMap = new Map<
    string,
    { grossSales: number; commission: number; netEarnings: number }
  >();
  for (const row of monthlyAgg) {
    monthlyMap.set(String(row._id), {
      grossSales: Number(Number(row.grossSales || 0).toFixed(2)),
      commission: Number(Number(row.commission || 0).toFixed(2)),
      netEarnings: Number(Number(row.netEarnings || 0).toFixed(2)),
    });
  }

  return sendSuccess(res, {
    message: "Seller earnings retrieved",
    data: {
      summary: {
        commissionRate: 0.1,
        sellerRate: 0.9,
        totalItemsSold: Number(t.totalItemsSold || 0),
        grossSales: Number(Number(t.grossSales || 0).toFixed(2)),
        platformCommission: Number(Number(t.platformCommission || 0).toFixed(2)),
        netEarnings: Number(Number(t.netEarnings || 0).toFixed(2)),
      },
      monthlyEarnings: months.map((m) => {
        const entry = monthlyMap.get(m.key) || {
          grossSales: 0,
          commission: 0,
          netEarnings: 0,
        };
        return { month: m.label, ...entry };
      }),
      history,
    },
  });
});
