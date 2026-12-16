import sharp from 'sharp';

import { ImageSniffError, sniffImage } from './image-sniffer';

const solid = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } });

function reason(data: Buffer): string {
  try {
    sniffImage(data);
    return 'accepted';
  } catch (error) {
    return error instanceof ImageSniffError ? error.reason : 'other';
  }
}

describe('sniffImage', () => {
  it('identifies JPEG, PNG and WebP (lossy, lossless, extended) with their dimensions', async () => {
    expect(sniffImage(await solid(320, 200).jpeg().toBuffer())).toEqual({ format: 'jpeg', width: 320, height: 200 });
    expect(sniffImage(await solid(321, 201).png().toBuffer())).toEqual({ format: 'png', width: 321, height: 201 });
    expect(sniffImage(await solid(322, 202).webp().toBuffer())).toEqual({ format: 'webp', width: 322, height: 202 });
    expect(sniffImage(await solid(323, 203).webp({ lossless: true }).toBuffer())).toEqual({
      format: 'webp',
      width: 323,
      height: 203,
    });
    const withAlpha = await sharp({ create: { width: 99, height: 77, channels: 4, background: '#ff000080' } })
      .webp()
      .toBuffer();
    expect(sniffImage(withAlpha)).toEqual({ format: 'webp', width: 99, height: 77 });
  });

  it('reads JPEG dimensions behind EXIF segments', async () => {
    const jpeg = await solid(640, 480)
      .jpeg()
      .withExif({ IFD0: { Make: 'Phone', Model: 'X'.repeat(500) } })
      .toBuffer();
    expect(sniffImage(jpeg)).toEqual({ format: 'jpeg', width: 640, height: 480 });
  });

  it('refuses SVG, GIF, executables, archives, text and empty files whatever they are called', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
    const gif = await solid(10, 10).gif().toBuffer();
    const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]);
    const elf = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(200)]);
    const zip = Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(200)]);
    for (const data of [svg, gif, exe, elf, zip, Buffer.from('hello'), Buffer.alloc(0)]) {
      expect(reason(data)).toBe('unsupported');
    }
  });

  it('refuses truncated or broken headers as corrupt', async () => {
    const png = await solid(50, 50).png().toBuffer();
    const jpeg = await solid(50, 50).jpeg().toBuffer();
    expect(reason(png.subarray(0, 12))).toBe('corrupt');
    expect(reason(jpeg.subarray(0, 4))).toBe('corrupt');
    const zeroWidth = Buffer.from(png);
    zeroWidth.writeUInt32BE(0, 16);
    expect(reason(zeroWidth)).toBe('corrupt');
    expect(reason(Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPJUNK'), Buffer.alloc(30)]))).toBe('corrupt');
  });

  it('reports the huge dimensions a decompression bomb announces, without decoding it', async () => {
    const png = Buffer.from(await solid(10, 10).png().toBuffer());
    png.writeUInt32BE(60000, 16);
    png.writeUInt32BE(60000, 20);
    expect(sniffImage(png)).toEqual({ format: 'png', width: 60000, height: 60000 });
  });

  it('refuses animated WebP', async () => {
    const frames = await sharp({ create: { width: 20, height: 40, channels: 3, background: '#00f' } })
      .webp()
      .toBuffer();
    const animated = await sharp(frames, { animated: true })
      .webp({ loop: 0 })
      .toBuffer()
      .catch(() => null);
    // Build a VP8X header with the animation flag set (sharp may not animate a single frame).
    const header = Buffer.alloc(30);
    header.write('RIFF', 0, 'latin1');
    header.write('WEBP', 8, 'latin1');
    header.write('VP8X', 12, 'latin1');
    header[20] = 0x02;
    expect(reason(header)).toBe('unsupported');
    expect(animated === null || ['accepted', 'unsupported'].includes(reason(animated))).toBe(true);
  });
});
