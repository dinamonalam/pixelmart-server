# PixelMart — Server

Modular Express + TypeScript + MongoDB REST API for PixelMart, a multi-vendor digital product marketplace.

## Live URLs

- **Backend API:** https://pixelmart-server-2.onrender.com
- **Frontend:** https://pixelmart-client-flax.vercel.app
- **Client Repo:** https://github.com/dinamonalam/pixelmart-client

> Hosted on Render's free tier, so the first request may take 30–60 seconds.

## Key Features

- 6 MongoDB collections: `users`, `products`, `categories`, `orders`, `reviews`, `sellerApplications`
- Better Auth + role-based middleware (`verifyToken`, `verifyAdmin`, `verifySeller`, `verifyBuyer`)
- Backend search, filters, sorting, and pagination
- Aggregation pipelines for Buyer, Seller, and Admin dashboards
- Stripe Checkout with webhook verification
- Private downloads for paid buyers only
- Gemini AI product recommendations (`/api/ai/recommendations`)
- Seller applications, verified reviews, and admin moderation

## Auth Verification

Express verifies the Better Auth session on every protected request and reads the user's role and account status from MongoDB — never from client input. Missing or expired sessions return `401`; wrong role or blocked users return `403`. Details: [`docs/AUTH_VERIFICATION.md`](./docs/AUTH_VERIFICATION.md)

## Database Indexes

Defined in [`src/config/indexes.ts`](./src/config/indexes.ts) and ensured automatically on startup:

- **`users`:** unique sparse `email`, `(role, status)`, `createdAt` desc
- **`categories`:** unique `slug`, `(isActive, order)`
- **`products`:** weighted text index (`name`, `tags`, `shortDescription`, `description`), unique `slug`, `(status, category, price)`, `(status, totalSales)`, `(status, createdAt)`, `(status, rating)`, `(status, fileType)`, `(sellerId, status, createdAt)`
- **`orders`:** unique `orderNumber`, `(buyerId, createdAt)`, `buyerEmail`, `(paymentStatus, createdAt)`, sparse `payment.transactionId`, sparse `payment.stripeSessionId`, `(items.sellerId, paymentStatus, createdAt)`, `(items.productId, buyerId, paymentStatus)`
- **`reviews`:** unique `(productId, buyerId)`, `(productId, isRemoved, createdAt)`, `(buyerId, createdAt)`, `(sellerId, rating)`
- **`sellerApplications`:** unique `userId`, `(status, createdAt)`

## npm Packages

`express`, `mongodb`, `better-auth`, `stripe`, `multer`, `zod`, `cors`, `helmet`, `morgan`, `dotenv`, `typescript`, `tsx`, `@types/node`, `@types/express`, `@types/cors`, `@types/morgan`, `@types/multer`

## Getting Started

```bash
npm install
cp .env.example .env
npm run dev
```

## Environment Variables

```env
NODE_ENV=
PORT=
MONGODB_URI=
MONGODB_DB_NAME=
CLIENT_URL=
ALLOWED_ORIGINS=
BETTER_AUTH_SECRET=
BETTER_AUTH_URL=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
GEMINI_API_KEY=
```
