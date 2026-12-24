import { Request, Response } from "express";
import { z } from "zod";
import { COLLECTIONS, getCollection } from "../config/db.js";
import { env } from "../config/env.js";
import { AppError } from "../middlewares/errorHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const recommendSchema = z.object({
  query: z
    .string()
    .trim()
    .min(3, "Please describe what you're looking for (at least 3 characters).")
    .max(300, "Query is too long (max 300 characters)."),
});

interface CatalogItem {
  _id: unknown;
  name: string;
  slug: string;
  category: string;
  categoryName?: string;
  shortDescription: string;
  thumbnail: string;
  price: number;
  discountPrice?: number | null;
  tags?: string[];
  fileType?: string;
  fileSize?: string;
  rating?: number;
  reviewCount?: number;
  totalSales?: number;
  sellerName?: string;
}

/**
 * Fallback deterministic keyword scoring when GEMINI_API_KEY is not configured or rate-limited.
 */
function scoreProductsLocally(query: string, catalog: CatalogItem[]) {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);

  const scored = catalog.map((p) => {
    const haystack = [
      p.name,
      p.categoryName || p.category,
      p.shortDescription,
      ...(p.tags || []),
      p.fileType || "",
    ]
      .join(" ")
      .toLowerCase();

    let score = 0;
    for (const token of tokens) {
      if (p.name.toLowerCase().includes(token)) score += 5;
      else if ((p.tags || []).some((t) => t.toLowerCase().includes(token))) score += 4;
      else if (haystack.includes(token)) score += 2;
    }
    score += Number(p.totalSales || 0) * 0.05 + Number(p.rating || 0) * 0.2;
    return { product: p, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 4).map((s) => ({
    id: String(s.product._id),
    reason: "Matches your project requirements and marketplace popularity.",
  }));
}

/**
 * POST /api/ai/recommendations (Public)
 * Uses Gemini API via backend environment variable GEMINI_API_KEY to recommend
 * approved PixelMart digital products grounded strictly in real MongoDB catalog records.
 */
export const getAiRecommendations = asyncHandler(
  async (req: Request, res: Response) => {
    const { query } = recommendSchema.parse(req.body);

    const productsCol = getCollection(COLLECTIONS.PRODUCTS);
    const catalog = (await productsCol
      .find(
        { status: "approved" },
        {
          projection: {
            name: 1,
            slug: 1,
            category: 1,
            categoryName: 1,
            shortDescription: 1,
            thumbnail: 1,
            price: 1,
            discountPrice: 1,
            tags: 1,
            fileType: 1,
            fileSize: 1,
            rating: 1,
            reviewCount: 1,
            totalSales: 1,
            sellerName: 1,
          },
        }
      )
      .sort({ totalSales: -1, rating: -1, createdAt: -1 })
      .limit(40)
      .toArray()) as CatalogItem[];

    if (catalog.length === 0) {
      return sendSuccess(res, {
        message: "No approved products are available to recommend yet.",
        data: {
          summary:
            "Our marketplace catalog is currently empty. Check back soon once creators publish approved digital assets!",
          provider: "catalog-empty",
          recommendations: [],
        },
      });
    }

    const catalogById = new Map<string, CatalogItem>();
    const compactCatalog = catalog.map((item) => {
      const id = String(item._id);
      catalogById.set(id, item);
      return {
        id,
        name: item.name,
        category: item.categoryName || item.category,
        price: item.discountPrice ?? item.price,
        fileType: item.fileType,
        tags: item.tags || [],
        shortDescription: item.shortDescription,
        rating: item.rating || 0,
        totalSales: item.totalSales || 0,
      };
    });

    // If no Gemini key is configured, return smart keyword-ranked recommendations transparently
    if (!env.GEMINI_API_KEY) {
      const ranked = scoreProductsLocally(query, catalog);
      const recommendations = ranked
        .map((r) => {
          const p = catalogById.get(r.id);
          return p ? { ...p, _id: r.id, aiReason: r.reason } : null;
        })
        .filter(Boolean);

      return sendSuccess(res, {
        message: "Recommendations generated using smart catalog matching.",
        data: {
          summary:
            "Showing best-matching assets from the PixelMart catalog. Add GEMINI_API_KEY in server/.env to enable Gemini AI reasoning.",
          provider: "keyword-fallback",
          recommendations,
        },
      });
    }

    try {
      const prompt = [
        "You are PixelMart's AI digital product advisor.",
        `User request: "${query}"`,
        "Available approved products (JSON):",
        JSON.stringify(compactCatalog),
        "Return ONLY valid JSON with shape:",
        '{"summary":"One helpful sentence tailored to the user request.","picks":[{"id":"exact product id","reason":"Short 1-sentence reason why this fits."}]}',
        "Pick between 1 and 4 most relevant product IDs from the provided list ONLY. Do not invent products.",
      ].join("\n");

      const GEMINI_MODELS = [
        "gemini-flash-lite-latest",
        "gemini-3.5-flash-lite",
        "gemini-flash-latest",
      ];

      let rawText = "";
      let lastError = "";

      for (const model of GEMINI_MODELS) {
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          env.GEMINI_API_KEY
        )}`;

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12000);

        try {
          const aiRes = await fetch(geminiUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: 0.3,
                responseMimeType: "application/json",
              },
            }),
            signal: controller.signal,
          });

          if (!aiRes.ok) {
            const errText = await aiRes.text().catch(() => "");
            lastError = `${model} (${aiRes.status}): ${errText.slice(0, 200)}`;
            console.error("Gemini API error:", lastError);
            continue;
          }

          const aiJson = (await aiRes.json()) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string }> };
            }>;
          };

          const candidateText =
            aiJson.candidates?.[0]?.content?.parts?.[0]?.text || "";
          if (candidateText.trim()) {
            rawText = candidateText;
            break;
          }
          lastError = `${model}: empty response`;
        } catch (modelErr) {
          lastError = `${model}: ${
            modelErr instanceof Error ? modelErr.message : String(modelErr)
          }`;
          console.error("Gemini request error:", lastError);
        } finally {
          clearTimeout(timeoutId);
        }
      }

      if (!rawText) {
        throw new AppError(
          lastError || "AI service temporarily unavailable.",
          502
        );
      }

      const cleaned = rawText
        .replace(/^```json\s*/i, "")
        .replace(/```\s*$/i, "")
        .trim();
      const parsed = JSON.parse(cleaned) as {
        summary?: string;
        picks?: Array<{ id?: string; reason?: string }>;
      };

      const validPicks = (parsed.picks || [])
        .filter((pick) => pick.id && catalogById.has(pick.id))
        .slice(0, 4)
        .map((pick) => {
          const product = catalogById.get(pick.id as string)!;
          return {
            ...product,
            _id: String(product._id),
            aiReason: pick.reason || "Recommended based on your query.",
          };
        });

      if (validPicks.length === 0) {
        const ranked = scoreProductsLocally(query, catalog);
        return sendSuccess(res, {
          message: "Recommendations retrieved",
          data: {
            summary:
              parsed.summary ||
              "Here are the closest matches from our approved catalog.",
            provider: "gemini-fallback",
            recommendations: ranked
              .map((r) => {
                const p = catalogById.get(r.id);
                return p ? { ...p, _id: r.id, aiReason: r.reason } : null;
              })
              .filter(Boolean),
          },
        });
      }

      return sendSuccess(res, {
        message: "AI recommendations generated successfully",
        data: {
          summary:
            parsed.summary ||
            "Here are the top PixelMart products matched to your request.",
          provider: "gemini",
          recommendations: validPicks,
        },
      });
    } catch (err) {
      console.error("AI recommendation error:", err);
      const ranked = scoreProductsLocally(query, catalog);
      return sendSuccess(res, {
        message:
          "AI provider was temporarily unavailable, so we returned smart catalog matches.",
        data: {
          summary:
            "Gemini AI could not be reached right now — here are the closest matching approved assets from PixelMart.",
          provider: "keyword-fallback",
          recommendations: ranked
            .map((r) => {
              const p = catalogById.get(r.id);
              return p ? { ...p, _id: r.id, aiReason: r.reason } : null;
            })
            .filter(Boolean),
        },
      });
    }
  }
);
