import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import type { Db } from "mongodb";
import { COLLECTIONS } from "./db.js";
import { env } from "./env.js";

/**
 * Returns a Better Auth instance bound to the active MongoDB database.
 * Uses `input: false` on role, status, isVerifiedSeller, and wishlist so clients
 * can NEVER self-assign Admin/Seller permissions or unblock themselves.
 */
function createAuthInstance(db: Db) {
  const hasGoogleOAuth = Boolean(
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
  );

  return betterAuth({
    appName: "PixelMart",
    baseURL: env.BETTER_AUTH_URL || `http://localhost:${env.PORT}`,
    basePath: "/api/auth",
    secret:
      env.BETTER_AUTH_SECRET ||
      "pixelmart-dev-only-secret-change-in-production-32bytes",
    database: mongodbAdapter(db),
    trustedOrigins: env.allowedOrigins,

    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 6,
      autoSignIn: true,
    },

    // Allow trusted Google OAuth logins to link with existing email/password accounts
    // (required in Better Auth 1.7+ when email verification is disabled for the assignment)
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: ["google"],
        requireLocalEmailVerified: false,
      },
    },

    socialProviders: hasGoogleOAuth
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID as string,
            clientSecret: env.GOOGLE_CLIENT_SECRET as string,
          },
        }
      : {},

    user: {
      modelName: COLLECTIONS.USERS,
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "buyer",
          input: false, // Server-controlled only
        },
        status: {
          type: "string",
          required: false,
          defaultValue: "active",
          input: false, // Server-controlled only
        },
        phone: {
          type: "string",
          required: false,
          defaultValue: "",
          input: true,
        },
        bio: {
          type: "string",
          required: false,
          defaultValue: "",
          input: true,
        },
        isVerifiedSeller: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false, // Admin-controlled only
        },
        wishlist: {
          type: "string[]",
          required: false,
          defaultValue: [],
          input: false, // Managed via dedicated API endpoints
        },
      },
    },

    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // Refresh session daily
      cookieCache: {
        enabled: true,
        maxAge: 60 * 5, // 5 min signed cache
      },
    },

    advanced: {
      useSecureCookies: env.isProduction,
      defaultCookieAttributes: {
        httpOnly: true,
        secure: env.isProduction,
        // Cross-domain client/server deployments require SameSite=None + Secure
        sameSite: env.isProduction ? "none" : "lax",
        path: "/",
      },
    },
  });
}

export type AuthInstance = ReturnType<typeof createAuthInstance>;

let authInstance: AuthInstance | null = null;

export function initAuth(db: Db): AuthInstance {
  if (!authInstance) {
    if (!env.BETTER_AUTH_SECRET && env.isProduction) {
      throw new Error("BETTER_AUTH_SECRET is required in production.");
    }
    authInstance = createAuthInstance(db);
  }
  return authInstance;
}

export function getAuth(): AuthInstance {
  if (!authInstance) {
    throw new Error("Better Auth not initialized. Call initAuth(db) first.");
  }
  return authInstance;
}
