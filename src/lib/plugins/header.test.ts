import { describe, expect, it } from "vitest";
import { cleanText, parsePluginHeader } from "./header";

const HEADER = [
  "// @id listening-log",
  "// @name Listening log",
  "// @description Counts what you play.",
  "// @author Someone",
  "// @version 1.2.0",
  "// @permissions track, slot",
  "",
  "tonearm.slot('hi');",
].join("\n");

function withLine(key: string, value: string): string {
  return HEADER.replace(new RegExp(`// @${key} .*`), `// @${key} ${value}`);
}

describe("parsePluginHeader", () => {
  it("reads a valid header", () => {
    const r = parsePluginHeader(HEADER, { builtin: false, file: "log.plugin.js" });
    expect(r).toEqual({
      ok: true,
      meta: {
        id: "listening-log",
        name: "Listening log",
        description: "Counts what you play.",
        author: "Someone",
        version: "1.2.0",
        permissions: ["track", "slot"],
        builtin: false,
        file: "log.plugin.js",
      },
    });
  });

  it("allows an empty permission list", () => {
    const r = parsePluginHeader(withLine("permissions", "").replace("@permissions ", "@permissions"), {
      builtin: false,
    });
    expect(r.ok && r.meta.permissions).toEqual([]);
    expect(r.ok && "file" in r.meta).toBe(false);
  });

  it("treats a missing permissions line as no permissions", () => {
    const src = HEADER.replace(/\/\/ @permissions.*\n/, "");
    const r = parsePluginHeader(src, { builtin: false });
    expect(r.ok && r.meta.permissions).toEqual([]);
  });

  it("accepts a byte order mark and leading blank lines", () => {
    const r = parsePluginHeader(`﻿\n\n${HEADER}`, { builtin: false });
    expect(r.ok).toBe(true);
  });

  it("skips other comment lines such as a reference directive", () => {
    const r = parsePluginHeader(`/// <reference path="tonearm-plugin.d.ts" />\n// Notes\n${HEADER}`, { builtin: false });
    expect(r.ok && r.meta.id).toBe("listening-log");
  });

  it("only reads the leading comment block", () => {
    const src = ["// @id a-plugin", "// @name A", "// @version 1", "x();", "// @permissions notify"].join("\n");
    const r = parsePluginHeader(src, { builtin: false });
    expect(r.ok && r.meta.permissions).toEqual([]);
  });

  it.each(["A-plugin", "-plugin", "a", "a_b", "a".repeat(41), "plug in"])("rejects the id %j", (id) => {
    const r = parsePluginHeader(withLine("id", id), { builtin: false });
    expect(r.ok).toBe(false);
  });

  it("rejects a missing id, name or version", () => {
    for (const key of ["id", "name", "version"]) {
      const src = HEADER.replace(new RegExp(`// @${key} .*\\n`), "");
      const r = parsePluginHeader(src, { builtin: false });
      expect(r.ok, key).toBe(false);
    }
  });

  it("rejects an unknown permission", () => {
    const r = parsePluginHeader(withLine("permissions", "track backdrop"), { builtin: false });
    expect(r).toEqual({ ok: false, error: expect.stringContaining("backdrop") });
  });

  it("rejects a repeated key", () => {
    const r = parsePluginHeader(`// @permissions slot\n${HEADER}`, { builtin: false });
    expect(r.ok).toBe(false);
  });

  it("removes duplicate permissions", () => {
    const r = parsePluginHeader(withLine("permissions", "slot slot,notify"), { builtin: false });
    expect(r.ok && r.meta.permissions).toEqual(["slot", "notify"]);
  });

  it.each(["Tonearm helper", "WINDOWS update", "Microsoft Teams", "Ｔonearm"])(
    "rejects the reserved name %j for third-party plugins",
    (name) => {
      const r = parsePluginHeader(withLine("name", name), { builtin: false });
      expect(r.ok).toBe(false);
    },
  );

  it("allows a reserved name for built-ins", () => {
    const r = parsePluginHeader(withLine("name", "Tonearm clock"), { builtin: true });
    expect(r.ok && r.meta).toMatchObject({ name: "Tonearm clock", builtin: true });
  });

  it("cleans the name and rejects one that ends up empty", () => {
    const r = parsePluginHeader(withLine("name", "‮gol​   gninetsiL"), { builtin: false });
    expect(r.ok && r.meta.name).toBe("gol gninetsiL");
    expect(parsePluginHeader(withLine("name", "​⁦"), { builtin: false }).ok).toBe(false);
  });

  it.each([
    ["a soft hyphen", "Tone\u00ADarm helper"],
    ["a combining grapheme joiner", "Ton\u034Fearm"],
    ["an emoji tag character", "Ton\u{E0041}earm"],
    ["a Cyrillic capital Te", "\u0422onearm"],
    ["Cyrillic and Greek look-alikes", "W\u0456nd\u043Ew\u0455"],
    ["Greek look-alikes", "M\u03B9\u03C2r\u043Es\u043Eft"],
    ["punctuation between letters", "T.o-n_e a.r m"],
    ["full-width letters", "\uFF34\uFF4F\uFF4E\uFF45\uFF41\uFF52\uFF4D"],
  ])("rejects a reserved name hidden with %s for third-party plugins", (_, name) => {
    expect(parsePluginHeader(withLine("name", name), { builtin: false }).ok).toBe(false);
    expect(parsePluginHeader(withLine("name", name), { builtin: true }).ok).toBe(true);
  });

  it("rejects names made only of filler characters", () => {
    for (const name of ["\u3164\u3164", "\u115F\u1160", "\uFFA0", "\u00AD\u034F"]) {
      expect(parsePluginHeader(withLine("name", name), { builtin: false }).ok).toBe(false);
    }
  });

  it("cuts long names to 40 characters", () => {
    const r = parsePluginHeader(withLine("name", "x".repeat(60)), { builtin: false });
    expect(r.ok && r.meta.name).toBe("x".repeat(40));
  });
});

describe("cleanText", () => {
  it("strips bidi overrides, isolates and marks", () => {
    expect(cleanText("a‪b‫c‬d‭e‮f⁦g⁧h⁨i⁩j‎k‏l", 100)).toBe(
      "abcdefghijkl",
    );
  });

  it("strips zero-width characters", () => {
    expect(cleanText("a​b‌c‍d⁠e﻿f", 100)).toBe("abcdef");
  });

  it("strips control characters and turns line breaks into spaces", () => {
    expect(cleanText("a\u0000b\u0007c\u001Bd\u007Fe\u0080f\u009Fg", 100)).toBe("abcdefg");
    expect(cleanText("one\ntwo\r\nthree\tfour", 100)).toBe("one two three four");
  });

  it("collapses whitespace and trims", () => {
    expect(cleanText("   lots   of   space  ", 100)).toBe("lots of space");
  });

  it("cuts to whole code points", () => {
    expect(cleanText("ab\u{1F600}cd", 3)).toBe("ab\u{1F600}");
    expect(cleanText("abc def", 4)).toBe("abc");
  });

  it("strips format characters, fillers and tag characters", () => {
    expect(cleanText("a\u00ADb\u034Fc\u115Fd\u1160e\u3164f\uFFA0g\uFFF9h\uFFFBi\u{E0041}j\u0600k", 100)).toBe("abcdefghijk");
  });
});
