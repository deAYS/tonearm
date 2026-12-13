import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TR } from "../i18n/tr";
import { setLanguage, t, upper } from "./i18n";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "i18n" ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("i18n", () => {
  it("fills placeholders", () => {
    setLanguage("en");
    expect(t("{n} tracks", { n: 3 })).toBe("3 tracks");
  });

  it("falls back to English for a missing Turkish string", () => {
    setLanguage("tr");
    expect(t("no such string")).toBe("no such string");
    setLanguage("en");
  });

  it("upper-cases with Turkish rules in Turkish", () => {
    setLanguage("tr");
    expect(upper("istanbul ırmak")).toBe("İSTANBUL IRMAK");
    setLanguage("en");
    expect(upper("istanbul")).toBe("ISTANBUL");
  });

  it("has Turkish for every string passed to t()", () => {
    const missing = new Set<string>();
    for (const file of sources(join(__dirname, ".."))) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) {
        const key = JSON.parse(`"${m[1]}"`) as string;
        if (!(key in TR)) missing.add(key);
      }
    }
    expect([...missing]).toEqual([]);
  });
});
