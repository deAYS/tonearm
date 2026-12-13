import { hoistFonts, parsePack, parseSkinHeader, rewriteAssets, type SkinHeader, sanitizeCss } from "../lib/skins";
import glass from "../skins/glass.css?raw";
import paper from "../skins/paper.css?raw";
import pill from "../skins/pill.css?raw";
import terminal from "../skins/terminal.css?raw";
import vinyl from "../skins/vinyl.css?raw";
import { inTauri, native } from "./bridge";

export const BUILTIN_SKINS: { id: string; css: string }[] = [
  { id: "glass", css: glass },
  { id: "vinyl", css: vinyl },
  { id: "pill", css: pill },
  { id: "paper", css: paper },
  { id: "terminal", css: terminal },
];

export interface SkinInfo {
  id: string;
  header: SkinHeader;
  builtin: boolean;
  file?: string;
}

export interface LoadedSkin extends SkinInfo {
  css: string;
  fontCss: string;
  dropped: string[];
  revoke(): void;
}

function dataUrlToBlob(url: string): Blob {
  const [head = "", body = ""] = url.split(",", 2);
  const type = /^data:([^;]+)/.exec(head)?.[1] ?? "application/octet-stream";
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type });
}

export function prepareSkin(
  info: Omit<SkinInfo, "header">,
  rawCss: string,
  assets: Record<string, string> = {},
  header?: Partial<SkinHeader>,
): LoadedSkin {
  const parsed = { ...parseSkinHeader(rawCss, info.file), ...header };
  const urls: Record<string, string> = {};
  for (const [name, data] of Object.entries(assets)) urls[name] = URL.createObjectURL(dataUrlToBlob(data));
  const clean = sanitizeCss(rawCss);
  const fonts = hoistFonts(rewriteAssets(clean.css, urls), info.id);
  return {
    ...info,
    header: parsed,
    css: fonts.css,
    fontCss: fonts.fontCss,
    dropped: clean.dropped,
    revoke: () => {
      for (const url of Object.values(urls)) URL.revokeObjectURL(url);
    },
  };
}

export const fileSkinId = (name: string) => `file:${name}`;

export async function listSkins(): Promise<SkinInfo[]> {
  const builtins = BUILTIN_SKINS.map((s) => ({ id: s.id, header: parseSkinHeader(s.css), builtin: true }));
  if (!inTauri()) return builtins;
  const files = await native.list("skins").catch(() => []);
  const user: SkinInfo[] = [];
  for (const f of files) {
    try {
      const text = await native.readText("skins", f.name);
      const header = f.name.endsWith(".json") ? packHeader(text, f.name) : parseSkinHeader(text, f.name);
      if (header) user.push({ id: fileSkinId(f.name), header, builtin: false, file: f.name });
    } catch {
      // An unreadable file is skipped; Settings shows the folder so the user can fix it.
    }
  }
  return [...builtins, ...user];
}

function packHeader(text: string, file: string): SkinHeader | null {
  const r = parsePack(text);
  if (!r.ok) return null;
  const size = /^(\d+)x(\d+)$/.exec(r.pack.size ?? "");
  const base = parseSkinHeader(r.pack.css, file);
  return {
    ...base,
    name: r.pack.name,
    author: r.pack.author ?? base.author,
    description: r.pack.description ?? base.description,
    ...(size ? { width: Number(size[1]), height: Number(size[2]) } : {}),
  };
}

export async function loadSkin(id: string): Promise<LoadedSkin> {
  const builtin = BUILTIN_SKINS.find((s) => s.id === id);
  if (builtin) return prepareSkin({ id, builtin: true }, builtin.css);
  if (id.startsWith("file:") && inTauri()) {
    const file = id.slice(5);
    const text = await native.readText("skins", file);
    if (file.endsWith(".json")) {
      const r = parsePack(text);
      if (!r.ok) throw new Error(r.error);
      const header = packHeader(text, file) ?? undefined;
      return prepareSkin({ id, builtin: false, file }, r.pack.css, r.pack.assets ?? {}, header);
    }
    return prepareSkin({ id, builtin: false, file }, text);
  }
  throw new Error(`Skin not found: ${id}`);
}
