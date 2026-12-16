import { IMAGE_MIME_TYPES, type ImageFormat } from './image-sniffer';

/** Limits applied to every upload (see the Phase 4 plan, decision D2). */
export interface ImageLimits {
  /** Longest accepted input side, in pixels. */
  maxInputSide: number;
  /** Accepted input pixels (width × height): the decompression-bomb limit. */
  maxInputPixels: number;
  /** Shortest accepted input side. */
  minInputSide: number;
  /** Longest side of the stored image. */
  outputMaxSide: number;
  outputQuality: number;
  thumbnailMaxSide: number;
  thumbnailQuality: number;
}

export const DEFAULT_IMAGE_LIMITS: ImageLimits = {
  maxInputSide: 8000,
  maxInputPixels: 40_000_000,
  minInputSide: 64,
  outputMaxSide: 2048,
  outputQuality: 85,
  thumbnailMaxSide: 480,
  thumbnailQuality: 75,
};

export interface EncodedImage {
  data: Buffer;
  width: number;
  height: number;
  bytes: number;
  /** Always WebP: the original file is never stored. */
  mimeType: 'image/webp';
}

export interface ProcessedArtworkImage {
  originalFormat: ImageFormat;
  originalMimeType: string;
  image: EncodedImage;
  thumbnail: EncodedImage;
}

export type ImageRejection = 'unsupported_image_type' | 'image_type_mismatch' | 'corrupt_image' | 'image_dimensions';

/** The upload is not an acceptable image. Safe to show to the client (no file details). */
export class ImageRejectedError extends Error {
  constructor(readonly code: ImageRejection) {
    super(code);
  }
}

/** The image library could not be loaded on this server (e.g. an incompatible native binary). */
export class ImageProcessingUnavailableError extends Error {
  constructor() {
    super('image_processing_unavailable');
  }
}

/**
 * Turns an uploaded file into the stored artwork image and its thumbnail. Implementations must:
 * - identify the file from its content (never its name or declared type) and check dimensions before
 *   decoding;
 * - auto-orient, then drop all metadata (EXIF, GPS, XMP, ICC) and convert to sRGB;
 * - re-encode, so no byte of the uploaded file is ever stored or served as is.
 */
export abstract class ImageProcessor {
  abstract process(data: Buffer, declaredMimeType?: string): Promise<ProcessedArtworkImage>;
  /** Null when the processor works; otherwise why it can't (logged at startup). */
  abstract unavailableReason(): string | null;
}

const GENERIC_MIME_TYPES = new Set(['', 'application/octet-stream', 'binary/octet-stream']);
const MIME_ALIASES: Readonly<Record<string, string>> = { 'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg' };

/**
 * A declared image type that contradicts the content is refused (a renamed or disguised file).
 * Generic types (octet-stream) are accepted, since some clients never send a precise type.
 */
export function declaredTypeMatches(declared: string | undefined, format: ImageFormat): boolean {
  const normalized = (declared ?? '').split(';')[0].trim().toLowerCase();
  if (GENERIC_MIME_TYPES.has(normalized)) return true;
  return (MIME_ALIASES[normalized] ?? normalized) === IMAGE_MIME_TYPES[format];
}

/** DI token for the ImageLimits used by the processor. */
export const IMAGE_LIMITS = Symbol('IMAGE_LIMITS');
