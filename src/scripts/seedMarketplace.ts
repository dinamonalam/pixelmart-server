import fs from "fs";
import path from "path";
import { ObjectId } from "mongodb";
import { initAuth } from "../config/auth.js";
import { COLLECTIONS, closeDatabase, connectDatabase } from "../config/db.js";
import { calculateCommissionSplit } from "../services/order.service.js";
import { PRIVATE_UPLOAD_DIR } from "../services/storage.service.js";

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || "Demo@Pixel2026";

interface SeedUserInput {
  name: string;
  email: string;
  role: "buyer" | "seller";
  image: string;
  bio: string;
  phone: string;
  isVerifiedSeller: boolean;
}

const DEMO_USERS: SeedUserInput[] = [
  {
    name: "Maya Lin Studio",
    email: "maya.studio@pixelmart.com",
    role: "seller",
    image:
      "https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=400&q=80",
    bio: "Independent UI/UX systems designer crafting accessible Figma kits, editorial web templates, and pitch decks.",
    phone: "+1 415-555-0192",
    isVerifiedSeller: true,
  },
  {
    name: "Rafi Ahmed Labs",
    email: "rafi.codes@pixelmart.com",
    role: "seller",
    image:
      "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=400&q=80",
    bio: "Full-stack engineer shipping production Next.js, TypeScript, and Express boilerplate packs for startups.",
    phone: "+880 1711-000112",
    isVerifiedSeller: true,
  },
  {
    name: "Sara Rahman",
    email: "sara.buyer@pixelmart.com",
    role: "buyer",
    image:
      "https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=400&q=80",
    bio: "Product manager and indie maker collecting high-craft templates and starter kits.",
    phone: "+880 1811-000224",
    isVerifiedSeller: false,
  },
];

interface SeedProductDef {
  slug: string;
  name: string;
  category: string;
  categoryName: string;
  shortDescription: string;
  description: string;
  thumbnail: string;
  previewImages: string[];
  price: number;
  discountPrice: number | null;
  tags: string[];
  fileType: string;
  fileSize: string;
  sellerEmail: string;
  status: "approved" | "pending";
  daysAgo: number;
}

const DEMO_PRODUCTS: SeedProductDef[] = [
  {
    slug: "verdant-saas-nextjs-template",
    name: "Verdant SaaS Landing & Docs Template",
    category: "website-templates",
    categoryName: "Website Templates",
    shortDescription:
      "Conversion-ready Next.js 15 SaaS website with pricing, changelog, blog, and crisp responsive sections.",
    description:
      "Verdant is a complete multi-page website template built with Next.js App Router, TypeScript, and Tailwind CSS. Includes hero layouts, interactive pricing toggles, customer testimonial grids, documentation pages, and SEO metadata ready for launch.",
    thumbnail:
      "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1200&q=80",
    previewImages: [
      "https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1200&q=80",
    ],
    price: 49,
    discountPrice: 39,
    tags: ["nextjs", "saas", "landing-page", "template", "tailwind"],
    fileType: "ZIP",
    fileSize: "18.4 MB",
    sellerEmail: "rafi.codes@pixelmart.com",
    status: "approved",
    daysAgo: 82,
  },
  {
    slug: "aurora-fintech-figma-ui-kit",
    name: "Aurora Fintech Mobile UI Kit (Figma)",
    category: "ui-kits",
    categoryName: "UI Kits",
    shortDescription:
      "140+ responsive mobile banking, wallet, analytics, and onboarding screens with Figma variables.",
    description:
      "Design modern banking and personal finance apps in hours. Aurora includes Auto Layout v5 components, light and dark theme tokens, card management flows, transaction timelines, and interactive prototype links ready for developer handoff.",
    thumbnail:
      "https://images.unsplash.com/photo-1561070791-2526d30994b5?auto=format&fit=crop&w=1200&q=80",
    previewImages: [
      "https://images.unsplash.com/photo-1558655146-9f40138edfeb?auto=format&fit=crop&w=1200&q=80",
    ],
    price: 59,
    discountPrice: 44,
    tags: ["figma", "ui-kit", "fintech", "mobile", "design-system"],
    fileType: "FIG",
    fileSize: "42.1 MB",
    sellerEmail: "maya.studio@pixelmart.com",
    status: "approved",
    daysAgo: 70,
  },
  {
    slug: "nexus-express-mongo-starter",
    name: "Nexus Full-Stack Express & MongoDB Starter",
    category: "source-code",
    categoryName: "Source Code",
    shortDescription:
      "Production TypeScript REST API starter with auth, RBAC middleware, Zod validation, and Docker setup.",
    description:
      "Skip weeks of backend boilerplate. Nexus comes with modular Express routes, strict Zod request validation, MongoDB aggregation helpers, rate limiting, structured error handling, health checks, and clean deployment docs.",
    thumbnail:
      "https://images.unsplash.com/photo-1555066931-4365d14bab8c?auto=format&fit=crop&w=1200&q=80",
    previewImages: [
      "https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=1200&q=80",
    ],
    price: 69,
    discountPrice: null,
    tags: ["nodejs", "express", "mongodb", "typescript", "source-code"],
    fileType: "ZIP",
    fileSize: "12.6 MB",
    sellerEmail: "rafi.codes@pixelmart.com",
    status: "approved",
    daysAgo: 61,
  },
  {
    slug: "botanical-vector-illustration-pack",
    name: "Editorial Botanical Vector Illustration Pack",
    category: "graphics-illustrations",
    categoryName: "Graphics & Illustrations",
    shortDescription:
      "85 handcrafted SVG, AI, and high-res PNG editorial illustrations for brands, blogs, and packaging.",
    description:
      "Warm, modern organic illustrations drawn with balanced line weight and harmonious palettes. Fully scalable vector paths make recoloring effortless in Illustrator, Figma, or directly inside CSS/SVG components.",
    thumbnail:
      "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=1200&q=80",
    previewImages: [
      "https://images.unsplash.com/photo-1634017839464-5c339ebe3cb4?auto=format&fit=crop&w=1200&q=80",
    ],
    price: 29,
    discountPrice: 19,
    tags: ["illustration", "svg", "vector", "branding", "graphics"],
    fileType: "SVG",
    fileSize: "27.8 MB",
    sellerEmail: "maya.studio@pixelmart.com",
    status: "approved",
    daysAgo: 48,
  },
  {
    slug: "design-systems-handbook-ebook",
    name: "The Practical Design Systems Handbook",
    category: "e-books",
    categoryName: "E-Books",
    shortDescription:
      "180-page illustrated PDF playbook covering design tokens, component APIs, accessibility, and governance.",
    description:
      "Written for product designers and frontend engineers building scalable multi-product interfaces. Includes real-world token naming matrices, WCAG contrast checklists, Figma-to-React handoff guides, and printable workshop templates.",
    thumbnail:
      "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=1200&q=80",
    previewImages: [],
    price: 24,
    discountPrice: null,
    tags: ["e-book", "design-system", "pdf", "handbook", "ux"],
    fileType: "PDF",
    fileSize: "15.2 MB",
    sellerEmail: "maya.studio@pixelmart.com",
    status: "approved",
    daysAgo: 35,
  },
  {
    slug: "series-a-pitch-deck-pptx",
    name: "Meridian Series A Pitch Deck System",
    category: "presentation-templates",
    categoryName: "Presentation Templates",
    shortDescription:
      "65 investor-ready PowerPoint & Keynote slides with editable charts, timelines, and financial tables.",
    description:
      "Craft a sharp fundraising story with clean typography and executive visual hierarchy. Includes problem/solution layouts, TAM/SAM/SOM diagrams, unit economics tables, cohort charts, and team spotlight slides.",
    thumbnail:
      "https://images.unsplash.com/photo-1557804506-669a67965ba0?auto=format&fit=crop&w=1200&q=80",
    previewImages: [],
    price: 34,
    discountPrice: 25,
    tags: ["pitch-deck", "presentation", "pptx", "startup", "slides"],
    fileType: "PPTX",
    fileSize: "31.0 MB",
    sellerEmail: "maya.studio@pixelmart.com",
    status: "approved",
    daysAgo: 26,
  },
  {
    slug: "atelier-editorial-serif-typeface",
    name: "Atelier Editorial Serif Font Family",
    category: "fonts-typography",
    categoryName: "Fonts & Typography",
    shortDescription:
      "6 weights with italics, ligatures, and webfont WOFF2 files suited for magazines and luxury brands.",
    description:
      "Atelier pairs classical high-contrast proportions with sharp modern terminals designed for crisp legibility on Retina displays and editorial print. Includes OTF, TTF, WOFF, and WOFF2 formats with extended Latin support.",
    thumbnail:
      "https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?auto=format&fit=crop&w=1200&q=80",
    previewImages: [],
    price: 38,
    discountPrice: null,
    tags: ["font", "serif", "typography", "branding", "woff2"],
    fileType: "ZIP",
    fileSize: "9.4 MB",
    sellerEmail: "maya.studio@pixelmart.com",
    status: "approved",
    daysAgo: 18,
  },
  {
    slug: "pulse-analytics-dashboard-ui",
    name: "Pulse Admin Analytics Dashboard Kit",
    category: "ui-kits",
    categoryName: "UI Kits",
    shortDescription:
      "React + Recharts inspired admin layout kit with KPI cards, data tables, and responsive sidebars.",
    description:
      "Build SaaS analytics consoles rapidly with 40+ modular UI blocks including revenue charts, cohort heatmaps, filterable tables, dark mode tokens, and mobile drawer navigation designed in Figma and PSD.",
    thumbnail:
      "https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&q=80",
    previewImages: [],
    price: 45,
    discountPrice: 32,
    tags: ["dashboard", "analytics", "ui-kit", "admin", "psd"],
    fileType: "PSD",
    fileSize: "36.5 MB",
    sellerEmail: "rafi.codes@pixelmart.com",
    status: "approved",
    daysAgo: 12,
  },
  {
    slug: "portfolio-minimal-creative-site",
    name: "Monolith Creative Portfolio Template",
    category: "website-templates",
    categoryName: "Website Templates",
    shortDescription:
      "Minimal case-study portfolio for agencies, designers, and engineers with smooth page transitions.",
    description:
      "Showcase work with editorial spacing, full-bleed project galleries, filterable disciplines, and an integrated contact form. Built for fast Lighthouse scores and effortless customization.",
    thumbnail:
      "https://images.unsplash.com/photo-1507238691740-187a5b1d37b8?auto=format&fit=crop&w=1200&q=80",
    previewImages: [],
    price: 29,
    discountPrice: null,
    tags: ["portfolio", "website", "template", "minimal", "agency"],
    fileType: "ZIP",
    fileSize: "14.2 MB",
    sellerEmail: "rafi.codes@pixelmart.com",
    status: "approved",
    daysAgo: 5,
  },
  {
    slug: "ecommerce-checkout-flow-pending",
    name: "HyperCart Checkout Micro-Interaction Kit",
    category: "source-code",
    categoryName: "Source Code",
    shortDescription:
      "Accessible React + Framer Motion cart drawer, coupon input, and order summary components.",
    description:
      "Drop-in e-commerce checkout primitives with keyboard navigation, animated cart updates, discount validation states, and mobile-first sticky order summaries.",
    thumbnail:
      "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=1200&q=80",
    previewImages: [],
    price: 27,
    discountPrice: null,
    tags: ["ecommerce", "react", "checkout", "framer-motion"],
    fileType: "ZIP",
    fileSize: "6.1 MB",
    sellerEmail: "rafi.codes@pixelmart.com",
    status: "pending",
    daysAgo: 1,
  },
];

function ensureSampleAssetFile(storageKey: string, title: string): void {
  fs.mkdirSync(PRIVATE_UPLOAD_DIR, { recursive: true });
  const filePath = path.join(PRIVATE_UPLOAD_DIR, storageKey);
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(
      filePath,
      `PixelMart Sample Digital Asset\nProduct: ${title}\nGenerated for local testing and demo downloads.\n`,
      "utf8"
    );
  }
}

async function run() {
  const db = await connectDatabase();
  const auth = initAuth(db);

  const usersCol = db.collection(COLLECTIONS.USERS);
  const productsCol = db.collection(COLLECTIONS.PRODUCTS);
  const ordersCol = db.collection(COLLECTIONS.ORDERS);
  const reviewsCol = db.collection(COLLECTIONS.REVIEWS);

  // 1. Ensure demo users exist via Better Auth (proper password hashes)
  const userByEmail = new Map<
    string,
    { id: string; name: string; email: string; image: string | null }
  >();

  for (const u of DEMO_USERS) {
    let existing = await usersCol.findOne({ email: u.email });
    if (!existing) {
      await auth.api.signUpEmail({
        body: {
          name: u.name,
          email: u.email,
          password: DEMO_PASSWORD,
          image: u.image,
        },
      });
      existing = await usersCol.findOne({ email: u.email });
    }
    if (!existing) {
      throw new Error(`Failed to create demo user: ${u.email}`);
    }
    await usersCol.updateOne(
      { _id: existing._id },
      {
        $set: {
          role: u.role,
          status: "active",
          image: u.image,
          bio: u.bio,
          phone: u.phone,
          isVerifiedSeller: u.isVerifiedSeller,
          updatedAt: new Date(),
        },
      }
    );
    userByEmail.set(u.email, {
      id: (existing.id as string) || String(existing._id),
      name: u.name,
      email: u.email,
      image: u.image,
    });
  }

  const buyer = userByEmail.get("sara.buyer@pixelmart.com")!;

  // 2. Upsert products
  const productBySlug = new Map<string, Record<string, unknown>>();
  for (const def of DEMO_PRODUCTS) {
    const seller = userByEmail.get(def.sellerEmail)!;
    const storageKey = `pm_seed_${def.slug}.txt`;
    ensureSampleAssetFile(storageKey, def.name);

    const createdAt = new Date(Date.now() - def.daysAgo * 24 * 60 * 60 * 1000);
    await productsCol.updateOne(
      { slug: def.slug },
      {
        $setOnInsert: {
          name: def.name,
          slug: def.slug,
          category: def.category,
          categoryName: def.categoryName,
          shortDescription: def.shortDescription,
          description: def.description,
          thumbnail: def.thumbnail,
          previewImages: def.previewImages,
          price: def.price,
          discountPrice: def.discountPrice,
          tags: def.tags,
          fileType: def.fileType,
          fileSize: def.fileSize,
          storageKey,
          originalFileName: `${def.slug}-demo.txt`,
          sellerId: seller.id,
          sellerName: seller.name,
          sellerImage: seller.image,
          sellerVerified: true,
          status: def.status,
          rejectionReason: "",
          rating: 0,
          reviewCount: 0,
          totalSales: 0,
          updates: [
            { version: "1.0", note: "Initial curated marketplace release.", date: createdAt },
          ],
          createdAt,
          updatedAt: createdAt,
        },
      },
      { upsert: true }
    );

    const doc = await productsCol.findOne({ slug: def.slug });
    if (doc) productBySlug.set(def.slug, doc as Record<string, unknown>);
  }

  // 3. Seed historical paid orders (idempotent by orderNumber)
  const orderSpecs: Array<{
    orderNumber: string;
    slugs: string[];
    daysAgo: number;
    paymentStatus: "paid" | "pending";
  }> = [
    { orderNumber: "PM-SEED-0001", slugs: ["verdant-saas-nextjs-template"], daysAgo: 75, paymentStatus: "paid" },
    { orderNumber: "PM-SEED-0002", slugs: ["aurora-fintech-figma-ui-kit"], daysAgo: 62, paymentStatus: "paid" },
    { orderNumber: "PM-SEED-0003", slugs: ["nexus-express-mongo-starter"], daysAgo: 50, paymentStatus: "paid" },
    { orderNumber: "PM-SEED-0004", slugs: ["botanical-vector-illustration-pack", "design-systems-handbook-ebook"], daysAgo: 32, paymentStatus: "paid" },
    { orderNumber: "PM-SEED-0005", slugs: ["series-a-pitch-deck-pptx"], daysAgo: 21, paymentStatus: "paid" },
    { orderNumber: "PM-SEED-0006", slugs: ["pulse-analytics-dashboard-ui"], daysAgo: 10, paymentStatus: "paid" },
    { orderNumber: "PM-SEED-0007", slugs: ["verdant-saas-nextjs-template", "atelier-editorial-serif-typeface"], daysAgo: 4, paymentStatus: "paid" },
    { orderNumber: "PM-SEED-0008", slugs: ["portfolio-minimal-creative-site"], daysAgo: 1, paymentStatus: "pending" },
  ];

  const paidOrderIdBySlug = new Map<string, string>();
  const salesCountBySlug = new Map<string, number>();

  for (const spec of orderSpecs) {
    const existingOrder = await ordersCol.findOne({ orderNumber: spec.orderNumber });
    const orderDate = new Date(Date.now() - spec.daysAgo * 24 * 60 * 60 * 1000);

    if (!existingOrder) {
      let subtotal = 0;
      let productDiscount = 0;
      const items = spec.slugs.map((slug) => {
        const p = productBySlug.get(slug)!;
        const regularPrice = Number(p.price || 0);
        const disc =
          p.discountPrice !== null &&
          p.discountPrice !== undefined &&
          Number(p.discountPrice) < regularPrice
            ? Number(p.discountPrice)
            : regularPrice;
        subtotal += regularPrice;
        productDiscount += regularPrice - disc;
        const split = calculateCommissionSplit(disc);
        return {
          productId: String(p._id),
          productSlug: String(p.slug),
          productName: String(p.name),
          thumbnail: String(p.thumbnail),
          category: String(p.category),
          fileType: String(p.fileType),
          fileSize: String(p.fileSize),
          originalFileName: String(p.originalFileName || `${slug}.txt`),
          sellerId: String(p.sellerId),
          sellerName: String(p.sellerName),
          quantity: 1,
          unitPrice: disc,
          regularPrice,
          grossSale: split.grossSale,
          commission: split.commission,
          netEarnings: split.netEarnings,
          downloadCount: spec.paymentStatus === "paid" ? 1 : 0,
          lastDownloadedAt: spec.paymentStatus === "paid" ? orderDate : null,
        };
      });

      const totalAmount = Number((subtotal - productDiscount).toFixed(2));
      const inserted = await ordersCol.insertOne({
        orderNumber: spec.orderNumber,
        buyerId: buyer.id,
        buyerName: buyer.name,
        buyerEmail: buyer.email,
        items,
        subtotal: Number(subtotal.toFixed(2)),
        productDiscount: Number(productDiscount.toFixed(2)),
        couponCode: null,
        couponDiscount: 0,
        discountAmount: Number(productDiscount.toFixed(2)),
        totalAmount,
        currency: "USD",
        paymentStatus: spec.paymentStatus,
        orderStatus: spec.paymentStatus === "paid" ? "completed" : "pending",
        payment: {
          gateway: "stripe",
          status: spec.paymentStatus,
          transactionId:
            spec.paymentStatus === "paid" ? `pi_seed_${spec.orderNumber}` : null,
          stripeSessionId: `cs_seed_${spec.orderNumber}`,
          rawStatus: spec.paymentStatus,
          validatedAt: spec.paymentStatus === "paid" ? orderDate : null,
        },
        ...(spec.paymentStatus === "paid" ? { paidAt: orderDate } : {}),
        createdAt: orderDate,
        updatedAt: orderDate,
      });

      if (spec.paymentStatus === "paid") {
        for (const slug of spec.slugs) {
          paidOrderIdBySlug.set(slug, String(inserted.insertedId));
        }
      }
    } else if (spec.paymentStatus === "paid") {
      for (const slug of spec.slugs) {
        paidOrderIdBySlug.set(slug, String(existingOrder._id));
      }
    }

    if (spec.paymentStatus === "paid") {
      for (const slug of spec.slugs) {
        salesCountBySlug.set(slug, (salesCountBySlug.get(slug) || 0) + 1);
      }
    }
  }

  // Sync product totalSales from seeded paid orders (only bump if currently lower)
  for (const [slug, count] of salesCountBySlug.entries()) {
    const p = productBySlug.get(slug);
    if (p && Number(p.totalSales || 0) < count) {
      await productsCol.updateOne(
        { _id: p._id as ObjectId },
        { $set: { totalSales: count, updatedAt: new Date() } }
      );
    }
  }

  // 4. Seed 6 genuine reviews linked to paid orders
  const reviewSpecs = [
    {
      slug: "verdant-saas-nextjs-template",
      rating: 5,
      comment:
        "Cleanest Next.js SaaS template I have used this year. Responsive sections and documentation saved our launch week.",
      daysAgo: 60,
    },
    {
      slug: "aurora-fintech-figma-ui-kit",
      rating: 5,
      comment:
        "Auto Layout and color variables are structured brilliantly. Handing screens off to engineering was effortless.",
      daysAgo: 45,
    },
    {
      slug: "nexus-express-mongo-starter",
      rating: 5,
      comment:
        "Solid RBAC middleware and Zod validation right out of the box. Saved us days of initial backend setup.",
      daysAgo: 38,
    },
    {
      slug: "botanical-vector-illustration-pack",
      rating: 4,
      comment:
        "Gorgeous editorial aesthetic and crisp SVG curves. Easily recolored everything to match our brand tokens.",
      daysAgo: 25,
    },
    {
      slug: "series-a-pitch-deck-pptx",
      rating: 5,
      comment:
        "Our investors loved the clarity of the metrics slides and timelines. Worth every dollar.",
      daysAgo: 15,
    },
    {
      slug: "pulse-analytics-dashboard-ui",
      rating: 5,
      comment:
        "Balanced density and crisp typography. Every chart and table card looks cohesive out of the box.",
      daysAgo: 6,
    },
  ];

  for (const r of reviewSpecs) {
    const p = productBySlug.get(r.slug);
    const orderId = paidOrderIdBySlug.get(r.slug);
    if (!p || !orderId) continue;

    const productId = String(p._id);
    const reviewDate = new Date(Date.now() - r.daysAgo * 24 * 60 * 60 * 1000);

    await reviewsCol.updateOne(
      { productId, buyerId: buyer.id },
      {
        $setOnInsert: {
          productId,
          productName: String(p.name),
          productSlug: String(p.slug),
          productThumbnail: String(p.thumbnail),
          sellerId: String(p.sellerId),
          buyerId: buyer.id,
          buyerName: buyer.name,
          buyerImage: buyer.image,
          orderId,
          rating: r.rating,
          comment: r.comment,
          isRemoved: false,
          moderationReason: "",
          createdAt: reviewDate,
          updatedAt: reviewDate,
        },
      },
      { upsert: true }
    );

    const stats = await reviewsCol
      .aggregate([
        { $match: { productId, isRemoved: { $ne: true } } },
        {
          $group: {
            _id: "$productId",
            avgRating: { $avg: "$rating" },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray();

    await productsCol.updateOne(
      { _id: p._id as ObjectId },
      {
        $set: {
          rating: stats[0]?.avgRating
            ? Number(Number(stats[0].avgRating).toFixed(2))
            : 0,
          reviewCount: Number(stats[0]?.count || 0),
        },
      }
    );
  }

  console.log(
    `Seeded PixelMart demo marketplace: ${DEMO_USERS.length} users, ${DEMO_PRODUCTS.length} products (9 approved, 1 pending), ${orderSpecs.length} orders, ${reviewSpecs.length} reviews.`
  );
  await closeDatabase();
}

void run().catch((err) => {
  console.error("Seed error:", err);
  process.exit(1);
});
