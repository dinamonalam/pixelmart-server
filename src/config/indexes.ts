import { COLLECTIONS, getDb } from "./db.js";

/**
 * Ensures all performance and integrity indexes exist across the 6 collections.
 * Safe to run repeatedly on startup (MongoDB skips identical existing indexes).
 */
export async function ensureIndexes(): Promise<void> {
  const db = getDb();

  await Promise.all([
    // 1. Users collection (auth lookups, role/status analytics, admin management)
    db.collection(COLLECTIONS.USERS).createIndexes([
      { key: { email: 1 }, name: "users_email_unique", unique: true, sparse: true },
      { key: { role: 1, status: 1 }, name: "users_role_status" },
      { key: { createdAt: -1 }, name: "users_created_at_desc" },
    ]),

    // 2. Categories collection (unique slug, active dropdown listings)
    db.collection(COLLECTIONS.CATEGORIES).createIndexes([
      { key: { slug: 1 }, name: "categories_slug_unique", unique: true },
      { key: { isActive: 1, order: 1 }, name: "categories_active_order" },
    ]),

    // 3. Products collection (search, filters, sorting, seller dashboard, featured/trending)
    db.collection(COLLECTIONS.PRODUCTS).createIndexes([
      {
        key: { name: "text", description: "text", shortDescription: "text", tags: "text" },
        name: "products_text_search",
        weights: { name: 10, tags: 6, shortDescription: 4, description: 2 },
      },
      { key: { slug: 1 }, name: "products_slug_unique", unique: true },
      { key: { status: 1, category: 1, price: 1 }, name: "products_status_cat_price" },
      { key: { status: 1, totalSales: -1 }, name: "products_status_bestselling" },
      { key: { status: 1, createdAt: -1 }, name: "products_status_newest" },
      { key: { status: 1, rating: -1 }, name: "products_status_rating" },
      { key: { status: 1, fileType: 1 }, name: "products_status_filetype" },
      { key: { sellerId: 1, status: 1, createdAt: -1 }, name: "products_seller_status_date" },
    ]),

    // 4. Orders collection (buyer history, seller sales aggregation, admin search & payment lookup)
    db.collection(COLLECTIONS.ORDERS).createIndexes([
      { key: { orderNumber: 1 }, name: "orders_number_unique", unique: true },
      { key: { buyerId: 1, createdAt: -1 }, name: "orders_buyer_date" },
      { key: { buyerEmail: 1 }, name: "orders_buyer_email" },
      { key: { paymentStatus: 1, createdAt: -1 }, name: "orders_payment_status_date" },
      { key: { "payment.transactionId": 1 }, name: "orders_payment_tx_id", sparse: true },
      { key: { "payment.stripeSessionId": 1 }, name: "orders_stripe_session", sparse: true },
      { key: { "items.sellerId": 1, paymentStatus: 1, createdAt: -1 }, name: "orders_seller_paid_date" },
      { key: { "items.productId": 1, buyerId: 1, paymentStatus: 1 }, name: "orders_item_buyer_paid" },
    ]),

    // 5. Reviews collection (one review per verified buyer per product, seller/admin moderation)
    db.collection(COLLECTIONS.REVIEWS).createIndexes([
      {
        key: { productId: 1, buyerId: 1 },
        name: "reviews_product_buyer_unique",
        unique: true,
      },
      { key: { productId: 1, isRemoved: 1, createdAt: -1 }, name: "reviews_product_visible" },
      { key: { buyerId: 1, createdAt: -1 }, name: "reviews_buyer_date" },
      { key: { sellerId: 1, rating: -1 }, name: "reviews_seller_rating" },
    ]),

    // 6. Seller Applications collection (one active app lookup per user, admin queue)
    db.collection(COLLECTIONS.SELLER_APPLICATIONS).createIndexes([
      { key: { userId: 1 }, name: "seller_apps_user_unique", unique: true },
      { key: { status: 1, createdAt: -1 }, name: "seller_apps_status_date" },
    ]),
  ]);

  console.log("MongoDB indexes ensured successfully.");
}
