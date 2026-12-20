export type UserRole = "buyer" | "seller" | "admin";
export type UserStatus = "active" | "blocked";

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  role: UserRole;
  status: UserStatus;
  phone?: string;
  bio?: string;
  isVerifiedSeller?: boolean;
  wishlist?: string[];
  createdAt?: Date | string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      sessionId?: string;
    }
  }
}

export {};
