import { fromNodeHeaders } from "better-auth/node";
import { NextFunction, Request, Response } from "express";
import { ObjectId } from "mongodb";
import { getAuth } from "../config/auth.js";
import { COLLECTIONS, getCollection } from "../config/db.js";
import type { AuthenticatedUser, UserRole, UserStatus } from "../types/express.d.js";
import { AppError } from "./errorHandler.js";

interface DbUserDoc {
  _id: ObjectId | string;
  id?: string;
  name?: string;
  email?: string;
  image?: string | null;
  role?: UserRole;
  status?: UserStatus;
  phone?: string;
  bio?: string;
  isVerifiedSeller?: boolean;
  wishlist?: string[];
  createdAt?: Date | string;
}

function buildUserLookupFilter(userId: string) {
  const orConditions: Record<string, unknown>[] = [{ id: userId }];
  if (ObjectId.isValid(userId)) {
    orConditions.push({ _id: new ObjectId(userId) });
  }
  orConditions.push({ _id: userId });
  return { $or: orConditions };
}

function normalizeUser(doc: DbUserDoc): AuthenticatedUser {
  const allowedRoles: UserRole[] = ["buyer", "seller", "admin"];
  const role: UserRole =
    doc.role && allowedRoles.includes(doc.role) ? doc.role : "buyer";
  const status: UserStatus = doc.status === "blocked" ? "blocked" : "active";

  return {
    id: doc.id ?? String(doc._id),
    name: doc.name ?? "User",
    email: doc.email ?? "",
    image: doc.image ?? null,
    role,
    status,
    phone: doc.phone ?? "",
    bio: doc.bio ?? "",
    isVerifiedSeller: Boolean(doc.isVerifiedSeller),
    wishlist: Array.isArray(doc.wishlist) ? doc.wishlist : [],
    createdAt: doc.createdAt,
  };
}

/**
 * Verifies the Better Auth session/JWT token from HTTP-only cookies or Authorization header.
 * Never trusts client-provided user IDs or roles; re-reads authoritative role & status from MongoDB.
 */
export async function verifyToken(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const auth = getAuth();
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session || !session.user?.id) {
      return next(
        new AppError("Authentication required. Please log in to continue.", 401)
      );
    }

    const users = getCollection<DbUserDoc>(COLLECTIONS.USERS);
    const dbUser = await users.findOne(buildUserLookupFilter(session.user.id));

    if (!dbUser) {
      return next(
        new AppError("Session user not found. Please sign in again.", 401)
      );
    }

    const user = normalizeUser(dbUser);

    if (user.status === "blocked") {
      return next(
        new AppError(
          "Your account has been blocked by an administrator. Contact support for assistance.",
          403
        )
      );
    }

    req.user = user;
    req.sessionId = session.session.id;
    next();
  } catch (error) {
    console.error("Token verification error:", error);
    next(new AppError("Invalid or expired authentication session.", 401));
  }
}

/**
 * Optional auth middleware for public routes that enhance responses for logged-in users
 * (e.g., Product Details checking ownership/wishlist) without blocking guests.
 */
export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const auth = getAuth();
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session?.user?.id) {
      return next();
    }

    const users = getCollection<DbUserDoc>(COLLECTIONS.USERS);
    const dbUser = await users.findOne(buildUserLookupFilter(session.user.id));

    if (dbUser) {
      const user = normalizeUser(dbUser);
      if (user.status !== "blocked") {
        req.user = user;
        req.sessionId = session.session.id;
      }
    }
  } catch {
    // Public route gracefully falls back to guest view
  }
  next();
}

export function verifyRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError("Authentication required.", 401));
    }

    if (req.user.status === "blocked") {
      return next(
        new AppError("Your account is blocked and cannot perform this action.", 403)
      );
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          `Access denied. Required role: ${allowedRoles.join(" or ")}.`,
          403
        )
      );
    }

    next();
  };
}

export const verifyAdmin = verifyRole("admin");
export const verifySeller = verifyRole("seller");
export const verifyBuyer = verifyRole("buyer");
export const verifySellerOrAdmin = verifyRole("seller", "admin");
