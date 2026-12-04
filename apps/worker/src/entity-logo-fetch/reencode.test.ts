import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_INPUT_PIXELS, reencodeLogo } from "./reencode";

const RED = { r: 220, g: 20, b: 60, alpha: 1 };

/** A plain image of `width` x `height`, in `format`. */
const image = (width: number, height: number, format: "png" | "jpeg" | "webp" = "png", background = RED) =>
  sharp({ create: { width, height, channels: 4, background } }).toFormat(format).toBuffer();

/** An ICO file holding these entries, each a PNG or a bitmap (BITMAPINFOHEADER, XOR then AND mask). */
function icoOf(entries: { size: number; bitCount: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(({ size, bitCount, data }, index) => {
    const at = 6 + 16 * index;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(bitCount, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...entries.map(({ data }) => data)]);
}

/** A 32-bit bitmap entry of `size` px: opaque blue on the left half, transparent on the right, rows bottom-up. */
function bitmap32(size: number): Buffer {
  const info = Buffer.alloc(40);
  info.writeUInt32LE(40, 0);
  info.writeInt32LE(size, 4);
  info.writeInt32LE(size * 2, 8);
  info.writeUInt16LE(1, 12);
  info.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) if (x < size / 2) pixels.set([255, 0, 0, 255], (y * size + x) * 4); // BGRA
  const andMask = Buffer.alloc(Math.ceil(size / 32) * 4 * size);
  return Buffer.concat([info, pixels, andMask]);
}

/** An 8-bit palette bitmap entry of `size` px: green, with its right half masked out by the AND mask. */
function bitmap8(size: number): Buffer {
  const info = Buffer.alloc(40);
  info.writeUInt32LE(40, 0);
  info.writeInt32LE(size, 4);
  info.writeInt32LE(size * 2, 8);
  info.writeUInt16LE(1, 12);
  info.writeUInt16LE(8, 14);
  const palette = Buffer.alloc(256 * 4);
  palette.set([0, 200, 0, 0], 4); // index 1: green (BGR0)
  const rowBytes = Math.ceil(size / 4) * 4;
  const pixels = Buffer.alloc(rowBytes * size, 1);
  const maskRow = Math.ceil(size / 32) * 4;
  const andMask = Buffer.alloc(maskRow * size);
  for (let y = 0; y < size; y++) for (let x = size / 2; x < size; x++) andMask[y * maskRow + (x >> 3)]! |= 0x80 >> (x & 7);
  return Buffer.concat([info, palette, pixels, andMask]);
}

/** The pixel at (x, y) of a PNG, RGBA. */
async function pixel(png: Buffer, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * 4;
  return [...data.subarray(at, at + 4)];
}

async function expectSquarePngs(result: Awaited<ReturnType<typeof reencodeLogo>>) {
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  for (const [png, size] of [[result.png64, 64], [result.png128, 128]] as const) {
    const meta = await sharp(png).metadata();
    expect({ format: meta.format, width: meta.width, height: meta.height, hasAlpha: meta.hasAlpha }).toEqual({ format: "png", width: size, height: size, hasAlpha: true });
  }
}

describe("re-encoding a site's icon into the logo's two PNGs (ADR-0126)", () => {
  it("makes a PNG into square 64 and 128 px PNGs, padded onto a transparent background", async () => {
    const result = await reencodeLogo(await image(200, 100));
    await expectSquarePngs(result);
    if (!result.ok) return;
    expect(await pixel(result.png128, 64, 64)).toEqual([220, 20, 60, 255]);
    // Above the wide logo: transparent.
    expect((await pixel(result.png128, 64, 2))[3]).toBe(0);
  });

  it("reads JPEG and WebP too", async () => {
    await expectSquarePngs(await reencodeLogo(await image(180, 180, "jpeg")));
    await expectSquarePngs(await reencodeLogo(await image(96, 96, "webp")));
  });

  it("rasterises an SVG, whatever the size it declares", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16"><rect width="16" height="16" fill="#1e90ff"/></svg>');
    const result = await reencodeLogo(svg);
    await expectSquarePngs(result);
    if (result.ok) expect(await pixel(result.png128, 64, 64)).toEqual([30, 144, 255, 255]);
  });

  it("reads an ICO's largest image, a PNG one or a 32-bit bitmap with its alpha", async () => {
    const withPng = icoOf([{ size: 16, bitCount: 32, data: bitmap32(16) }, { size: 64, bitCount: 32, data: await image(64, 64) }]);
    const fromPng = await reencodeLogo(withPng);
    await expectSquarePngs(fromPng);
    if (fromPng.ok) expect(await pixel(fromPng.png64, 32, 32)).toEqual([220, 20, 60, 255]);

    const fromBitmap = await reencodeLogo(icoOf([{ size: 16, bitCount: 32, data: bitmap32(16) }, { size: 48, bitCount: 32, data: bitmap32(48) }]));
    await expectSquarePngs(fromBitmap);
    if (!fromBitmap.ok) return;
    expect(await pixel(fromBitmap.png64, 10, 32)).toEqual([0, 0, 255, 255]);
    expect((await pixel(fromBitmap.png64, 54, 32))[3]).toBe(0);
  });

  it("reads an ICO's palette bitmap, its AND mask making it transparent", async () => {
    const result = await reencodeLogo(icoOf([{ size: 32, bitCount: 8, data: bitmap8(32) }]));
    await expectSquarePngs(result);
    if (!result.ok) return;
    expect(await pixel(result.png64, 10, 32)).toEqual([0, 200, 0, 255]);
    expect((await pixel(result.png64, 54, 32))[3]).toBe(0);
  });

  it("refuses an animated image", async () => {
    const frame = (r: number) => image(64, 64, "png", { r, g: 0, b: 0, alpha: 1 });
    const gif = await sharp([await frame(255), await frame(0)], { join: { animated: true } }).gif().toBuffer();
    expect(await reencodeLogo(gif)).toEqual({ ok: false, reason: "animated" });
  });

  it("refuses an image under 32 px, its ICO's largest included", async () => {
    expect(await reencodeLogo(await image(16, 16))).toEqual({ ok: false, reason: "too_small" });
    expect(await reencodeLogo(await image(200, 24))).toEqual({ ok: false, reason: "too_small" });
    expect(await reencodeLogo(icoOf([{ size: 16, bitCount: 32, data: bitmap32(16) }]))).toEqual({ ok: false, reason: "too_small" });
  });

  it("refuses an image with too many pixels, without decoding it", async () => {
    const side = Math.ceil(Math.sqrt(MAX_INPUT_PIXELS)) + 1;
    const huge = await sharp({ create: { width: side, height: side, channels: 3, background: RED } }).png({ compressionLevel: 9 }).toBuffer();
    expect(await reencodeLogo(huge)).toEqual({ ok: false, reason: "too_large" });
    const hugeSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="200000" height="200000"><rect width="10" height="10"/></svg>`);
    expect(await reencodeLogo(hugeSvg)).toEqual({ ok: false, reason: "too_large" });
  });

  it("refuses what is no image: HTML, a broken ICO, nothing", async () => {
    for (const bytes of [Buffer.from("<!doctype html><title>Acme</title>"), Buffer.from([0, 0, 1, 0, 1, 0, 32, 32]), Buffer.alloc(0)])
      expect(await reencodeLogo(bytes)).toEqual({ ok: false, reason: "unreadable" });
  });
});
