import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runPlugin } from "./vm-harness";

const INIT = { t: "init", id: "demo", locale: "tr", storage: { count: 2 }, settings: { show: "artist" } };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("PRELUDE", () => {
  it("removes network, script loading and storage APIs before the plugin runs", () => {
    const w = runPlugin(`
      tonearm.log(typeof fetch, typeof importScripts, typeof XMLHttpRequest, typeof indexedDB,
        typeof caches, typeof WebSocket, typeof Notification, typeof postMessage,
        typeof navigator.storage, typeof navigator.locks, defined(self, "fetch"), defined(navigator, "storage"));
      function defined(o, name) {
        for (; o; o = Object.getPrototypeOf(o)) if (Object.getOwnPropertyDescriptor(o, name)) return true;
        return false;
      }
    `);
    expect(w.of("log")[0]?.message).toBe(
      "undefined undefined undefined undefined undefined undefined undefined undefined undefined undefined false false",
    );
    expect(w.run("navigator.userAgent")).toBe("test");
  });

  it("installs a frozen tonearm global that cannot be replaced", () => {
    const w = runPlugin(`
      tonearm.slot = function () {};
      tonearm.extra = 1;
      tonearm.storage.set = null;
      self.tonearm = {};
    `);
    expect(w.error).toBeUndefined();
    expect(w.run("Object.isFrozen(tonearm) && Object.isFrozen(tonearm.storage)")).toBe(true);
    expect(w.run("typeof tonearm.slot === 'function' && tonearm.extra === undefined")).toBe(true);
    expect(w.run("typeof tonearm.storage.set")).toBe("function");
  });

  it("posts ready after the first synchronous run", () => {
    const w = runPlugin(`tonearm.slot("first");`);
    expect(w.posted.map((m) => m.t)).toEqual(["slot", "ready"]);
    expect(w.run("typeof __tonearmReady")).toBe("undefined");
  });

  it("does not post ready when the plugin throws on its first run", () => {
    const w = runPlugin(`throw new Error("nope");`);
    expect(w.error).toBeDefined();
    expect(w.of("ready")).toEqual([]);
    expect(w.of("log")[0]).toMatchObject({ level: "error", message: expect.stringContaining("nope") });
  });

  it("answers ping with pong", () => {
    const w = runPlugin("");
    w.send({ t: "ping", n: 7 });
    expect(w.of("pong")).toEqual([{ t: "pong", n: 7 }]);
  });

  it("exposes id, locale, storage and settings from init", () => {
    const w = runPlugin(`
      tonearm.settings({
        show: { type: "select", label: "Show", options: [{ value: "today", label: "Today" }, { value: "artist", label: "Artist" }], default: "today" },
        album: { type: "boolean", label: "Album", default: true },
      });
    `);
    w.send(INIT);
    expect(w.run("[tonearm.id, tonearm.locale, tonearm.storage.get('count')]")).toEqual(["demo", "tr", 2]);
    expect(w.run("[tonearm.setting('show'), tonearm.setting('album'), tonearm.setting('nope')]")).toEqual([
      "artist",
      true,
      undefined,
    ]);
    expect(w.of("settings")[0]).toMatchObject({ t: "settings", schema: { album: { default: true } } });
  });

  it("fires settings at init, on change and when the language changes, so plugins re-render", () => {
    const w = runPlugin(`
      tonearm.settings({ album: { type: "boolean", label: "Album", default: false } });
      tonearm.on("settings", function (v) { tonearm.log(JSON.stringify(v)); });
    `);
    w.send(INIT);
    w.send({ t: "settings", values: { album: true } });
    w.send({ t: "locale", locale: "en" });
    expect(w.of("log").map((m) => m.message)).toEqual([
      JSON.stringify({ album: false, show: "artist" }),
      JSON.stringify({ album: true }),
      JSON.stringify({ album: true }),
    ]);
    expect(w.run("[tonearm.setting('album'), tonearm.locale]")).toEqual([true, "en"]);
  });

  it("delivers track and playback events and supports unsubscribing", () => {
    const w = runPlugin(`
      var off = tonearm.on("track", function (t) { tonearm.log("track", t && t.title); });
      tonearm.on("playback", function (p) { tonearm.log("playback", p.state); off(); });
    `);
    w.send({ t: "track", track: { title: "Low Tide", artist: "A", album: "", source: "x", durationMs: 1 } });
    w.send({ t: "playback", playback: { state: "playing", positionMs: 0, durationMs: 1, at: 1 } });
    w.send({ t: "track", track: null });
    expect(w.of("log").map((m) => m.message)).toEqual(["track Low Tide", "playback playing"]);
  });

  it("rejects unknown events", () => {
    const w = runPlugin(`tonearm.on("cover", function () {});`);
    expect(w.error).toBeDefined();
    expect(w.of("ready")).toEqual([]);
  });

  it("posts the whole storage object once, 300 ms after the last set", () => {
    const w = runPlugin("");
    w.send(INIT);
    w.run(`tonearm.storage.set("a", 1); tonearm.storage.set("b", { c: [1, 2] }); tonearm.storage.set("count", undefined);`);
    vi.advanceTimersByTime(299);
    expect(w.of("storage")).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(w.of("storage")).toEqual([{ t: "storage", data: { a: 1, b: { c: [1, 2] } } }]);
  });

  it("returns copies from storage.get", () => {
    const w = runPlugin("");
    w.send(INIT);
    w.run(`tonearm.storage.set("list", [1]); tonearm.storage.get("list").push(2);`);
    expect(w.run("tonearm.storage.get('list')")).toEqual([1]);
  });

  it("routes handler errors, uncaught errors and rejections to the log", () => {
    const w = runPlugin(`tonearm.on("track", function () { throw new Error("bad handler"); });`);
    w.send({ t: "track", track: null });
    let prevented = false;
    w.fire("error", { message: "Uncaught TypeError: x", preventDefault: () => (prevented = true) });
    w.fire("unhandledrejection", { reason: "lost", preventDefault() {} });
    const logs = w.of("log");
    expect(logs.every((m) => m.level === "error")).toBe(true);
    expect(logs.map((m) => m.message)).toEqual([
      expect.stringContaining("bad handler"),
      "Uncaught TypeError: x",
      "Unhandled rejection: lost",
    ]);
    expect(prevented).toBe(true);
  });

  it("formats log arguments", () => {
    const w = runPlugin(`tonearm.log("n", 1, { a: true }, null);`);
    expect(w.of("log")[0]).toEqual({ t: "log", level: "info", message: 'n 1 {"a":true} null' });
  });

  it("posts slot and notify as strings", () => {
    const w = runPlugin(`tonearm.slot(12); tonearm.slot(); tonearm.notify({ title: "T", body: 3 }); tonearm.notify();`);
    expect(w.posted.slice(0, 4)).toEqual([
      { t: "slot", text: "12" },
      { t: "slot", text: "" },
      { t: "notify", title: "T", body: "3" },
      { t: "notify", title: "", body: "" },
    ]);
  });

  describe("size caps", () => {
    it("cuts slot, notify and log text before posting", () => {
      const w = runPlugin(`
        tonearm.slot("s".repeat(500));
        tonearm.notify({ title: "t".repeat(900), body: "b".repeat(900) });
        tonearm.log("l".repeat(5000));
      `);
      expect(w.of("slot")[0]?.text).toHaveLength(200);
      expect(w.of("notify")[0]).toMatchObject({ title: "t".repeat(400), body: "b".repeat(400) });
      expect(w.of("log")[0]?.message).toHaveLength(2000);
    });

    it("drops storage over 64 KB with a log line", () => {
      const w = runPlugin("");
      w.send(INIT);
      w.run(`tonearm.storage.set("big", "x".repeat(65536));`);
      vi.advanceTimersByTime(300);
      expect(w.of("storage")).toEqual([]);
      expect(w.of("log")[0]).toMatchObject({ level: "error", message: expect.stringContaining("storage") });
      w.run(`tonearm.storage.set("big", "x".repeat(65536 - 30));`);
      vi.advanceTimersByTime(300);
      expect(w.of("storage")).toHaveLength(1);
    });

    it("drops a settings schema over the limit with a log line", () => {
      const w = runPlugin(`tonearm.settings({ a: { type: "boolean", label: "x".repeat(70000), default: true } });`);
      expect(w.of("settings")).toEqual([]);
      expect(w.of("log")[0]).toMatchObject({ level: "error", message: expect.stringContaining("settings") });
    });
  });

  it("removes the legacy file system and device APIs", () => {
    const w = runPlugin(
      `tonearm.log(typeof webkitRequestFileSystem, typeof webkitRequestFileSystemSync, typeof webkitResolveLocalFileSystemURL,
        typeof navigator.usb, typeof navigator.hid, typeof navigator.serial, typeof navigator.bluetooth);`,
      {
        before: `
          globalThis.webkitRequestFileSystem = function () {};
          globalThis.webkitRequestFileSystemSync = function () {};
          globalThis.webkitResolveLocalFileSystemURL = function () {};
          ["usb", "hid", "serial", "bluetooth"].forEach(function (n) { navigator[n] = {}; });`,
      },
    );
    expect(w.of("log")[0]?.message).toBe(Array(7).fill("undefined").join(" "));
  });

  it("keeps blocking WebGL when the plugin replaces Function.prototype.call", () => {
    const w = runPlugin(`
      Function.prototype.call = function () { throw new Error("hijacked"); };
      Function.prototype.apply = function () { throw new Error("hijacked"); };
      var c = new OffscreenCanvas();
      tonearm.log(String(c.getContext("webgl")), String(c.getContext("webgl2")), JSON.stringify(c.getContext("2d")));
    `);
    expect(w.error).toBeUndefined();
    expect(w.of("log")[0]?.message).toBe('null null {"kind":"2d"}');
  });

  describe("integrity check", () => {
    it.each([
      "JSON.stringify = function () { return ''; }",
      "Object.freeze = function (o) { return o; }",
      "globalThis.postMessage = function () {}",
      "globalThis.addEventListener = function () {}",
      "globalThis.setTimeout = function () {}",
    ])("posts nothing and throws when %s", (before) => {
      const w = runPlugin(`tonearm.slot("hi");`, { before });
      expect(w.error).toBeDefined();
      expect(w.posted).toEqual([]);
    });
  });
});
