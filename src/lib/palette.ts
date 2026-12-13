export interface Palette {
  accent: string;
  accentInk: string;
  /** Most present colours first, always three. */
  colors: string[];
  inks: string[];
}

interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

type RGB = [number, number, number];

const FALLBACK: RGB = [42, 39, 48];

export const hexToRgb = (hex: string): RGB => {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const toHex = ([r, g, b]: RGB) =>
  `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;

function luminance([r, g, b]: RGB): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(hexToRgb(a)), luminance(hexToRgb(b))];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Pure black or white always reaches 4.5:1 against any colour; off-blacks do not. */
const inkFor = (hex: string) => (contrast(hex, "#000000") >= contrast(hex, "#ffffff") ? "#000000" : "#ffffff");

function saturationLightness([r, g, b]: RGB): [number, number] {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return [s, l];
}

const distance = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Video thumbnails often carry black bars; they say nothing about the cover. */
function cropBars({ data, width, height }: Pixels) {
  const dark = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return data[i + 3]! < 128 || Math.max(data[i]!, data[i + 1]!, data[i + 2]!) < 24;
  };
  const rowDark = (y: number) => {
    for (let x = 0; x < width; x++) if (!dark(x, y)) return false;
    return true;
  };
  const colDark = (x: number, y0: number, y1: number) => {
    for (let y = y0; y < y1; y++) if (!dark(x, y)) return false;
    return true;
  };
  let top = 0;
  let bottom = height;
  let left = 0;
  let right = width;
  while (top < height * 0.4 && rowDark(top)) top++;
  while (bottom > height * 0.6 && rowDark(bottom - 1)) bottom--;
  while (left < width * 0.4 && colDark(left, top, bottom)) left++;
  while (right > width * 0.6 && colDark(right - 1, top, bottom)) right--;
  return { top, bottom, left, right };
}

interface Cluster {
  rgb: RGB;
  n: number;
}

export function extractPalette(img: Pixels): Palette {
  const { data, width } = img;
  const { top, bottom, left, right } = cropBars(img);
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  let total = 0;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3]! < 128) continue;
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bucket = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      bucket.n++;
      buckets.set(key, bucket);
      total++;
    }
  }

  const clusters: Cluster[] = [];
  for (const b of [...buckets.values()].sort((a, c) => c.n - a.n)) {
    const rgb: RGB = [b.r / b.n, b.g / b.n, b.b / b.n];
    const near = clusters.find((c) => distance(c.rgb, rgb) < 48);
    if (near) {
      near.rgb = mix(near.rgb, rgb, b.n / (near.n + b.n));
      near.n += b.n;
    } else {
      clusters.push({ rgb, n: b.n });
    }
  }
  clusters.sort((a, b) => b.n - a.n);

  const base = clusters[0]?.rgb ?? FALLBACK;
  const picked = clusters.slice(0, 3).map((c) => c.rgb);
  const [, baseLight] = saturationLightness(base);
  const away: RGB = baseLight > 0.5 ? [0, 0, 0] : [255, 255, 255];
  while (picked.length < 3) picked.push(mix(base, away, 0.22 * picked.length));

  let accent = base;
  let best = -1;
  for (const c of clusters) {
    if (total > 0 && c.n / total < 0.03) continue;
    const [s, l] = saturationLightness(c.rgb);
    const score = s * (1 - Math.abs(l - 0.55)) * Math.sqrt(total ? c.n / total : 1);
    if (score > best) {
      best = score;
      accent = c.rgb;
    }
  }

  const colors = picked.map(toHex);
  const accentHex = toHex(accent);
  return { accent: accentHex, accentInk: inkFor(accentHex), colors, inks: colors.map(inkFor) };
}

/** Draws a decoded cover small and reads its pixels; runs in the widget, not in tests. */
export function palettePixels(image: CanvasImageSource, size = 48): Pixels | null {
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  return { data, width: size, height: size };
}
