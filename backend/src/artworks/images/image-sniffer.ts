/**
 * Identifies an uploaded image from its bytes only (never the file name or the declared MIME type) and
 * reads its dimensions from the header, before anything is decoded. This is the first line of defence
 * against disguised files (SVG, executables, archives) and decompression bombs: an image whose header
 * announces too many pixels is rejected without allocating anything.
 */
export type ImageFormat = 'jpeg' | 'png' | 'webp';

export const IMAGE_MIME_TYPES: Readonly<Record<ImageFormat, string>> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export interface SniffedImage {
  format: ImageFormat;
  width: number;
  height: number;
}

export type SniffFailure = 'unsupported' | 'corrupt';

export class ImageSniffError extends Error {
  constructor(readonly reason: SniffFailure) {
    super(`image_${reason}`);
  }
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function sniffImage(data: Buffer): SniffedImage {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return jpeg(data);
  if (data.length >= 8 && data.subarray(0, 8).equals(PNG_SIGNATURE)) return png(data);
  if (data.length >= 12 && ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 4) === 'WEBP') return webp(data);
  throw new ImageSniffError('unsupported');
}

function png(data: Buffer): SniffedImage {
  // The first chunk must be IHDR (13 bytes): width and height are 32-bit big-endian.
  if (data.length < 24 || data.readUInt32BE(8) !== 13 || ascii(data, 12, 4) !== 'IHDR') corrupt();
  return dims('png', data.readUInt32BE(16), data.readUInt32BE(20));
}

function jpeg(data: Buffer): SniffedImage {
  let offset = 2;
  while (offset < data.length) {
    if (data[offset] !== 0xff) corrupt();
    // Skip fill bytes between markers.
    while (offset < data.length && data[offset] === 0xff) offset++;
    if (offset >= data.length) break;
    const marker = data[offset++];
    // Standalone markers carry no length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9 || marker === 0xda) break; // EOI / start of scan before any frame header
    if (offset + 2 > data.length) break;
    const length = data.readUInt16BE(offset);
    if (length < 2) corrupt();
    if (isStartOfFrame(marker)) {
      if (offset + 7 > data.length) break;
      return dims('jpeg', data.readUInt16BE(offset + 5), data.readUInt16BE(offset + 3));
    }
    offset += length;
  }
  return corrupt();
}

function isStartOfFrame(marker: number): boolean {
  // SOF0-SOF15 except DHT (C4), JPG (C8) and DAC (CC).
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

function webp(data: Buffer): SniffedImage {
  if (data.length < 30) corrupt();
  const chunk = ascii(data, 12, 4);
  if (chunk === 'VP8 ') {
    // Key frame start code, then 14-bit width and height.
    if (data[23] !== 0x9d || data[24] !== 0x01 || data[25] !== 0x2a) corrupt();
    return dims('webp', data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff);
  }
  if (chunk === 'VP8L') {
    if (data[20] !== 0x2f) corrupt();
    const [b0, b1, b2, b3] = [data[21], data[22], data[23], data[24]];
    const width = 1 + (((b1 & 0x3f) << 8) | b0);
    const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    return dims('webp', width, height);
  }
  if (chunk === 'VP8X') {
    // Animated WebP is not an artwork photo: refuse it rather than silently keep one frame.
    if (data[20] & 0x02) throw new ImageSniffError('unsupported');
    return dims('webp', 1 + data.readUIntLE(24, 3), 1 + data.readUIntLE(27, 3));
  }
  return corrupt();
}

function dims(format: ImageFormat, width: number, height: number): SniffedImage {
  if (!width || !height) corrupt();
  return { format, width, height };
}

function ascii(data: Buffer, start: number, length: number): string {
  return data.toString('latin1', start, start + length);
}

function corrupt(): never {
  throw new ImageSniffError('corrupt');
}
