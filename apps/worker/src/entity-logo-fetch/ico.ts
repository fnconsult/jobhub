/**
 * Reading an ICO file (a site's `/favicon.ico`), which `sharp` does not: its largest image, as the PNG it holds or as
 * raw RGBA pixels decoded from its bitmap (1, 4, 8, 24 or 32 bits per pixel, with its AND mask). Anything else is none.
 */

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The largest image of an ICO: a PNG's bytes, or a bitmap's pixels. */
export type IcoImage = { png: Uint8Array } | { raw: Uint8Array; width: number; height: number };

/** Whether `bytes` start as an ICO file does. */
export function isIco(bytes: Uint8Array): boolean {
  return bytes.length >= 6 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0;
}

/** The ICO's largest image (by width, then colour depth); none when the file is broken or holds an unknown kind. */
export function largestIcoImage(bytes: Uint8Array): IcoImage | null {
  if (!isIco(bytes)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(4, true);
  if (count === 0 || 6 + 16 * count > bytes.length) return null;
  let best: { width: number; bitCount: number; offset: number; length: number } | null = null;
  for (let index = 0; index < count; index++) {
    const at = 6 + 16 * index;
    const entry = { width: bytes[at] || 256, bitCount: view.getUint16(at + 6, true), length: view.getUint32(at + 8, true), offset: view.getUint32(at + 12, true) };
    if (entry.offset + entry.length > bytes.length || entry.length === 0) continue;
    if (!best || entry.width > best.width || (entry.width === best.width && entry.bitCount > best.bitCount)) best = entry;
  }
  if (!best) return null;
  const data = bytes.subarray(best.offset, best.offset + best.length);
  if (PNG_SIGNATURE.every((byte, index) => data[index] === byte)) return { png: data };
  return decodeBitmap(data);
}

/** A bitmap of an ICO (BITMAPINFOHEADER, its height doubled for the AND mask), as RGBA rows top-down. */
function decodeBitmap(data: Uint8Array): IcoImage | null {
  if (data.length < 40) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const headerSize = view.getUint32(0, true);
  const width = view.getInt32(4, true);
  const height = Math.abs(view.getInt32(8, true)) / 2;
  const bitCount = view.getUint16(14, true);
  const compression = view.getUint32(16, true);
  if (headerSize < 40 || width <= 0 || width > 256 || !Number.isInteger(height) || height <= 0 || height > 256 || compression !== 0) return null;
  if (![1, 4, 8, 24, 32].includes(bitCount)) return null;

  const paletteSize = bitCount <= 8 ? view.getUint32(32, true) || 1 << bitCount : 0;
  const paletteAt = headerSize;
  const pixelsAt = paletteAt + paletteSize * 4;
  const rowBytes = Math.ceil((width * bitCount) / 32) * 4;
  const maskAt = pixelsAt + rowBytes * height;
  const maskRowBytes = Math.ceil(width / 32) * 4;
  const hasMask = maskAt + maskRowBytes * height <= data.length;
  if (maskAt > data.length) return null;

  const raw = new Uint8Array(width * height * 4);
  let anyAlpha = false;
  for (let y = 0; y < height; y++) {
    // Rows are stored bottom-up.
    const row = pixelsAt + (height - 1 - y) * rowBytes;
    for (let x = 0; x < width; x++) {
      const out = (y * width + x) * 4;
      let blue: number, green: number, red: number, alpha = 255;
      if (bitCount >= 24) {
        const at = row + x * (bitCount / 8);
        [blue, green, red] = [data[at]!, data[at + 1]!, data[at + 2]!];
        if (bitCount === 32) alpha = data[at + 3]!;
      } else {
        const bit = x * bitCount;
        const index = (data[row + (bit >> 3)]! >> (8 - bitCount - (bit & 7))) & ((1 << bitCount) - 1);
        const color = paletteAt + index * 4;
        [blue, green, red] = [data[color] ?? 0, data[color + 1] ?? 0, data[color + 2] ?? 0];
      }
      raw.set([red, green, blue, alpha], out);
      if (bitCount === 32 && alpha !== 0) anyAlpha = true;
    }
  }
  // A 32-bit bitmap whose alpha is all 0 has none: it is opaque but where its AND mask says otherwise.
  if (bitCount === 32 && !anyAlpha) for (let at = 3; at < raw.length; at += 4) raw[at] = 255;
  // The AND mask says which pixels are transparent, unless a 32-bit bitmap carries its own alpha.
  if (hasMask && !(bitCount === 32 && anyAlpha)) {
    for (let y = 0; y < height; y++) {
      const row = maskAt + (height - 1 - y) * maskRowBytes;
      for (let x = 0; x < width; x++) raw[(y * width + x) * 4 + 3] = (data[row + (x >> 3)]! >> (7 - (x & 7))) & 1 ? 0 : 255;
    }
  }
  return { raw, width, height };
}
