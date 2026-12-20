import crypto from "crypto";
import fs from "fs";
import path from "path";
import multer from "multer";
import { AppError } from "../middlewares/errorHandler.js";

// Stored OUTSIDE any public static folder so digital assets are never publicly accessible
export const PRIVATE_UPLOAD_DIR = path.resolve(process.cwd(), "private-uploads");

if (!fs.existsSync(PRIVATE_UPLOAD_DIR)) {
  fs.mkdirSync(PRIVATE_UPLOAD_DIR, { recursive: true });
}

export const ALLOWED_EXTENSIONS = [
  ".zip",
  ".rar",
  ".tar",
  ".gz",
  ".fig",
  ".sketch",
  ".psd",
  ".ai",
  ".pdf",
  ".pptx",
  ".key",
  ".svg",
  ".eps",
  ".json",
];

export const MAX_ASSET_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(PRIVATE_UPLOAD_DIR, { recursive: true });
    cb(null, PRIVATE_UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.includes(ext) ? ext : ".bin";
    const storageKey = `pm_${Date.now()}_${crypto.randomBytes(12).toString("hex")}${safeExt}`;
    cb(null, storageKey);
  },
});

export const uploadDigitalAsset = multer({
  storage,
  limits: {
    fileSize: MAX_ASSET_SIZE_BYTES,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return cb(
        new AppError(
          `File type "${ext || "unknown"}" is not permitted. Allowed: ${ALLOWED_EXTENSIONS.join(", ")}`,
          400
        )
      );
    }
    cb(null, true);
  },
});

/**
 * Resolves a stored private storageKey safely (prevents path traversal attacks).
 */
export function resolvePrivateAssetPath(storageKey: string): string {
  const safeBaseName = path.basename(storageKey);
  const fullPath = path.resolve(PRIVATE_UPLOAD_DIR, safeBaseName);
  if (!fullPath.startsWith(PRIVATE_UPLOAD_DIR)) {
    throw new AppError("Invalid storage key.", 400);
  }
  return fullPath;
}

export function deletePrivateAsset(storageKey?: string): void {
  if (!storageKey) return;
  try {
    const filePath = resolvePrivateAssetPath(storageKey);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Do not fail request if physical file was already removed
  }
}
