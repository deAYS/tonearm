import { z } from "zod";
import { cleanName } from "./text";

export const CONTRACT = 1;
export const DEFAULT_SIZE = { width: 380, height: 140 };
const MIN_SIDE = 48;
const MAX_SIDE = 900;

export interface SkinHeader {
  name: string;
  author: string;
  description: string;
  version: string;
  width: number;
  height: number;
  contract: number;
}

const clampSide = (n: number) => Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.round(n)));

export function parseSkinHeader(css: string, fileName?: string): SkinHeader {
  const comment = /^\s*\/\*([\s\S]*?)\*\//.exec(css)?.[1] ?? "";
  const tags: Record<string, string> = {};
  for (const m of comment.matchAll(/@(\w+)[ \t]+([^\n\r]*)/g)) {
    tags[m[1]!.toLowerCase()] = m[2]!.replace(/\*\/?$/, "").trim();
  }
  const size = /^(\d+)\s*x\s*(\d+)$/i.exec(tags.size ?? "");
  const fallbackName = fileName?.replace(/(\.tonearm-skin\.json|\.css)$/i, "") || "Untitled skin";
  return {
    name: cleanName(tags.name ?? "", 60) || fallbackName,
    author: cleanName(tags.author ?? "", 60),
    description: cleanName(tags.description ?? "", 140),
    version: cleanName(tags.version ?? "", 20),
    width: size ? clampSide(Number(size[1])) : DEFAULT_SIZE.width,
    height: size ? clampSide(Number(size[2])) : DEFAULT_SIZE.height,
    contract: Number.parseInt(tags.contract ?? "", 10) || CONTRACT,
  };
}

const unescapeCss = (s: string) =>
  s
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/\\(.)/g, "$1");

const LOCAL_URL = /^(data:|asset:|blob:)/i;
const URL_RE = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
const short = (s: string) => (s.trim().length > 80 ? `${s.trim().slice(0, 77)}...` : s.trim());

/**
 * Removes what would load files from outside the skin. The content security policy blocks
 * these anyway; this pass exists so skin authors see what was dropped and why.
 */
export function sanitizeCss(css: string): { css: string; dropped: string[] } {
  const dropped: string[] = [];
  const chunks = css.split(/(?<=[;{}])/);
  const out = chunks.map((chunk) => {
    const plain = unescapeCss(chunk).toLowerCase();
    const closing = chunk.trimEnd().endsWith("}") ? "}" : "";
    if (/^\s*@import\b/.test(plain)) {
      dropped.push(short(chunk));
      return closing;
    }
    if (/image-set\([^)]*(https?:|\/\/)/.test(plain)) {
      dropped.push(short(chunk));
      return closing;
    }
    let replaced = false;
    const next = chunk.replace(URL_RE, (m, _q, target: string) => {
      if (LOCAL_URL.test(target.trim())) return m;
      replaced = true;
      return "none";
    });
    const stillRemote = [...unescapeCss(next).matchAll(URL_RE)].some((m) => !LOCAL_URL.test(m[2]!.trim()));
    if (stillRemote) {
      dropped.push(short(chunk));
      return closing;
    }
    if (replaced) dropped.push(short(chunk));
    return next;
  });
  return { css: out.join(""), dropped };
}

export function rewriteAssets(css: string, urls: Record<string, string>): string {
  return css.replace(/url\(\s*(['"]?)asset:([^'")]+)\1\s*\)/gi, (_m, _q, name: string) => {
    const url = urls[name.trim()];
    return url ? `url("${url}")` : "none";
  });
}

/**
 * Chromium ignores @font-face inside a shadow root, so fonts go to the document with a
 * name unique to the skin.
 */
export function hoistFonts(css: string, skinId: string): { css: string; fontCss: string } {
  const prefix = `ta-${skinId.toLowerCase().replace(/[^a-z0-9-]/g, "-")}-`;
  const families: string[] = [];
  const blocks: string[] = [];
  const rest = css.replace(/@font-face\s*\{[^}]*\}/gi, (block) => {
    const m = /font-family\s*:\s*(['"]?)([^;'"}]+)\1/i.exec(block);
    const family = m?.[2]?.trim();
    if (!family) return "";
    families.push(family);
    blocks.push(block.replace(/font-family\s*:\s*[^;}]+/i, `font-family: "${prefix}${family}"`));
    return "";
  });
  const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const renamed = rest.replace(/(font(?:-family)?\s*:)([^;}]*)/gi, (_m, prop: string, value: string) => {
    let v = value;
    for (const family of families) {
      const name = `"${prefix}${family}"`;
      v = v.replace(new RegExp(`(['"])${escaped(family)}\\1`, "g"), name);
      v = v.replace(new RegExp(`(?<![-\\w"'])${escaped(family)}(?![-\\w"'])`, "g"), name);
    }
    return prop + v;
  });
  return { css: renamed, fontCss: blocks.join("\n") };
}

const ASSET_NAME = /^[a-z0-9][a-z0-9_-]{0,39}\.(png|jpe?g|webp|gif|svg|woff2)$/i;
const DATA_URL = /^data:(image\/(png|jpeg|webp|gif|svg\+xml)|font\/woff2);base64,[A-Za-z0-9+/]+=*$/;

const PackSchema = z
  .object({
    format: z.literal("tonearm-skin"),
    version: z.literal(1),
    name: z.string().min(1).max(60),
    author: z.string().max(60).optional(),
    description: z.string().max(140).optional(),
    css: z.string().max(512_000),
    size: z
      .string()
      .regex(/^\d{2,3}x\d{2,3}$/)
      .optional(),
    assets: z
      .record(z.string().regex(ASSET_NAME), z.string().max(2_800_000).regex(DATA_URL))
      .refine((a) => Object.keys(a).length <= 24, "At most 24 assets.")
      .optional(),
  })
  .strict();

export type Pack = z.infer<typeof PackSchema>;

export function parsePack(json: string): { ok: true; pack: Pack } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: "This file is not JSON." };
  }
  const r = PackSchema.safeParse(raw);
  if (!r.success) {
    const issue = r.error.issues[0];
    return { ok: false, error: `Not a Tonearm skin: ${issue?.path.join(".") || "file"} ${issue?.message ?? ""}`.trim() };
  }
  return { ok: true, pack: r.data };
}

export function makePack(skin: {
  name: string;
  author?: string;
  description?: string;
  css: string;
  width: number;
  height: number;
  assets?: Record<string, string>;
}): string {
  const pack: Pack = {
    format: "tonearm-skin",
    version: 1,
    name: skin.name,
    ...(skin.author ? { author: skin.author } : {}),
    ...(skin.description ? { description: skin.description } : {}),
    css: skin.css,
    size: `${skin.width}x${skin.height}`,
    ...(skin.assets && Object.keys(skin.assets).length ? { assets: skin.assets } : {}),
  };
  return JSON.stringify(pack, null, 2);
}
