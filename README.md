# PixelMart — Server (Backend REST API)

Modular **Express + TypeScript + MongoDB** REST API powering the **PixelMart** multi-vendor digital product marketplace.

## Live Deployment

- **Backend API (Render):** https://pixelmart-server-2.onrender.com
- **Frontend Client (Vercel):** https://pixelmart-client-flax.vercel.app
- **Health Check:** https://pixelmart-server-2.onrender.com/api/health

## Key Features

- **Strict 6-Collection MongoDB Architecture:** `users`, `products`, `categories`, `orders`, `reviews`, and `sellerApplications` with optimized text, compound, and unique indexes.
- **Better Auth + RBAC Security:** MongoDB adapter, HTTP-only cookies, `verifyToken`, `verifyAdmin`, `verifySeller`, `verifyBuyer`, and `optionalAuth` middlewares. Roles and account status (`active` / `blocked`) are strictly server-controlled. See [docs/AUTH_VERIFICATION.md](./docs/AUTH_VERIFICATION.md).
- **Aggregation-Powered Catalog & Dashboards:**
  - Public search, category/price/rating/file-type filtering, sorting, and pagination (`/api/products`).
  - Buyer & Seller overview, sales, and earnings (10% commission / 90% net) via MongoDB Aggregation Pipelines (`/api/dashboard/*`).
  - Admin KPIs, 6-month revenue & registration charts, category distribution, user role/status management (protects the last active Admin), orders, and payment audits (`/api/admin/*`).
- **Stripe Checkout & Private Downloads:** Server-side price & coupon validation, Stripe Checkout sessions, raw-body webhook signature verification, idempotent paid order transitions, and protected private asset streaming (`/api/downloads/:productId`).
- **AI Product Recommendations:** Backend-proxied Gemini AI recommendation endpoint (`/api/ai/recommendations`) grounded strictly in approved MongoDB catalog items, with graceful fallback if unavailable.
- **Seller Applications & Verified Reviews:** Approval workflow with automatic Buyer → Seller role promotion, verified-buyer review enforcement, and Admin moderation reasons.

## Tech Stack & npm Packages

### Dependencies
- `express` (`^4.21.2`) — REST API framework
- `mongodb` (`^6.13.0`) — Native MongoDB driver & aggregation pipelines
- `better-auth` (`^1.2.5`) — Session/JWT auth with MongoDB adapter
- `stripe` (`^17.7.0`) — Payments & webhook verification
- `multer` (`^1.4.5-lts.2`) — Private digital asset uploads
- `zod` (`^3.24.2`) — Request validation
- `cors` (`^2.8.5`), `helmet` (`^8.0.0`), `morgan` (`^1.10.0`), `dotenv` (`^16.4.7`)

### Dev Dependencies
- `typescript` (`^5.7.3`), `tsx` (`^4.19.2`)
- `@types/node`, `@types/express`, `@types/cors`, `@types/morgan`, `@types/multer`

## Environment Variables

Copy `.env.example` to `.env` and configure:

**Local Development:**

```env
NODE_ENV=development
PORT=5000
MONGODB_URI=your_mongodb_connection_string
MONGODB_DB_NAME=pixelmart
CLIENT_URL=http://localhost:3000
ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
BETTER_AUTH_SECRET=replace-with-a-32-byte-random-secret
BETTER_AUTH_URL=http://localhost:5000
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
GEMINI_API_KEY=
```

**Production (Render):**

```env
NODE_ENV=production
PORT=5000
MONGODB_URI=your_mongodb_connection_string
MONGODB_DB_NAME=pixelmart
CLIENT_URL=https://pixelmart-client-flax.vercel.app
ALLOWED_ORIGINS=https://pixelmart-client-flax.vercel.app
BETTER_AUTH_SECRET=your-64-char-random-secret
BETTER_AUTH_URL=https://pixelmart-server-2.onrender.com
GOOGLE_CLIENT_ID=your_google_oauth_client_id
GOOGLE_CLIENT_SECRET=your_google_oauth_client_secret
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
GEMINI_API_KEY=your_gemini_api_key
```

> **Google OAuth Redirect URI (Google Cloud Console):**  
> - Production: `https://pixelmart-server-2.onrender.com/api/auth/callback/google`  
> - Local: `http://localhost:5000/api/auth/callback/google`

## Getting Started

```bash
npm install
npm run dev
```

Seed default marketplace categories:

```bash
npx tsx src/scripts/seedCategories.ts
```

Useful scripts:
- `npm run dev` — Start development server on `http://localhost:5000`
- `npm run typecheck` — Run TypeScript type checking
- `npm run build` — Compile TypeScript to `dist/`
- `npm run start` — Run compiled production server
