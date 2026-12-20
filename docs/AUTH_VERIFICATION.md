# How Express Verifies Better Auth Sessions & Roles

PixelMart uses **Better Auth** with the **MongoDB Adapter** to handle email/password and Google OAuth authentication, paired with reusable **Express RBAC middlewares** (`server/src/middlewares/auth.ts`).

## 1. Auth Mount Order
In `server/src/app.ts`, Better Auth is mounted at `/api/auth/*` via `toNodeHandler(auth)` **before** `express.json()` so Better Auth can consume raw request bodies for sign-up, sign-in, and OAuth callbacks.

## 2. Server-Controlled Roles & Status
In `server/src/config/auth.ts`:
- `user.modelName` maps to the `users` collection.
- `role` defaults to `"buyer"` with `input: false` (cannot be passed by clients during sign-up or profile update).
- `status` defaults to `"active"` with `input: false` (blocked users cannot unblock themselves).
- `isVerifiedSeller` and `wishlist` also use `input: false`.
- `PATCH /api/me` uses a strict Zod allowlist and explicitly rejects any attempt to modify `role`, `status`, `email`, `id`, or `isVerifiedSeller` with `403 Forbidden`.

## 3. Session & Token Verification Flow (`verifyToken`)
1. Client sends credentials automatically (`credentials: "include"` sends HTTP-only session cookies; `Authorization: Bearer <token>` is also honored via headers).
2. `verifyToken` passes Node headers through `fromNodeHeaders(req.headers)` to `auth.api.getSession(...)`.
3. Missing, invalid, or expired sessions return **`401 Unauthorized`**.
4. Using the verified `session.user.id` (never a client-supplied userId/role), `verifyToken` fetches the latest user document directly from MongoDB `users`.
5. If `user.status === "blocked"`, Express immediately returns **`403 Forbidden`** so blocked accounts lose all authenticated actions instantly.
6. The normalized user is attached to `req.user` for downstream middlewares and controllers.

## 4. Role Middlewares
- `verifyAdmin`: allows only `role === "admin"` (`403` otherwise)
- `verifySeller`: allows only `role === "seller"` (`403` otherwise)
- `verifyBuyer`: allows only `role === "buyer"` (`403` otherwise)
- `verifySellerOrAdmin`: allows `seller` or `admin`
- `optionalAuth`: enriches public endpoints (like Product Details) without blocking guests

## 5. Production Cross-Domain Cookie Checklist
When frontend (e.g., Vercel) and backend (e.g., Render/Railway) run on different domains:
- Set `NODE_ENV=production` on the server (`trust proxy` = `1`).
- Configure `CLIENT_URL` and `ALLOWED_ORIGINS` with the exact production frontend URL (no trailing slash).
- Better Auth automatically enables `trustedOrigins`, `httpOnly: true`, `secure: true`, and `sameSite: "none"` in production.
- Every frontend fetch uses `credentials: "include"`.
