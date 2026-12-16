import sharp from 'sharp';

import { DEFAULT_IMAGE_LIMITS, declaredTypeMatches, ImageRejectedError } from './image-processor';
import { ProcessingBusyError, ProcessingQueue } from './processing-queue';
import { SharpImageProcessor } from './sharp-image-processor';

const processor = new SharpImageProcessor(DEFAULT_IMAGE_LIMITS);

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 30, g: 140, b: 220 } } });

async function rejection(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'accepted';
  } catch (error) {
    return error instanceof ImageRejectedError ? error.code : `other: ${(error as Error).message}`;
  }
}

describe('SharpImageProcessor', () => {
  it('stores a WebP image (max 2048 px) and a WebP thumbnail (max 480 px)', async () => {
    const result = await processor.process(await picture(3000, 1500).jpeg().toBuffer(), 'image/jpeg');
    expect(result.originalMimeType).toBe('image/jpeg');
    expect(result.image).toMatchObject({ width: 2048, height: 1024, mimeType: 'image/webp' });
    expect(result.thumbnail).toMatchObject({ width: 480, height: 240, mimeType: 'image/webp' });
    expect((await sharp(result.image.data).metadata()).format).toBe('webp');
    expect((await sharp(result.thumbnail.data).metadata()).format).toBe('webp');
    expect(result.image.bytes).toBe(result.image.data.length);
  });

  it('never enlarges small images', async () => {
    const result = await processor.process(await picture(300, 200).png().toBuffer(), 'image/png');
    expect(result.image).toMatchObject({ width: 300, height: 200 });
    expect(result.thumbnail).toMatchObject({ width: 300, height: 200 });
  });

  it('applies the EXIF orientation before dropping it', async () => {
    const rotated = await picture(400, 200).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    expect((await sharp(rotated).metadata()).orientation).toBe(6);
    const result = await processor.process(rotated, 'image/jpeg');
    expect(result.image).toMatchObject({ width: 200, height: 400 });
    expect((await sharp(result.image.data).metadata()).orientation).toBeUndefined();
  });

  it('removes EXIF metadata, including GPS coordinates', async () => {
    const withGps = await picture(400, 200)
      .jpeg()
      .withExif({
        IFD0: { Make: 'SecretPhone', Model: 'Model-7' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '30/1 2/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '31/1 14/1 0/1' },
      })
      .toBuffer();
    const before = await sharp(withGps).metadata();
    expect(before.exif).toBeDefined();
    expect(before.exif!.toString('latin1')).toContain('SecretPhone');

    const result = await processor.process(withGps, 'image/jpeg');
    for (const output of [result.image.data, result.thumbnail.data]) {
      const meta = await sharp(output).metadata();
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.icc).toBeUndefined();
      expect(meta.orientation).toBeUndefined();
      expect(output.toString('latin1')).not.toContain('SecretPhone');
      expect(output.toString('latin1')).not.toContain('GPS');
    }
  });

  it('identifies files by content: SVG, renamed executables and declared-type spoofing are refused', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect/></svg>');
    expect(await rejection(processor.process(svg, 'image/svg+xml'))).toBe('unsupported_image_type');
    expect(await rejection(processor.process(svg, 'image/jpeg'))).toBe('unsupported_image_type');
    const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(4096)]);
    expect(await rejection(processor.process(exe, 'image/jpeg'))).toBe('unsupported_image_type');
    const png = await picture(100, 100).png().toBuffer();
    expect(await rejection(processor.process(png, 'image/jpeg'))).toBe('image_type_mismatch');
    expect(await rejection(processor.process(png, 'text/html'))).toBe('image_type_mismatch');
    // Generic types are fine: the content decides.
    expect(await rejection(processor.process(png, 'application/octet-stream'))).toBe('accepted');
  });

  it('refuses corrupted images', async () => {
    const jpeg = await picture(500, 500).jpeg().toBuffer();
    expect(await rejection(processor.process(jpeg.subarray(0, Math.floor(jpeg.length / 3)), 'image/jpeg'))).toBe(
      'corrupt_image',
    );
    const garbage = Buffer.concat([jpeg.subarray(0, 200), Buffer.alloc(5000, 0x11)]);
    expect(await rejection(processor.process(garbage, 'image/jpeg'))).toBe('corrupt_image');
  });

  it('refuses images that are too small, too wide or have too many pixels (before decoding)', async () => {
    expect(await rejection(processor.process(await picture(40, 40).png().toBuffer()))).toBe('image_dimensions');
    expect(await rejection(processor.process(await picture(8100, 100).png().toBuffer()))).toBe('image_dimensions');
    expect(await rejection(processor.process(await picture(7000, 7000).png({ compressionLevel: 9 }).toBuffer()))).toBe(
      'image_dimensions',
    );
  });

  it('refuses a decompression bomb from its header alone', async () => {
    // A tiny PNG whose header claims 50 000 × 50 000 pixels.
    const bomb = Buffer.from(await picture(100, 100).png().toBuffer());
    bomb.writeUInt32BE(50000, 16);
    bomb.writeUInt32BE(50000, 20);
    expect(await rejection(processor.process(bomb, 'image/png'))).toBe('image_dimensions');
  });

  it('accepts JPEG aliases for the declared type', () => {
    expect(declaredTypeMatches('image/jpg', 'jpeg')).toBe(true);
    expect(declaredTypeMatches('IMAGE/JPEG; charset=binary', 'jpeg')).toBe(true);
    expect(declaredTypeMatches(undefined, 'webp')).toBe(true);
    expect(declaredTypeMatches('image/png', 'webp')).toBe(false);
  });
});

describe('ProcessingQueue', () => {
  it('runs at most `concurrency` tasks at once and refuses work beyond the waiting line', async () => {
    const queue = new ProcessingQueue(1, 2);
    let running = 0;
    let peak = 0;
    const releases: (() => void)[] = [];
    const task = () =>
      queue.run(async () => {
        running++;
        peak = Math.max(peak, running);
        await new Promise<void>((resolve) => releases.push(resolve));
        running--;
      });

    const accepted = [task(), task(), task()];
    await expect(task()).rejects.toBeInstanceOf(ProcessingBusyError);
    expect(queue.pending).toBe(3);
    while (releases.length || queue.pending) {
      releases.shift()?.();
      await new Promise((resolve) => setImmediate(resolve));
    }
    await Promise.all(accepted);
    expect(peak).toBe(1);
    expect(queue.pending).toBe(0);
  });

  it('frees the slot when a task fails', async () => {
    const queue = new ProcessingQueue(1, 0);
    await expect(queue.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(queue.run(() => Promise.resolve('ok'))).resolves.toBe('ok');
  });
});
