import multer from "multer";
import { AppError } from "../../lib/app-error";

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** A private paper (domain/files/private-files.service.ts): one photo or PDF, held in memory. The content type here is
 * the browser's claim — the service reads the bytes themselves before anything is kept. */
export const privateFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 4 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype) && file.mimetype !== "application/pdf") {
      cb(AppError.badRequest("Upload a photo (JPEG, PNG or WebP) or a PDF"));
      return;
    }
    cb(null, true);
  },
});

export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(AppError.badRequest("Only JPEG, PNG, or WebP images are allowed"));
      return;
    }
    cb(null, true);
  },
});
