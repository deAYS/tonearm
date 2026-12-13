import { describe, expect, it } from "vitest";
import { contrast, extractPalette, hexToRgb } from "./palette";

type RGB = [number, number, number];

function image(w: number, h: number, paint: (x: number, y: number) => RGB | null) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = paint(x, y);
      const i = (y * w + x) * 4;
      if (c) {
        data.set([...c, 255], i);
      }
    }
  }
  return { data, width: w, height: h };
}

const near = (hex: string, rgb: RGB, tol = 24) => {
  const [r, g, b] = hexToRgb(hex);
  return Math.abs(r - rgb[0]) <= tol && Math.abs(g - rgb[1]) <= tol && Math.abs(b - rgb[2]) <= tol;
};

describe("extractPalette", () => {
  it("returns the only colour of a flat cover", () => {
    const p = extractPalette(image(32, 32, () => [200, 40, 40]));
    expect(near(p.accent, [200, 40, 40])).toBe(true);
    expect(near(p.colors[0]!, [200, 40, 40])).toBe(true);
  });

  it("puts the dominant colour first and picks the vivid one as accent", () => {
    const p = extractPalette(image(40, 40, (x) => (x < 28 ? [20, 30, 60] : [240, 150, 40])));
    expect(near(p.colors[0]!, [20, 30, 60])).toBe(true);
    expect(near(p.accent, [240, 150, 40])).toBe(true);
  });

  it("ignores black letterbox bars", () => {
    const p = extractPalette(image(40, 40, (_x, y) => (y < 8 || y >= 32 ? [0, 0, 0] : [60, 170, 90])));
    expect(near(p.colors[0]!, [60, 170, 90])).toBe(true);
  });

  it("ignores transparent pixels", () => {
    const p = extractPalette(image(20, 20, (x) => (x < 15 ? null : [90, 60, 200])));
    expect(near(p.colors[0]!, [90, 60, 200])).toBe(true);
  });

  it("returns three distinct colours when the cover has them", () => {
    const p = extractPalette(
      image(60, 60, (x) => (x < 20 ? [230, 80, 80] : x < 40 ? [80, 200, 120] : [70, 90, 220])),
    );
    expect(new Set(p.colors).size).toBe(3);
  });

  it("gives every colour a readable ink", () => {
    const p = extractPalette(image(30, 30, (x) => (x < 15 ? [250, 245, 230] : [15, 15, 20])));
    for (const [i, c] of p.colors.entries()) {
      expect(contrast(c, p.inks[i]!)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(p.accent, p.accentInk)).toBeGreaterThanOrEqual(4.5);
  });

  it("copes with an empty image", () => {
    const p = extractPalette({ data: new Uint8ClampedArray(0), width: 0, height: 0 });
    expect(p.colors.length).toBeGreaterThan(0);
  });
});
