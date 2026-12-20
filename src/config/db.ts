import { Collection, Db, Document, MongoClient, ServerApiVersion } from "mongodb";
import { env } from "./env.js";

/**
 * PixelMart maintains exactly 6 core MongoDB collections:
 * - users (managed by Better Auth + server-controlled role/status/wishlist)
 * - products (digital assets, stats, embedded update logs)
 * - categories (active marketplace categories)
 * - orders (purchases with embedded payment & coupon snapshot)
 * - reviews (verified buyer reviews + admin moderation)
 * - sellerApplications (Become a Seller requests & approval state)
 */
export const COLLECTIONS = {
  USERS: "users",
  PRODUCTS: "products",
  CATEGORIES: "categories",
  ORDERS: "orders",
  REVIEWS: "reviews",
  SELLER_APPLICATIONS: "sellerApplications",
} as const;

let client: MongoClient | null = null;
let dbInstance: Db | null = null;

export async function connectDatabase(): Promise<Db> {
  if (dbInstance) {
    return dbInstance;
  }

  if (!env.MONGODB_URI) {
    throw new Error(
      "MONGODB_URI is missing. Copy server/.env.example to server/.env and add your MongoDB connection string."
    );
  }

  client = new MongoClient(env.MONGODB_URI, {
    serverApi: {
      version: ServerApiVersion.v1,
      strict: false, // Allows $text indexes and full aggregation operators
      deprecationErrors: true,
    },
    maxPoolSize: 20,
    minPoolSize: 2,
    connectTimeoutMS: 10000,
    serverSelectionTimeoutMS: 10000,
  });

  await client.connect();
  dbInstance = client.db(env.MONGODB_DB_NAME);

  // Confirm connectivity immediately on startup
  await dbInstance.command({ ping: 1 });
  console.log(`Connected to MongoDB database: "${env.MONGODB_DB_NAME}"`);

  return dbInstance;
}

export function getDb(): Db {
  if (!dbInstance) {
    throw new Error("Database not initialized. Call connectDatabase() first.");
  }
  return dbInstance;
}

export function getMongoClient(): MongoClient {
  if (!client) {
    throw new Error("MongoClient not initialized. Call connectDatabase() first.");
  }
  return client;
}

export function getCollection<T extends Document = Document>(name: string): Collection<T> {
  return getDb().collection<T>(name);
}

export async function pingDatabase(): Promise<boolean> {
  if (!dbInstance) return false;
  try {
    await dbInstance.command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}

export async function closeDatabase(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    dbInstance = null;
    console.log("MongoDB connection closed.");
  }
}
