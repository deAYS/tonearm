import { describe, expect, it } from "vitest";
import { hoistFonts, makePack, parsePack, parseSkinHeader, rewriteAssets, sanitizeCss } from "./skins";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

describe("parseSkinHeader", () => {
  it("reads the header comment", () => {
    const h = parseSkinHeader(`/*
 * @name Night Bus
 * @author Ada
 * @description Sodium lights · rain
 * @version 1.2.0
 * @size 420x160
 * @contract 1
 */
.ta-widget {}`);
    expect(h).toEqual({
      name: "Night Bus",
      author: "Ada",
      description: "Sodium lights · rain",
      version: "1.2.0",
      width: 420,
      height: 160,
      contract: 1,
    });
  });

  it("uses safe defaults when the header is missing or odd", () => {
    const h = parseSkinHeader(".ta-widget{}", "my-skin.css");
    expect(h.name).toBe("my-skin");
    expect([h.width, h.height]).toEqual([380, 140]);
    expect(h.contract).toBe(1);
  });

  it("keeps the size inside sane limits", () => {
    const h = parseSkinHeader("/* @size 5000x2 */");
    expect(h.width).toBe(900);
    expect(h.height).toBe(48);
  });
});

describe("sanitizeCss", () => {
  it("leaves ordinary css alone", () => {
    const css = ".ta-title { color: red; background: url(data:image/png;base64,AA==); }";
    expect(sanitizeCss(css)).toEqual({ css, dropped: [] });
  });

  it("removes @import and remote urls and says so", () => {
    const r = sanitizeCss(`@import url("https://x.test/a.css");
.a { background: url(https://x.test/p.png) center; }
.b { background-image: url('asset:grain.png'); }`);
    expect(r.css).not.toContain("x.test");
    expect(r.css).toContain("asset:grain.png");
    expect(r.dropped.length).toBe(2);
  });

  it("catches escaped url( and image-set with bare strings", () => {
    const r = sanitizeCss(`.a { background: u\\72l(https://x.test/a.png); }
.b { background: image-set("https://x.test/b.png" 1x); }`);
    expect(r.css).not.toContain("x.test");
    expect(r.dropped.length).toBe(2);
  });
});

describe("packs", () => {
  const good = {
    format: "tonearm-skin",
    version: 1,
    name: "Grain",
    css: ".ta-widget { background: url(asset:grain.png); }",
    assets: { "grain.png": PNG },
  };

  it("accepts a valid pack", () => {
    const r = parsePack(JSON.stringify(good));
    expect(r.ok && r.pack.name).toBe("Grain");
  });

  it("rejects assets of an unknown type", () => {
    const r = parsePack(JSON.stringify({ ...good, assets: { "x.exe": "data:application/x-msdownload;base64,AA==" } }));
    expect(r.ok).toBe(false);
  });

  it("rejects asset names with paths", () => {
    const r = parsePack(JSON.stringify({ ...good, assets: { "../x.png": PNG } }));
    expect(r.ok).toBe(false);
  });

  it("rejects things that are not packs", () => {
    expect(parsePack("not json").ok).toBe(false);
    expect(parsePack(JSON.stringify({ name: "x" })).ok).toBe(false);
  });

  it("round-trips through makePack", () => {
    const json = makePack({ name: "Grain", author: "Ada", css: good.css, width: 380, height: 140, assets: good.assets });
    const r = parsePack(json);
    expect(r.ok && r.pack.assets).toEqual(good.assets);
  });
});

describe("rewriteAssets", () => {
  it("points asset: urls at loaded files and blanks unknown ones", () => {
    const css = `a{background:url("asset:grain.png")} b{background:url(asset:gone.png)}`;
    expect(rewriteAssets(css, { "grain.png": "blob:x/1" })).toBe(`a{background:url("blob:x/1")} b{background:none}`);
  });
});

describe("hoistFonts", () => {
  it("moves @font-face out and gives the family a skin-specific name", () => {
    const css = `@font-face { font-family: "Pixel"; src: url(asset:pixel.woff2); }
.ta-title { font-family: "Pixel", monospace; }
.ta-artist { font: 12px Pixel; }`;
    const r = hoistFonts(css, "retro");
    expect(r.fontCss).toContain('font-family: "ta-retro-Pixel"');
    expect(r.css).not.toContain("@font-face");
    expect(r.css).toContain('"ta-retro-Pixel", monospace');
    expect(r.css).toContain('12px "ta-retro-Pixel"');
  });
});
