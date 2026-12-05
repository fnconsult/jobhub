/**
 * Re-encoding a site's icon into an Entity Logo (ADR-0126): two square PNGs, 64 and 128 px, the icon padded onto a
 * transparent background. Whatever the site sent (PNG, JPEG, WebP, GIF, ICO, SVG) is decoded here and only the pixels
 * are kept: none of its bytes is served as it came. An SVG is rasterised; an animated image, one with more pixels than
 * MAX_INPUT_PIXELS, or one under MIN_SIDE px is refused.
 */
import sharp, { type Metadata, type SharpOptions } from "sharp";
import { isIco, largestIcoImage } from "./ico";

/** The most pixels an icon may have; more, and it is refused before it is decoded. */
export const MAX_INPUT_PIXELS = 2048 * 2048;
/** An icon smaller than this on a side is too blurred to show at 2rem: refused. */
export const MIN_SIDE = 32;
/** An SVG is drawn this large on its longest side before it is resized. */
const SVG_RENDER_SIDE = 256;

export type ReencodeRefusal = "unreadable" | "animated" | "too_large" | "too_small";
export type Reencoded = { ok: true; png64: Buffer; png128: Buffer } | { ok: false; reason: ReencodeRefusal };

const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

/** The input `sharp` reads, and its options: an ICO's largest image is unpacked first. */
function inputOf(bytes: Uint8Array): { input: Buffer; options: SharpOptions } | null {
  if (!isIco(bytes)) return { input: Buffer.from(bytes), options: {} };
  const image = largestIcoImage(bytes);
  if (!image) return null;
  if ("png" in image) return { input: Buffer.from(image.png), options: {} };
  return { input: Buffer.from(image.raw), options: { raw: { width: image.width, height: image.height, channels: 4 } } };
}

/** The logo's two PNGs from an icon's bytes, or why it is refused. */
export async function reencodeLogo(bytes: Uint8Array): Promise<Reencoded> {
  const source = inputOf(bytes);
  if (!source || source.input.length === 0) return { ok: false, reason: "unreadable" };
  let options: SharpOptions = { ...source.options, limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" };
  let metadata: Metadata;
  try {
    metadata = await sharp(source.input, options).metadata();
  } catch (error) {
    return { ok: false, reason: refusalOf(error) };
  }
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (width === 0 || height === 0) return { ok: false, reason: "unreadable" };
  if ((metadata.pages ?? 1) > 1) return { ok: false, reason: "animated" };
  if (metadata.format === "svg") {
    // Vector: drawn at SVG_RENDER_SIDE, whatever size it declares; drawn larger than MAX_INPUT_PIXELS, it is refused.
    const density = ((metadata.density ?? 72) * SVG_RENDER_SIDE) / Math.max(width, height);
    if (density < 1 || ((width * density) / 72) * ((height * density) / 72) > MAX_INPUT_PIXELS) return { ok: false, reason: "too_large" };
    options = { ...options, density };
  } else {
    if (width * height > MAX_INPUT_PIXELS) return { ok: false, reason: "too_large" };
    if (Math.min(width, height) < MIN_SIDE) return { ok: false, reason: "too_small" };
  }
  try {
    const [png64, png128] = await Promise.all(
      [64, 128].map((size) =>
        sharp(source.input, options)
          .rotate()
          .ensureAlpha()
          .resize(size, size, { fit: "contain", background: TRANSPARENT })
          .png({ compressionLevel: 9 })
          .toBuffer(),
      ),
    );
    return { ok: true, png64: png64!, png128: png128! };
  } catch (error) {
    return { ok: false, reason: refusalOf(error) };
  }
}

/** Why `sharp` could not read it: more pixels than allowed, or not an image it reads. */
const refusalOf = (error: unknown): ReencodeRefusal => (/pixel limit/i.test(String(error)) ? "too_large" : "unreadable");
