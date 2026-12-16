/** Types the server accepts as-is. Anything else (HEIC from some galleries) is re-encoded first. */
const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** Above this the picture is re-encoded on the device before upload (the server limit is 10 MB). */
const COMPRESS_ABOVE_BYTES = 4 * 1024 * 1024;
const MAX_SIDE = 2048;
const JPEG_QUALITY = 0.85;

/**
 * Turns a picked photo (Capacitor webPath, blob: or data: URL) into the Blob to upload. Large or
 * unusual files are scaled down to 2048 px and re-encoded as JPEG on the device; the server still
 * validates and re-encodes everything, so this is only to save bandwidth and avoid the size limit.
 */
export async function prepareArtworkImage(url: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('image_read_failed');
  const blob = await response.blob();
  if (ACCEPTED_TYPES.has(blob.type) && blob.size <= COMPRESS_ABOVE_BYTES) return blob;
  return (await reencode(blob)) ?? blob;
}

async function reencode(blob: Blob): Promise<Blob | null> {
  if (typeof createImageBitmap !== 'function') return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    return null;
  }
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#fff'; // transparent PNG areas become white, not black, in JPEG
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
  } finally {
    bitmap.close();
  }
}
