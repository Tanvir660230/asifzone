import { cropToFit, type ImageSpec } from "@/lib/image-specs";

const QUALITY = 0.95;
/** The server's own limit for one photo (upload.middleware). */
const MAX_BYTES = 8 * 1024 * 1024;

/**
 * A photo close to the store's shape, cut to exactly that shape before it is uploaded, so it fills the product page's frame.
 * Anything else — already the right shape, too different to cut safely, unreadable here — comes back as the same file, and
 * the server judges it as before. Never throws.
 */
export async function fitPhoto(file: File, spec: Pick<ImageSpec, "ratio">): Promise<File> {
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file); // upright: a phone photo's rotation is applied
    const crop = cropToFit(spec.ratio, bitmap.width, bitmap.height);
    if (!crop) return file;
    const canvas = document.createElement("canvas");
    canvas.width = crop.width;
    canvas.height = crop.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
    // JPEG stays JPEG; PNG and WebP become WebP, which keeps transparency (a browser that can't write WebP writes PNG).
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, file.type === "image/jpeg" ? "image/jpeg" : "image/webp", QUALITY));
    if (!blob || blob.size > MAX_BYTES) return file;
    const ext = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png";
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.${ext}`, { type: blob.type, lastModified: file.lastModified });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}
