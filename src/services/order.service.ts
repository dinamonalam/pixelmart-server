import { ObjectId } from "mongodb";
import { COLLECTIONS, getCollection } from "../config/db.js";

export interface OrderItemDoc {
  productId: string;
  productSlug: string;
  productName: string;
  thumbnail: string;
  category: string;
  fileType: string;
  fileSize: string;
  originalFileName: string;
  sellerId: string;
  sellerName: string;
  quantity: number;
  unitPrice: number;
  regularPrice: number;
  grossSale: number;
  commission: number; // 10% platform fee
  netEarnings: number; // 90% seller net
  downloadCount: number;
  lastDownloadedAt?: Date | null;
}

export function calculateCommissionSplit(amount: number) {
  const grossSale = Number(amount.toFixed(2));
  const commission = Number((grossSale * 0.1).toFixed(2));
  const netEarnings = Number((grossSale - commission).toFixed(2));
  return { grossSale, commission, netEarnings };
}

/**
 * Idempotently transitions a pending order to "paid" and increments `totalSales` on each product.
 * Safe to invoke from both the Stripe webhook and the client verify-session endpoint.
 */
export async function markOrderAsPaid(
  orderFilter: { orderId?: string; stripeSessionId?: string },
  paymentMeta: {
    transactionId: string;
    paymentIntentId?: string;
    gateway?: string;
    rawStatus?: string;
  }
) {
  const orders = getCollection(COLLECTIONS.ORDERS);
  const products = getCollection(COLLECTIONS.PRODUCTS);

  const query: Record<string, unknown> = {};
  if (orderFilter.orderId && ObjectId.isValid(orderFilter.orderId)) {
    query._id = new ObjectId(orderFilter.orderId);
  } else if (orderFilter.stripeSessionId) {
    query["payment.stripeSessionId"] = orderFilter.stripeSessionId;
  } else {
    return null;
  }

  const now = new Date();

  // Atomic check-and-set ensures totalSales increments strictly once per paid order
  const updated = await orders.findOneAndUpdate(
    { ...query, paymentStatus: { $ne: "paid" } },
    {
      $set: {
        paymentStatus: "paid",
        orderStatus: "completed",
        "payment.transactionId": paymentMeta.transactionId,
        "payment.paymentIntentId": paymentMeta.paymentIntentId ?? null,
        "payment.gateway": paymentMeta.gateway ?? "stripe",
        "payment.status": "paid",
        "payment.rawStatus": paymentMeta.rawStatus ?? "paid",
        "payment.validatedAt": now,
        paidAt: now,
        updatedAt: now,
      },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    // Already paid or does not exist — return existing record without double-counting sales
    return orders.findOne(query);
  }

  // Increment totalSales on every purchased product
  const items = (updated.items as OrderItemDoc[]) || [];
  await Promise.all(
    items
      .filter((item) => ObjectId.isValid(item.productId))
      .map((item) =>
        products.updateOne(
          { _id: new ObjectId(item.productId) },
          {
            $inc: { totalSales: item.quantity || 1 },
            $set: { updatedAt: now },
          }
        )
      )
  );

  return updated;
}

export function generateOrderNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randomPart = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `PM-${datePart}-${randomPart}`;
}
