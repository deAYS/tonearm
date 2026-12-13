import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_PLUGINS } from "./builtins";
import { parseMessage } from "./protocol";
import { runPlugin, type Sandbox } from "./vm-harness";

function source(id: string): string {
  const p = BUILTIN_PLUGINS.find((b) => b.meta.id === id);
  if (!p) throw new Error(`no built-in ${id}`);
  return p.source;
}

const TRACK = { title: "Low Tide", artist: "Marlow Field", album: "Shore", source: "Spotify", durationMs: 200_000 };

function start(id: string, opts: { locale?: string; storage?: object; settings?: object } = {}): Sandbox {
  const w = runPlugin(source(id));
  expect(w.error).toBeUndefined();
  w.send({ t: "init", id, locale: opts.locale ?? "en", storage: opts.storage ?? {}, settings: opts.settings ?? {} });
  return w;
}

function playback(state: string, positionMs = 0, durationMs = 200_000) {
  return { t: "playback", playback: { state, positionMs, durationMs, at: Date.now() } };
}

const lastSlot = (w: Sandbox) => w.of("slot").at(-1)?.text;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 13, 14, 29, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("BUILTIN_PLUGINS", () => {
  it("parses all three headers", () => {
    expect(BUILTIN_PLUGINS.map((p) => [p.meta.id, p.meta.permissions])).toEqual([
      ["listening-log", ["track", "slot"]],
      ["ends-at", ["slot"]],
      ["track-toast", ["track", "notify"]],
    ]);
    for (const { meta } of BUILTIN_PLUGINS) {
      expect(meta).toMatchObject({ author: "Tonearm", version: "1.0.0", builtin: true });
      expect(meta.name).not.toBe("");
      expect(meta.description).not.toBe("");
    }
  });

  it.each(BUILTIN_PLUGINS.map((p) => p.meta.id))("%s runs, declares valid settings and posts ready", (id) => {
    const w = runPlugin(source(id));
    expect(w.error).toBeUndefined();
    expect(w.of("ready")).toHaveLength(1);
    for (const m of w.posted) expect(parseMessage(m), JSON.stringify(m)).not.toBeNull();
    expect(w.of("settings")).toHaveLength(1);
  });
});

describe("listening-log", () => {
  const today = "2026-12-13";

  it("counts a track called constructor", () => {
    const w = start("listening-log");
    w.send({ t: "track", track: { ...TRACK, title: "constructor", artist: "" } });
    w.send(playback("playing"));
    vi.advanceTimersByTime(30_300);
    const day = (w.of("storage").at(-1) as { data: { days: Record<string, { tracks: object }> } }).data.days[today];
    expect(day?.tracks).toEqual({ constructor: 1 });
  });

  it("counts an artist called toString", () => {
    const w = start("listening-log");
    w.send({ t: "track", track: { ...TRACK, title: "hasOwnProperty", artist: "toString" } });
    w.send(playback("playing"));
    vi.advanceTimersByTime(30_300);
    const day = (w.of("storage").at(-1) as { data: { days: Record<string, { tracks: object; artists: object }> } }).data
      .days[today];
    expect(day?.artists).toEqual({ toString: 1 });
    expect(day?.tracks).toEqual({ "toString — hasOwnProperty": 1 });
  });

  function storedDays(w: Sandbox) {
    return (w.of("storage").at(-1)?.data as { days: Record<string, { plays: number; tracks: object; artists: object }> })
      ?.days;
  }

  it("counts a play after 30 seconds of playing", () => {
    const w = start("listening-log");
    w.send({ t: "track", track: TRACK });
    w.send(playback("playing"));
    vi.advanceTimersByTime(29_999);
    expect(storedDays(w)).toBeUndefined();
    vi.advanceTimersByTime(1);
    expect(lastSlot(w)).toBe("1 track today");
    vi.advanceTimersByTime(300);
    expect(storedDays(w)).toEqual({
      [today]: { plays: 1, tracks: { "Marlow Field — Low Tide": 1 }, artists: { "Marlow Field": 1 } },
    });
  });

  it("counts a short track after half its length", () => {
    const w = start("listening-log");
    w.send({ t: "track", track: { ...TRACK, durationMs: 40_000 } });
    w.send(playback("playing", 0, 40_000));
    vi.advanceTimersByTime(20_000);
    expect(lastSlot(w)).toBe("1 track today");
  });

  it("only counts time spent playing", () => {
    const w = start("listening-log");
    w.send({ t: "track", track: TRACK });
    w.send(playback("playing"));
    vi.advanceTimersByTime(20_000);
    w.send(playback("paused", 20_000));
    vi.advanceTimersByTime(60_000);
    w.send(playback("playing", 20_000));
    vi.advanceTimersByTime(9_999);
    expect(w.of("slot").filter((m) => m.text)).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(lastSlot(w)).toBe("1 track today");
  });

  it("counts once per track change", () => {
    const w = start("listening-log");
    w.send({ t: "track", track: TRACK });
    w.send(playback("playing"));
    vi.advanceTimersByTime(60_000);
    w.send({ t: "track", track: TRACK });
    vi.advanceTimersByTime(60_000);
    w.send({ t: "track", track: { ...TRACK, title: "Undertow" } });
    vi.advanceTimersByTime(30_000);
    w.send({ t: "track", track: TRACK });
    vi.advanceTimersByTime(30_000);
    vi.advanceTimersByTime(300);
    expect(storedDays(w)?.[today]).toEqual({
      plays: 3,
      tracks: { "Marlow Field — Low Tide": 2, "Marlow Field — Undertow": 1 },
      artists: { "Marlow Field": 3 },
    });
  });

  it("shows plays of this track and the top artist, in Turkish", () => {
    const stored = {
      days: { [today]: { plays: 4, tracks: { "Marlow Field — Low Tide": 2 }, artists: { "Marlow Field": 2, Kesh: 3 } } },
    };
    const w = start("listening-log", { locale: "tr", storage: stored, settings: { show: "this" } });
    w.send({ t: "track", track: TRACK });
    w.send(playback("playing"));
    vi.advanceTimersByTime(30_000);
    expect(lastSlot(w)).toBe("bugün 3. kez");
    w.send({ t: "settings", values: { show: "artist" } });
    expect(lastSlot(w)).toBe("bugün en çok: Marlow Field");
    w.send({ t: "settings", values: { show: "today" } });
    expect(lastSlot(w)).toBe("bugün 5 parça");
  });

  it("uses English ordinals", () => {
    const stored = { days: { [today]: { plays: 1, tracks: { "Marlow Field — Low Tide": 1 }, artists: {} } } };
    const w = start("listening-log", { storage: stored, settings: { show: "this" } });
    w.send({ t: "track", track: TRACK });
    w.send(playback("playing"));
    vi.advanceTimersByTime(30_000);
    expect(lastSlot(w)).toBe("2nd play today");
  });

  it("keeps 30 days and caps tracks and artists per day", () => {
    const tracks = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`A — T${i}`, i + 2]));
    const artists = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`A${i}`, i + 2]));
    const stored = {
      days: {
        "2026-11-13": { plays: 1, tracks: {}, artists: {} },
        "2026-11-14": { plays: 1, tracks: {}, artists: {} },
        [today]: { plays: 300, tracks, artists },
      },
    };
    const w = start("listening-log", { storage: stored });
    w.send({ t: "track", track: { ...TRACK, artist: "New", title: "Song" } });
    w.send(playback("playing"));
    vi.advanceTimersByTime(30_300);
    const days = storedDays(w)!;
    expect(Object.keys(days).sort()).toEqual(["2026-11-14", today]);
    const day = days[today]!;
    expect(Object.keys(day.tracks)).toHaveLength(200);
    expect(Object.keys(day.artists)).toHaveLength(100);
    expect(day.tracks).toMatchObject({ "New — Song": 1 });
    expect(day.tracks).not.toHaveProperty("A — T0");
    expect(day.artists).toMatchObject({ New: 1 });
    expect(day.artists).not.toHaveProperty("A0");
  });
});

describe("ends-at", () => {
  it("shows the clock time the track ends", () => {
    const w = start("ends-at");
    w.send(playback("playing", 20_000, 200_000));
    const end = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" }).format(
      new Date(2026, 11, 13, 14, 32, 0),
    );
    expect(lastSlot(w)).toBe(`ends ${end}`);
  });

  it("speaks Turkish", () => {
    const w = start("ends-at", { locale: "tr" });
    w.send(playback("playing", 20_000, 200_000));
    expect(lastSlot(w)).toBe("14:32'de biter");
    w.send(playback("playing", 0, 240_000));
    expect(lastSlot(w)).toBe("14:33'te biter");
    w.send(playback("playing", 0, 66_000));
    expect(lastSlot(w)).toBe("14:30'da biter");
  });

  it("is empty when paused or the length is unknown", () => {
    const w = start("ends-at");
    w.send(playback("playing", 0, 200_000));
    w.send(playback("paused", 0, 200_000));
    expect(lastSlot(w)).toBe("");
    w.send(playback("playing", 0, 0));
    expect(lastSlot(w)).toBe("");
  });

  it("can show the time left instead, and counts down", () => {
    const w = start("ends-at", { settings: { seconds: true } });
    w.send(playback("playing", 8_000, 200_000));
    expect(lastSlot(w)).toBe("3:12 left");
    vi.advanceTimersByTime(2000);
    expect(lastSlot(w)).toBe("3:10 left");
    w.send({ t: "locale", locale: "tr" });
    vi.advanceTimersByTime(1000);
    expect(lastSlot(w)).toBe("3:09 kaldı");
  });
});

describe("track-toast", () => {
  it("notifies once a new track has played for 3 seconds", () => {
    const w = start("track-toast");
    w.send({ t: "track", track: TRACK });
    w.send(playback("playing"));
    vi.advanceTimersByTime(2999);
    expect(w.of("notify")).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(w.of("notify")).toEqual([{ t: "notify", title: "Low Tide", body: "Marlow Field" }]);
    w.send({ t: "track", track: TRACK });
    vi.advanceTimersByTime(10_000);
    expect(w.of("notify")).toHaveLength(1);
  });

  it("adds the album when the setting is on", () => {
    const w = start("track-toast", { settings: { album: true } });
    w.send({ t: "track", track: TRACK });
    w.send(playback("playing"));
    vi.advanceTimersByTime(3000);
    expect(w.of("notify")[0]).toMatchObject({ body: "Marlow Field · Shore" });
  });

  it("skips tracks that are skipped or paused within 3 seconds", () => {
    const w = start("track-toast");
    w.send({ t: "track", track: TRACK });
    w.send(playback("playing"));
    vi.advanceTimersByTime(2000);
    w.send({ t: "track", track: { ...TRACK, title: "Undertow" } });
    vi.advanceTimersByTime(2000);
    w.send(playback("paused"));
    vi.advanceTimersByTime(10_000);
    expect(w.of("notify")).toEqual([]);
    w.send(playback("playing"));
    vi.advanceTimersByTime(3000);
    expect(w.of("notify")).toEqual([{ t: "notify", title: "Undertow", body: "Marlow Field" }]);
  });
});
