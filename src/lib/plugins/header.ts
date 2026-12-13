export type Permission = "track" | "slot" | "notify";

export const PERMISSIONS: readonly Permission[] = ["track", "slot", "notify"];

export interface PluginMeta {
  id: string;
  name: string;
  description: string;
  author: string;
  version: string;
  permissions: Permission[];
  builtin: boolean;
  file?: string;
}

export type HeaderResult = { ok: true; meta: PluginMeta } | { ok: false; error: string };

const ID = /^[a-z0-9][a-z0-9-]{1,39}$/;
const RESERVED = /tonearm|windows|microsoft/;
const HIDDEN = /\p{Cf}|\u034F|\u115F|\u1160|\u3164|\uFFA0|\u00AD|[\uFFF9-\uFFFB]|[\u{E0000}-\u{E007F}]/u;

// Lowercase Cyrillic and Greek letters that pass for Latin ones.
const LOOKALIKES: Record<string, string> = {
  "а": "a", "в": "b", "е": "e", "к": "k", "м": "m", "н": "h", "о": "o", "п": "n", "р": "p",
  "с": "c", "т": "t", "у": "y", "х": "x", "г": "r", "і": "i", "ї": "i", "ј": "j", "ѕ": "s",
  "һ": "h", "ԁ": "d", "ԛ": "q", "ԝ": "w", "ѡ": "w",
  "α": "a", "β": "b", "ε": "e", "ι": "i", "κ": "k", "μ": "m", "η": "n", "ν": "v", "ο": "o",
  "ρ": "p", "τ": "t", "υ": "u", "χ": "x", "ω": "w", "ς": "c",
};

function isReserved(name: string): boolean {
  const key = name
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();
  const latin = Array.from(key, (ch) => LOOKALIKES[ch] ?? ch).join("");
  return RESERVED.test(key) || RESERVED.test(latin);
}
const KEYS = ["id", "name", "description", "author", "version", "permissions"] as const;
type Key = (typeof KEYS)[number];

function isInvisible(cp: number): boolean {
  return (
    cp <= 0x1f ||
    (cp >= 0x7f && cp <= 0x9f) ||
    cp === 0x061c ||
    cp === 0x180e ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x2069) ||
    cp === 0xfeff
  );
}

const BREAKS = new Set([0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x85]);

/** Makes untrusted text safe to show on one line: no controls, no bidi tricks, no invisible characters. */
export function cleanText(s: string, max: number): string {
  let out = "";
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    if (BREAKS.has(cp)) out += " ";
    else if (!isInvisible(cp) && !HIDDEN.test(ch)) out += ch;
  }
  const points = Array.from(out.replace(/\s+/g, " ").trim());
  return points.slice(0, Math.max(0, max)).join("").trim();
}

function headerLines(src: string): string[] {
  const lines = src.replace(/^﻿/, "").split(/\r?\n/);
  const out: string[] = [];
  let started = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!started && line === "") continue;
    if (!line.startsWith("//")) break;
    started = true;
    out.push(line);
  }
  return out;
}

export function parsePluginHeader(src: string, opts: { builtin: boolean; file?: string }): HeaderResult {
  const fields: Partial<Record<Key, string>> = {};
  for (const line of headerLines(src)) {
    const m = /^\/\/\s*@([A-Za-z]+)(?:\s+(.*))?$/.exec(line);
    if (!m) continue;
    const key = m[1] as Key;
    if (!KEYS.includes(key)) continue;
    if (fields[key] !== undefined) return { ok: false, error: `@${key} appears more than once` };
    fields[key] = (m[2] ?? "").trim();
  }

  const id = fields.id ?? "";
  if (!id) return { ok: false, error: "missing @id" };
  if (!ID.test(id)) {
    return { ok: false, error: `@id "${cleanText(id, 40)}" must be 2-40 lowercase letters, digits or dashes` };
  }

  const name = cleanText(fields.name ?? "", 40);
  if (!name) return { ok: false, error: "missing @name" };
  if (!opts.builtin && isReserved(name)) {
    return { ok: false, error: `@name "${name}" may not contain Tonearm, Windows or Microsoft` };
  }

  const version = cleanText(fields.version ?? "", 20);
  if (!version) return { ok: false, error: "missing @version" };

  const permissions: Permission[] = [];
  for (const p of (fields.permissions ?? "").split(/[\s,]+/)) {
    if (!p) continue;
    if (!(PERMISSIONS as readonly string[]).includes(p)) {
      return { ok: false, error: `unknown permission "${cleanText(p, 20)}"` };
    }
    if (!permissions.includes(p as Permission)) permissions.push(p as Permission);
  }

  const meta: PluginMeta = {
    id,
    name,
    description: cleanText(fields.description ?? "", 200),
    author: cleanText(fields.author ?? "", 40),
    version,
    permissions,
    builtin: opts.builtin,
  };
  if (opts.file !== undefined) meta.file = opts.file;
  return { ok: true, meta };
}
