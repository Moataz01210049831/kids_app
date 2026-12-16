import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type SharpFactory from 'sharp';

import {
  IMAGE_LIMITS,
  declaredTypeMatches,
  type EncodedImage,
  type ImageLimits,
  ImageProcessingUnavailableError,
  ImageProcessor,
  ImageRejectedError,
  type ProcessedArtworkImage,
} from './image-processor';
import { IMAGE_MIME_TYPES, ImageSniffError, sniffImage } from './image-sniffer';

type Sharp = typeof SharpFactory;

/**
 * libvips through sharp (prebuilt binary; Linux needs glibc >= 2.28, verify on the hosting first).
 * Loaded lazily: if the binary can't load on the server, only uploads fail (503) and the rest of the
 * API keeps working. One libvips thread per image and no libvips cache keep memory predictable on
 * shared hosting; how many images run at once is limited by ImageProcessingQueue.
 */
@Injectable()
export class SharpImageProcessor extends ImageProcessor implements OnModuleInit {
  private readonly logger = new Logger(SharpImageProcessor.name);
  private sharp: Sharp | null = null;
  private loadError: string | null = null;

  constructor(@Inject(IMAGE_LIMITS) private readonly limits: ImageLimits) {
    super();
  }

  onModuleInit(): void {
    this.load();
    if (this.loadError) this.logger.error(`Image processing unavailable: ${this.loadError}`);
  }

  unavailableReason(): string | null {
    this.load();
    return this.loadError;
  }

  async process(data: Buffer, declaredMimeType?: string): Promise<ProcessedArtworkImage> {
    // 1. Content, not names: identify the file and check its header dimensions before any decoding.
    let sniffed;
    try {
      sniffed = sniffImage(data);
    } catch (error) {
      const reason = error instanceof ImageSniffError ? error.reason : 'corrupt';
      throw new ImageRejectedError(reason === 'unsupported' ? 'unsupported_image_type' : 'corrupt_image');
    }
    if (!declaredTypeMatches(declaredMimeType, sniffed.format)) throw new ImageRejectedError('image_type_mismatch');
    this.checkDimensions(sniffed.width, sniffed.height);

    const sharp = this.require();
    const input = { limitInputPixels: this.limits.maxInputPixels, failOn: 'error' as const, sequentialRead: true };

    try {
      // 2. The decoder must agree with the sniffer (a polyglot file can't switch decoders).
      const meta = await sharp(data, input).metadata();
      if (meta.format !== sniffed.format) throw new ImageRejectedError('corrupt_image');
      if ((meta.pages ?? 1) > 1) throw new ImageRejectedError('unsupported_image_type');
      this.checkDimensions(meta.width ?? 0, meta.height ?? 0);

      // 3. Orient, shrink, sRGB, re-encode. sharp drops all metadata unless asked to keep it.
      const image = await this.encode(
        sharp(data, input)
          .rotate()
          .resize({
            width: this.limits.outputMaxSide,
            height: this.limits.outputMaxSide,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .toColourspace('srgb')
          .webp({ quality: this.limits.outputQuality, smartSubsample: true, effort: 4 }),
      );
      const thumbnail = await this.encode(
        sharp(image.data)
          .resize({
            width: this.limits.thumbnailMaxSide,
            height: this.limits.thumbnailMaxSide,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality: this.limits.thumbnailQuality, effort: 4 }),
      );
      return {
        originalFormat: sniffed.format,
        originalMimeType: IMAGE_MIME_TYPES[sniffed.format],
        image,
        thumbnail,
      };
    } catch (error) {
      if (error instanceof ImageRejectedError) throw error;
      // libvips errors can echo file internals: never pass them on.
      throw new ImageRejectedError('corrupt_image');
    }
  }

  private async encode(pipeline: SharpFactory.Sharp): Promise<EncodedImage> {
    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
    // The output is ours, but check anyway: only WebP is ever stored.
    if (sniffImage(data).format !== 'webp') throw new ImageRejectedError('corrupt_image');
    return { data, width: info.width, height: info.height, bytes: data.length, mimeType: 'image/webp' };
  }

  private checkDimensions(width: number, height: number): void {
    const { maxInputSide, maxInputPixels, minInputSide } = this.limits;
    if (
      width < minInputSide ||
      height < minInputSide ||
      width > maxInputSide ||
      height > maxInputSide ||
      width * height > maxInputPixels
    ) {
      throw new ImageRejectedError('image_dimensions');
    }
  }

  private require(): Sharp {
    this.load();
    if (!this.sharp) throw new ImageProcessingUnavailableError();
    return this.sharp;
  }

  private load(): void {
    if (this.sharp || this.loadError) return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: a broken binary must not stop the API
      const sharp = require('sharp') as Sharp;
      sharp.concurrency(1);
      sharp.cache(false);
      this.sharp = sharp;
    } catch (error) {
      this.loadError = error instanceof Error ? error.message.split('\n')[0] : 'sharp failed to load';
    }
  }
}
