/** Strips control, bidi-override and zero-width characters, collapses spaces and cuts to `max`. */
export function cleanName(s: string, max: number): string {
  const cleaned = s
    // biome-ignore lint/suspicious/noControlCharactersInRegex: removing control characters is the point
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return [...cleaned].slice(0, max).join("");
}
