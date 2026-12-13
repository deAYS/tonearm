import { describe, expect, it } from "vitest";
import { MAX_MESSAGE, parseMessage } from "./protocol";

const schema = {
  show: {
    type: "select",
    label: { en: "Show", tr: "Göster" },
    options: [
      { value: "today", label: "Today" },
      { value: "artist", label: { en: "Artist" } },
    ],
    default: "today",
  },
  seconds: { type: "boolean", label: "Seconds", default: false },
  volume: { type: "number", label: "Volume", min: 0, max: 10, step: 0.5, default: 5 },
};

describe("parseMessage", () => {
  it.each([
    { t: "ready" },
    { t: "pong", n: 3 },
    { t: "slot", text: "12 tracks today" },
    { t: "notify", title: "Low Tide", body: "Marlow Field" },
    { t: "storage", data: { days: { "2026-12-13": { plays: 1 } } } },
    { t: "settings", schema },
    { t: "log", level: "info", message: "hello" },
    { t: "log", level: "error", message: "boom" },
  ])("accepts %j", (msg) => {
    expect(parseMessage(msg)).toEqual(msg);
  });

  it.each([
    { t: "ready", extra: 1 },
    { t: "slot", text: "x", html: "<b>x</b>" },
    { t: "notify", title: "a", body: "b", icon: "x.png" },
    { t: "settings", schema: { a: { type: "boolean", label: "A", default: true, extra: 1 } } },
    { t: "settings", schema: { a: { type: "boolean", label: { en: "A", de: "A" }, default: true } } },
  ])("rejects unknown keys in %j", (msg) => {
    expect(parseMessage(msg)).toBeNull();
  });

  it.each([
    null,
    undefined,
    "ready",
    42,
    [],
    {},
    { t: "eval", code: "1" },
    { t: "pong", n: "1" },
    { t: "pong", n: Number.NaN },
    { t: "slot", text: 5 },
    { t: "log", level: "warn", message: "x" },
    { t: "storage", data: [] },
  ])("rejects %j", (msg) => {
    expect(parseMessage(msg)).toBeNull();
  });

  it("rejects messages larger than 64 KB", () => {
    const fits = { t: "slot", text: "x".repeat(MAX_MESSAGE - 30) };
    const big = { t: "slot", text: "x".repeat(MAX_MESSAGE) };
    expect(parseMessage(fits)).not.toBeNull();
    expect(parseMessage(big)).toBeNull();
  });

  it("rejects values that cannot be turned into JSON", () => {
    const loop: Record<string, unknown> = { t: "storage" };
    loop.data = loop;
    expect(parseMessage(loop)).toBeNull();
    expect(parseMessage({ t: "storage", data: { n: 1n } })).toBeNull();
  });

  describe("settings schema", () => {
    const bad: [string, unknown][] = [
      ["an unknown type", { a: { type: "color", label: "A", default: "#fff" } }],
      ["a wrong default type", { a: { type: "boolean", label: "A", default: "yes" } }],
      ["a select default that is not an option", { a: { ...schema.show, default: "never" } }],
      ["a select without options", { a: { ...schema.show, options: [] } }],
      ["a number with min above max", { a: { ...schema.volume, min: 10, max: 0 } }],
      ["a number default out of range", { a: { ...schema.volume, default: 11 } }],
      ["a zero step", { a: { ...schema.volume, step: 0 } }],
      ["a label without English", { a: { type: "boolean", label: { tr: "A" }, default: true } }],
      ["a bad key", { "a b": { type: "boolean", label: "A", default: true } }],
      [
        "more than 12 keys",
        Object.fromEntries(
          Array.from({ length: 13 }, (_, i) => [`k${i}`, { type: "boolean", label: "K", default: true }]),
        ),
      ],
    ];

    it.each(bad)("rejects %s", (_, s) => {
      expect(parseMessage({ t: "settings", schema: s })).toBeNull();
    });

    it("accepts 12 keys", () => {
      const s = Object.fromEntries(
        Array.from({ length: 12 }, (_, i) => [`k${i}`, { type: "boolean", label: "K", default: true }]),
      );
      expect(parseMessage({ t: "settings", schema: s })).not.toBeNull();
    });
  });
});
