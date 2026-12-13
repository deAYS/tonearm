import { extractPalette, palettePixels } from "../lib/palette";

export interface CoverLook {
  vars: Record<string, string | undefined>;
  aspect: "square" | "wide";
}

const NO_COLORS = {
  "--ta-cover-accent": undefined,
  "--ta-cover-ink": undefined,
  "--ta-cover-c1": undefined,
  "--ta-cover-c2": undefined,
  "--ta-cover-c3": undefined,
  "--ta-cover-ink1": undefined,
  "--ta-cover-ink2": undefined,
  "--ta-cover-ink3": undefined,
};

export const EMPTY_COVER: CoverLook = { vars: { "--ta-art": undefined, ...NO_COLORS }, aspect: "square" };

export async function coverLook(url: string | null, colors: boolean): Promise<CoverLook> {
  if (!url) return EMPTY_COVER;
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    return EMPTY_COVER;
  }
  const aspect = img.naturalWidth > img.naturalHeight * 1.15 ? "wide" : "square";
  const vars: Record<string, string | undefined> = { "--ta-art": `url("${url}")`, ...NO_COLORS };
  const pixels = colors ? palettePixels(img) : null;
  if (pixels) {
    const p = extractPalette(pixels);
    vars["--ta-cover-accent"] = p.accent;
    vars["--ta-cover-ink"] = p.accentInk;
    p.colors.forEach((c, i) => {
      vars[`--ta-cover-c${i + 1}`] = c;
      vars[`--ta-cover-ink${i + 1}`] = p.inks[i];
    });
  }
  return { vars, aspect };
}

/** Covers arrive as raw bytes; the type is sniffed because players rarely say what it is. */
export function sniffImageType(bytes: Uint8Array): string {
  const b = (i: number) => bytes[i] ?? 0;
  if (b(0) === 0x89 && b(1) === 0x50) return "image/png";
  if (b(0) === 0xff && b(1) === 0xd8) return "image/jpeg";
  if (b(0) === 0x47 && b(1) === 0x49) return "image/gif";
  if (b(0) === 0x42 && b(1) === 0x4d) return "image/bmp";
  if (b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return "image/webp";
  return "application/octet-stream";
}
