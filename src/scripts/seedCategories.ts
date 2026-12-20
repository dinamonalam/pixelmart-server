import { closeDatabase, connectDatabase } from "../config/db.js";
import { COLLECTIONS } from "../config/db.js";

const DEFAULT_CATEGORIES = [
  {
    name: "Website Templates",
    slug: "website-templates",
    description: "Responsive landing pages, SaaS websites, and portfolio templates.",
    icon: "Monitor",
    order: 1,
    isActive: true,
  },
  {
    name: "UI Kits",
    slug: "ui-kits",
    description: "Design systems, Figma components, and mobile/web UI libraries.",
    icon: "LayoutGrid",
    order: 2,
    isActive: true,
  },
  {
    name: "Source Code",
    slug: "source-code",
    description: "Production-ready Next.js, React, Node.js, and full-stack packages.",
    icon: "Code2",
    order: 3,
    isActive: true,
  },
  {
    name: "Graphics & Illustrations",
    slug: "graphics-illustrations",
    description: "Vector illustrations, icons, mockups, and 3D creative packs.",
    icon: "Image",
    order: 4,
    isActive: true,
  },
  {
    name: "E-Books",
    slug: "e-books",
    description: "Design guides, engineering handbooks, and creator playbooks.",
    icon: "BookOpen",
    order: 5,
    isActive: true,
  },
  {
    name: "Presentation Templates",
    slug: "presentation-templates",
    description: "Pitch decks, Keynote, PowerPoint, and Google Slides systems.",
    icon: "Presentation",
    order: 6,
    isActive: true,
  },
  {
    name: "Fonts & Typography",
    slug: "fonts-typography",
    description: "Display serifs, modern sans-serifs, and complete type kits.",
    icon: "Type",
    order: 7,
    isActive: true,
  },
];

async function run() {
  const db = await connectDatabase();
  const col = db.collection(COLLECTIONS.CATEGORIES);
  const now = new Date();

  for (const cat of DEFAULT_CATEGORIES) {
    await col.updateOne(
      { slug: cat.slug },
      {
        $setOnInsert: { ...cat, createdAt: now },
        $set: { updatedAt: now },
      },
      { upsert: true }
    );
  }

  console.log(`Seeded ${DEFAULT_CATEGORIES.length} PixelMart categories.`);
  await closeDatabase();
}

void run();
