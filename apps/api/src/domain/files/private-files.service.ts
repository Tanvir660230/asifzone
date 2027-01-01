import { createHash } from "node:crypto";
import sharp from "sharp";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { recordAudit } from "../../lib/audit";

/**
 * Private papers (human-use track F1, docs/project/ERP_HUMAN_AUDIT_2026-12-27.md): files that belong to a record and
 * must never be public — an employee's photo, ID card and contract, a cost's receipt. The bytes are kept in the database
 * (PrivateFileBlob), not under the public uploads folder: no address serves them, and they are in every backup of the
 * store. The caller checks who may act on the owning record; this module checks the file itself, re-encodes pictures
 * (which drops location and camera data and anything hidden in the file) and writes the audit trail.
 */

export type PrivateFileOwner = "EMPLOYEE" | "EXPENSE" | "PREPAID_COST" | "LANDED_COST";
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_FILES_PER_OWNER = 60;
/** The longest side a picture is kept at: an ID card stays readable, a phone photo stops being 8 MB. */
const PICTURE_SIDE = 2000;

export interface PrivateFileDto { id: string; kind: string; label: string | null; originalName: string; mimeType: string; sizeBytes: number; createdAt: string }
const META = { id: true, ownerType: true, ownerId: true, kind: true, label: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true } satisfies Prisma.PrivateFileSelect;
const dto = (f: { id: string; kind: string; label: string | null; originalName: string; mimeType: string; sizeBytes: number; createdAt: Date }): PrivateFileDto =>
  ({ id: f.id, kind: f.kind, label: f.label, originalName: f.originalName, mimeType: f.mimeType, sizeBytes: f.sizeBytes, createdAt: f.createdAt.toISOString() });

/** A name safe to show and to put in a header: no path, no control characters, at most 120 characters. */
const safeName = (name: string) => (name.replace(/^.*[\\/]/, "").replace(/[^\w .()\-\u0980-\u09FF]/g, "_").trim().slice(0, 120) || "file");

/** What the bytes really are — the browser's content type is only a claim. A picture is re-encoded to WebP; a PDF is
 * kept as it is (it is served as a download-safe document, never as a page). Anything else is refused. */
async function checked(buffer: Buffer): Promise<{ data: Buffer; mimeType: string; ext: string }> {
  if (!buffer.length) throw AppError.badRequest("The file is empty");
  if (buffer.length > MAX_BYTES) throw AppError.badRequest("The file is larger than 8 MB");
  if (buffer.subarray(0, 5).toString("latin1") === "%PDF-") return { data: buffer, mimeType: "application/pdf", ext: "pdf" };
  try {
    const meta = await sharp(buffer).metadata();
    if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) throw new Error("format");
    const data = await sharp(buffer).rotate().resize({ width: PICTURE_SIDE, height: PICTURE_SIDE, fit: "inside", withoutEnlargement: true }).webp({ quality: 86 }).toBuffer();
    return { data, mimeType: "image/webp", ext: "webp" };
  } catch {
    throw AppError.badRequest("Upload a photo (JPEG, PNG or WebP) or a PDF");
  }
}

export async function listPrivateFiles(ownerType: PrivateFileOwner, ownerId: string): Promise<PrivateFileDto[]> {
  const rows = await prisma.privateFile.findMany({ where: { ownerType, ownerId }, select: META, orderBy: { createdAt: "asc" } });
  return rows.map(dto);
}

/** Adds a paper to a record. `single`: the record keeps one paper of this kind — the new one takes the old one's place. */
export async function addPrivateFile(input: { ownerType: PrivateFileOwner; ownerId: string; kind: string; label?: string | null; originalName: string; buffer: Buffer; single?: boolean; adminId: string | null }): Promise<PrivateFileDto> {
  const file = await checked(input.buffer);
  const name = safeName(input.originalName).replace(/\.[A-Za-z0-9]{1,5}$/, "") + `.${file.ext}`;
  const row = await prisma.$transaction(async (tx) => {
    if (input.single) await tx.privateFile.deleteMany({ where: { ownerType: input.ownerType, ownerId: input.ownerId, kind: input.kind } });
    if ((await tx.privateFile.count({ where: { ownerType: input.ownerType, ownerId: input.ownerId } })) >= MAX_FILES_PER_OWNER) throw AppError.badRequest(`A record keeps at most ${MAX_FILES_PER_OWNER} papers — remove one first`);
    return tx.privateFile.create({
      data: {
        ownerType: input.ownerType, ownerId: input.ownerId, kind: input.kind, label: input.label?.trim() || null, originalName: name, mimeType: file.mimeType, sizeBytes: file.data.length,
        sha256: createHash("sha256").update(file.data).digest("hex"), uploadedByAdminId: input.adminId, blob: { create: { data: file.data } },
      },
      select: META,
    });
  });
  recordAudit({ adminId: input.adminId, action: "private_file.add", entityType: "PrivateFile", entityId: row.id, metadata: { ownerType: row.ownerType, ownerId: row.ownerId, kind: row.kind, sizeBytes: row.sizeBytes } });
  return dto(row);
}

/** The file's record without its bytes — for the caller to decide whether this admin may have it. */
export async function privateFileMeta(id: string) {
  const row = await prisma.privateFile.findUnique({ where: { id }, select: META });
  if (!row) throw AppError.notFound("That file doesn't exist");
  return row;
}

/** The bytes, for an admin the caller has already let through. A read is logged; `quiet` skips the log for a picture
 * that is part of the page itself (the employee's own photo), which would otherwise log every visit. */
export async function readPrivateFile(id: string, viewer: { adminId: string | null; ipAddress?: string | null; quiet?: boolean }) {
  const row = await prisma.privateFile.findUnique({ where: { id }, select: { ...META, blob: { select: { data: true } } } });
  if (!row?.blob) throw AppError.notFound("That file doesn't exist");
  if (!viewer.quiet) recordAudit({ adminId: viewer.adminId, action: "private_file.view", entityType: "PrivateFile", entityId: id, metadata: { ownerType: row.ownerType, ownerId: row.ownerId, kind: row.kind }, ipAddress: viewer.ipAddress ?? null });
  return { data: Buffer.from(row.blob.data), mimeType: row.mimeType, name: row.originalName, kind: row.kind };
}

export async function removePrivateFile(id: string, adminId: string | null) {
  const row = await privateFileMeta(id);
  await prisma.privateFile.delete({ where: { id } });
  recordAudit({ adminId, action: "private_file.remove", entityType: "PrivateFile", entityId: id, metadata: { ownerType: row.ownerType, ownerId: row.ownerId, kind: row.kind } });
  return { id };
}
