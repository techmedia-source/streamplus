import jpeg from "jpeg-js";

/** A JPEG starts with FF D8 FF. */
export function isJpeg(data: Uint8Array): boolean {
  return data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
}

const QUALITIES = [70, 55, 40, 30] as const;

function halve(image: { width: number; height: number; data: Uint8Array }) {
  const width = Math.max(1, Math.floor(image.width / 2));
  const height = Math.max(1, Math.floor(image.height / 2));
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      for (let channel = 0; channel < 4; channel += 1) {
        let sum = 0;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
          const sx = Math.min(image.width - 1, x * 2 + dx);
          const sy = Math.min(image.height - 1, y * 2 + dy);
          sum += image.data[(sy * image.width + sx) * 4 + channel] ?? 0;
        }
        data[(y * width + x) * 4 + channel] = Math.round(sum / 4);
      }
    }
  }
  return { width, height, data };
}

/**
 * A JPEG that fits in `maxBytes`: the image as it is when it already fits, otherwise encoded
 * again at a lower quality, then at half size, until it fits. Null when it is not a JPEG or
 * cannot be reduced.
 */
export function fitJpeg(data: Uint8Array, maxBytes: number): Uint8Array | null {
  if (!isJpeg(data)) return null;
  if (data.length <= maxBytes) return data;
  let image: { width: number; height: number; data: Uint8Array };
  try {
    image = jpeg.decode(data, { useTArray: true, maxMemoryUsageInMB: 256, tolerantDecoding: true });
  } catch {
    return null;
  }
  for (let round = 0; round < 5; round += 1) {
    for (const quality of QUALITIES) {
      const encoded = jpeg.encode({ width: image.width, height: image.height, data: Buffer.from(image.data) }, quality).data;
      if (encoded.length <= maxBytes) return new Uint8Array(encoded);
    }
    if (image.width <= 64 || image.height <= 64) break;
    image = halve(image);
  }
  return null;
}
