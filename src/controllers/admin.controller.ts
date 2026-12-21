import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { COLLECTIONS, getCollection } from "../config/db.js";
import { AppError } from "../middlewares/errorHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { escapeRegex } from "../utils/slug.js";

const roleSchema = z.object({
  role: z.enum(["buyer", "seller", "admin"]),
});

const statusSchema = z.object({
  status: z.enum(["active", "blocked"]),
});

function buildUserLookupFilter(userId: string) {
  const orConditions: Record<string, unknown>[] = [{ id: userId }];
  if (ObjectId.isValid(userId)) {
    orConditions.push({ _id: new ObjectId(userId) });
  }
  orConditions.push({ _id: userId });
  return { $or: orConditions };
}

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
 * GET /api/admin/overview (Admin only)
 * Computes all platform KPIs and chart series from MongoDB Aggregation Pipelines.
 */
export const getAdminOverview = asyncHandler(async (_req: Request, res: Response) => {
  const usersCol = getCollection(COLLECTIONS.USERS);
  const productsCol = getCollection(COLLECTIONS.PRODUCTS);
  const ordersCol = getCollection(COLLECTIONS.ORDERS);
  const appsCol = getCollection(COLLECTIONS.SELLER_APPLICATIONS);

  const months = buildLastSixMonths();
  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
  sixMonthsAgo.setDate(1);
  sixMonthsAgo.setHours(0, 0, 0, 0);

  const [
    userStatsAgg,
    productStatsAgg,
    pendingSellerApps,
    orderTotalsAgg,
    monthlyRevenueAgg,
    monthlyUsersAgg,
    categoryDistAgg,
  ] = await Promise.all([
    usersCol
      .aggregate([
        {
          $group: {
            _id: null,
            totalUsers: { $sum: 1 },
            totalSellers: {
              $sum: { $cond: [{ $eq: ["$role", "seller"] }, 1, 0] },
            },
            totalBuyers: {
              $sum: {
                $cond: [
                  { $or: [{ $eq: ["$role", "buyer"] }, { $not: ["$role"] }] },
                  1,
                  0,
                ],
              },
            },
            totalAdmins: {
              $sum: { $cond: [{ $eq: ["$role", "admin"] }, 1, 0] },
            },
            blockedUsers: {
              $sum: { $cond: [{ $eq: ["$status", "blocked"] }, 1, 0] },
            },
          },
        },
      ])
      .toArray(),
    productsCol
      .aggregate([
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
          },
        },
      ])
      .toArray(),
    appsCol.countDocuments({ status: "pending" }),
    ordersCol
      .aggregate([
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            paidOrders: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] },
            },
            grossRevenue: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0],
              },
            },
          },
        },
      ])
      .toArray(),
    ordersCol
      .aggregate([
        {
          $match: {
            paymentStatus: "paid",
            createdAt: { $gte: sixMonthsAgo },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m",
                date: { $ifNull: ["$paidAt", "$createdAt"] },
              },
            },
            orders: { $sum: 1 },
            revenue: { $sum: "$totalAmount" },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    usersCol
      .aggregate([
        { $match: { createdAt: { $gte: sixMonthsAgo } } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m",
                date: "$createdAt",
              },
            },
            users: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    productsCol
      .aggregate([
        { $match: { status: { $ne: "archived" } } },
        {
          $group: {
            _id: { $ifNull: ["$categoryName", "$category"] },
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1 } },
        {
          $project: {
            _id: 0,
            category: "$_id",
            count: 1,
          },
        },
      ])
      .toArray(),
  ]);

  const uStats = userStatsAgg[0] || {};
  const pStats = productStatsAgg[0] || {};
  const oStats = orderTotalsAgg[0] || {};

  const revenueMap = new Map<string, { orders: number; revenue: number }>();
  for (const row of monthlyRevenueAgg) {
    revenueMap.set(String(row._id), {
      orders: Number(row.orders || 0),
      revenue: Number(Number(row.revenue || 0).toFixed(2)),
    });
  }

  const userRegMap = new Map<string, number>();
  for (const row of monthlyUsersAgg) {
    userRegMap.set(String(row._id), Number(row.users || 0));
  }

  return sendSuccess(res, {
    message: "Admin overview retrieved",
    data: {
      stats: {
        totalUsers: Number(uStats.totalUsers || 0),
        totalSellers: Number(uStats.totalSellers || 0),
        totalBuyers: Number(uStats.totalBuyers || 0),
        totalAdmins: Number(uStats.totalAdmins || 0),
        blockedUsers: Number(uStats.blockedUsers || 0),
        totalProducts: Number(pStats.totalProducts || 0),
        approvedProducts: Number(pStats.approvedProducts || 0),
        pendingProductApprovals: Number(pStats.pendingProducts || 0),
        pendingSellerApprovals: Number(pendingSellerApps || 0),
        pendingApprovals:
          Number(pStats.pendingProducts || 0) + Number(pendingSellerApps || 0),
        totalOrders: Number(oStats.totalOrders || 0),
        paidOrders: Number(oStats.paidOrders || 0),
        grossRevenue: Number(Number(oStats.grossRevenue || 0).toFixed(2)),
        platformCommission: Number(
          (Number(oStats.grossRevenue || 0) * 0.1).toFixed(2)
        ),
      },
      monthlySales: months.map((m) => {
        const entry = revenueMap.get(m.key) || { orders: 0, revenue: 0 };
        return { month: m.label, ...entry };
      }),
      monthlyRegistrations: months.map((m) => ({
        month: m.label,
        users: userRegMap.get(m.key) || 0,
      })),
      categoryDistribution: categoryDistAgg,
    },
  });
});

/**
 * GET /api/admin/users (Admin only)
 */
export const listAdminUsers = asyncHandler(async (req: Request, res: Response) => {
  const search = String(req.query.search || "").trim();
  const role = String(req.query.role || "").trim();
  const status = String(req.query.status || "").trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 15));
  const skip = (page - 1) * pageSize;

  const filter: Record<string, unknown> = {};
  if (role && ["buyer", "seller", "admin"].includes(role)) {
    filter.role = role;
  }
  if (status && ["active", "blocked"].includes(status)) {
    filter.status = status;
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: rx }, { email: rx }];
  }

  const usersCol = getCollection(COLLECTIONS.USERS);
  const [docs, total] = await Promise.all([
    usersCol
      .find(filter, { projection: { password: 0, coupons: 0 } })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .toArray(),
    usersCol.countDocuments(filter),
  ]);

  const data = docs.map((u) => ({
    id: u.id ?? String(u._id),
    name: u.name ?? "User",
    email: u.email ?? "",
    image: u.image ?? null,
    role: u.role ?? "buyer",
    status: u.status === "blocked" ? "blocked" : "active",
    phone: u.phone ?? "",
    bio: u.bio ?? "",
    isVerifiedSeller: Boolean(u.isVerifiedSeller),
    createdAt: u.createdAt ?? null,
  }));

  return sendSuccess(res, {
    message: "Users retrieved",
    data,
    meta: {
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  });
});

/**
 * PATCH /api/admin/users/:id/role (Admin only)
 * Protects against removing or demoting the only active Admin account.
 */
export const updateUserRole = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { role: nextRole } = roleSchema.parse(req.body);

  const usersCol = getCollection(COLLECTIONS.USERS);
  const target = await usersCol.findOne(buildUserLookupFilter(id));
  if (!target) throw new AppError("User not found.", 404);

  const currentRole = target.role || "buyer";
  if (currentRole === "admin" && nextRole !== "admin") {
    const activeAdminCount = await usersCol.countDocuments({
      role: "admin",
      status: { $ne: "blocked" },
    });
    if (activeAdminCount <= 1) {
      throw new AppError(
        "Cannot demote the only active Admin account on the platform.",
        400
      );
    }
  }

  await usersCol.updateOne(buildUserLookupFilter(id), {
    $set: { role: nextRole, updatedAt: new Date() },
  });

  return sendSuccess(res, {
    message: `User role updated to "${nextRole}".`,
    data: { id: target.id ?? String(target._id), role: nextRole },
  });
});

/**
 * PATCH /api/admin/users/:id/status (Admin only)
 * Blocks or unblocks a user immediately; blocks last active admin protection.
 */
export const updateUserStatus = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { status: nextStatus } = statusSchema.parse(req.body);

  const usersCol = getCollection(COLLECTIONS.USERS);
  const target = await usersCol.findOne(buildUserLookupFilter(id));
  if (!target) throw new AppError("User not found.", 404);

  if (target.role === "admin" && nextStatus === "blocked") {
    const activeAdminCount = await usersCol.countDocuments({
      role: "admin",
      status: { $ne: "blocked" },
    });
    if (activeAdminCount <= 1) {
      throw new AppError(
        "Cannot block the only active Admin account on the platform.",
        400
      );
    }
  }

  await usersCol.updateOne(buildUserLookupFilter(id), {
    $set: { status: nextStatus, updatedAt: new Date() },
  });

  return sendSuccess(res, {
    message: `User account ${nextStatus === "blocked" ? "blocked" : "unblocked"}.`,
    data: { id: target.id ?? String(target._id), status: nextStatus },
  });
});

/**
 * GET /api/admin/orders (Admin only)
 * Search by Order ID/Number or Buyer Email; filter by status. Never allows manual mark-paid.
 */
export const listAdminOrders = asyncHandler(async (req: Request, res: Response) => {
  const search = String(req.query.search || "").trim();
  const status = String(req.query.status || "").trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 15));
  const skip = (page - 1) * pageSize;

  const filter: Record<string, unknown> = {};
  if (status && ["pending", "paid", "failed", "cancelled"].includes(status)) {
    filter.paymentStatus = status;
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    const orConds: Record<string, unknown>[] = [
      { orderNumber: rx },
      { buyerEmail: rx },
      { buyerName: rx },
    ];
    if (ObjectId.isValid(search)) {
      orConds.push({ _id: new ObjectId(search) });
    }
    filter.$or = orConds;
  }

  const ordersCol = getCollection(COLLECTIONS.ORDERS);
  const [data, total] = await Promise.all([
    ordersCol
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .toArray(),
    ordersCol.countDocuments(filter),
  ]);

  return sendSuccess(res, {
    message: "Admin orders retrieved",
    data,
    meta: {
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  });
});

/**
 * GET /api/admin/payments (Admin only)
 * Search by Transaction ID; filter by status. Exposes audit metadata only (no card secrets).
 */
export const listAdminPayments = asyncHandler(async (req: Request, res: Response) => {
  const search = String(req.query.search || "").trim();
  const status = String(req.query.status || "").trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 15));
  const skip = (page - 1) * pageSize;

  const filter: Record<string, unknown> = {};
  if (status && ["pending", "paid", "failed", "cancelled"].includes(status)) {
    filter.paymentStatus = status;
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [
      { "payment.transactionId": rx },
      { "payment.stripeSessionId": rx },
      { orderNumber: rx },
      { buyerEmail: rx },
    ];
  }

  const ordersCol = getCollection(COLLECTIONS.ORDERS);
  const [rows, total] = await Promise.all([
    ordersCol
      .find(filter, {
        projection: {
          orderNumber: 1,
          buyerId: 1,
          buyerName: 1,
          buyerEmail: 1,
          totalAmount: 1,
          currency: 1,
          paymentStatus: 1,
          payment: {
            gateway: 1,
            status: 1,
            transactionId: 1,
            stripeSessionId: 1,
            rawStatus: 1,
            validatedAt: 1,
          },
          createdAt: 1,
          paidAt: 1,
        },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .toArray(),
    ordersCol.countDocuments(filter),
  ]);

  const data = rows.map((order) => ({
    orderId: String(order._id),
    orderNumber: order.orderNumber,
    buyerName: order.buyerName,
    buyerEmail: order.buyerEmail,
    gateway: order.payment?.gateway || "stripe",
    transactionId: order.payment?.transactionId || null,
    stripeSessionId: order.payment?.stripeSessionId || null,
    amount: order.totalAmount,
    currency: order.currency || "USD",
    paymentStatus: order.paymentStatus,
    rawStatus: order.payment?.rawStatus || order.paymentStatus,
    validatedAt: order.payment?.validatedAt || order.paidAt || null,
    createdAt: order.createdAt,
  }));

  return sendSuccess(res, {
    message: "Admin payments retrieved",
    data,
    meta: {
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  });
});
