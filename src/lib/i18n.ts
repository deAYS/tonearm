import { createSignal } from "solid-js";
import { TR } from "../i18n/tr";

export type Lang = "en" | "tr";

const [lang, setLang] = createSignal<Lang>("en");
export { lang };

export function systemLanguage(): Lang {
  const list = typeof navigator === "undefined" ? [] : (navigator.languages ?? [navigator.language]);
  return list.some((l) => l?.toLowerCase().startsWith("tr")) ? "tr" : "en";
}

export function setLanguage(choice: "system" | Lang) {
  const next = choice === "system" ? systemLanguage() : choice;
  setLang(next);
  if (typeof document !== "undefined") document.documentElement.lang = next;
}

/** English text is the key. `{name}` placeholders are filled from `vars`. */
export function t(key: string, vars?: Record<string, string | number>): string {
  const text = lang() === "tr" ? (TR[key] ?? key) : key;
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;
}

/** Locale-aware upper case: Turkish "i" becomes "İ", not "I". */
export const upper = (s: string) => s.toLocaleUpperCase(lang());
