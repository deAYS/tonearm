import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Permission, PluginMeta } from "./header";
import {
  defaultCreateWorker,
  type HostCallbacks,
  type Playback,
  PluginHost,
  STORAGE_MAX,
  type Track,
  type WorkerLike,
} from "./host";
import { PRELUDE } from "./prelude";

class FakeWorker implements WorkerLike {
  sent: Record<string, unknown>[] = [];
  terminated = false;
  autoPong = true;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(readonly source: string) {}
  postMessage(m: unknown) {
    const msg = m as Record<string, unknown>;
    this.sent.push(msg);
    if (this.autoPong && msg.t === "ping") this.emit({ t: "pong", n: msg.n });
  }
  terminate() {
    this.terminated = true;
  }
  emit(data: unknown) {
    this.onmessage?.({ data });
  }
  of(t: string) {
    return this.sent.filter((m) => m.t === t);
  }
}

function meta(id: string, permissions: Permission[], name = "Demo"): PluginMeta {
  return { id, name, description: "", author: "", version: "1", permissions, builtin: false };
}

const INIT = { locale: "en" as const, storage: { a: 1 }, settings: {} };
const TRACK: Track = { title: "Low Tide", artist: "Marlow Field", album: "Shore", source: "Spotify", durationMs: 200_000 };
const PLAYBACK: Playback = { state: "playing", positionMs: 1000, durationMs: 200_000, at: 5 };

let workers: FakeWorker[];
let cb: { [K in keyof HostCallbacks]: ReturnType<typeof vi.fn> };
let host: PluginHost;

function start(id: string, permissions: Permission[], ready = true): FakeWorker {
  host.start(meta(id, permissions), `/* ${id} */`, INIT);
  const w = workers.at(-1)!;
  if (ready) w.emit({ t: "ready" });
  return w;
}

beforeEach(() => {
  vi.useFakeTimers();
  workers = [];
  cb = { slot: vi.fn(), notify: vi.fn(), log: vi.fn(), storageSave: vi.fn(), schema: vi.fn(), failed: vi.fn() };
  host = new PluginHost(cb as unknown as HostCallbacks, (src) => {
    const w = new FakeWorker(src);
    workers.push(w);
    return w;
  });
});

afterEach(() => {
  host.dispose();
  vi.useRealTimers();
});

describe("PluginHost", () => {
  it("starts a worker with the plugin source and sends init", () => {
    const w = start("demo", ["slot"]);
    expect(w.source).toBe("/* demo */");
    expect(w.sent[0]).toEqual({ t: "init", id: "demo", locale: "en", storage: { a: 1 }, settings: {} });
    expect(host.running()).toEqual(["demo"]);
  });

  it("sends the last known track and playback to a plugin that starts later", () => {
    host.track(TRACK);
    host.playback(PLAYBACK);
    const withTrack = start("a", ["track"]);
    const without = start("b", []);
    expect(withTrack.sent.map((m) => m.t)).toEqual(["init", "track", "playback"]);
    expect(without.sent.map((m) => m.t)).toEqual(["init", "playback"]);
  });

  it("sends track only to plugins with the track permission, playback to all", () => {
    const a = start("a", ["track"]);
    const b = start("b", ["slot"]);
    host.track(TRACK);
    host.track(null);
    host.playback(PLAYBACK);
    expect(a.of("track")).toEqual([
      { t: "track", track: TRACK },
      { t: "track", track: null },
    ]);
    expect(b.of("track")).toEqual([]);
    expect(a.of("playback")).toEqual([{ t: "playback", playback: PLAYBACK }]);
    expect(b.of("playback")).toEqual([{ t: "playback", playback: PLAYBACK }]);
  });

  it("forwards settings to one plugin and locale to all", () => {
    const a = start("a", []);
    const b = start("b", []);
    host.settings("a", { album: true });
    host.locale("tr");
    expect(a.of("settings")).toEqual([{ t: "settings", values: { album: true } }]);
    expect(b.of("settings")).toEqual([]);
    expect(b.of("locale")).toEqual([{ t: "locale", locale: "tr" }]);
  });

  describe("slot", () => {
    it("needs the slot permission", () => {
      const w = start("demo", ["track"]);
      w.emit({ t: "slot", text: "hi" });
      w.emit({ t: "slot", text: "again" });
      expect(cb.slot).not.toHaveBeenCalled();
      expect(cb.log).toHaveBeenCalledTimes(1);
      expect(cb.log).toHaveBeenCalledWith("demo", "error", expect.stringContaining('"slot" permission'));
    });

    it("cleans and cuts the text", () => {
      const w = start("demo", ["slot"]);
      w.emit({ t: "slot", text: `‮evil​\n${"x".repeat(100)}` });
      expect(cb.slot).toHaveBeenCalledWith("demo", `evil ${"x".repeat(75)}`);
    });

    it("allows two updates per second and keeps only the latest extra one", () => {
      const w = start("demo", ["slot"]);
      for (const text of ["1", "2", "3", "4", "5"]) w.emit({ t: "slot", text });
      expect(cb.slot.mock.calls).toEqual([
        ["demo", "1"],
        ["demo", "2"],
      ]);
      vi.advanceTimersByTime(999);
      expect(cb.slot).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(1);
      expect(cb.slot.mock.calls).toEqual([
        ["demo", "1"],
        ["demo", "2"],
        ["demo", "5"],
      ]);
      vi.advanceTimersByTime(5000);
      expect(cb.slot).toHaveBeenCalledTimes(3);
    });
  });

  describe("notify", () => {
    it("needs the notify permission", () => {
      const w = start("demo", ["slot"]);
      w.emit({ t: "notify", title: "a", body: "b" });
      expect(cb.notify).not.toHaveBeenCalled();
      expect(cb.log).toHaveBeenCalledWith("demo", "error", expect.stringContaining('"notify" permission'));
    });

    it("is labelled with the plugin name and allowed once per 30 seconds", () => {
      const w = start("demo", ["notify"]);
      w.emit({ t: "notify", title: "Low‮ Tide", body: "Marlow Field" });
      w.emit({ t: "notify", title: "Second", body: "" });
      expect(cb.notify).toHaveBeenCalledTimes(1);
      expect(cb.notify).toHaveBeenCalledWith("demo", "Demo · Tonearm plugin", "Low Tide\nMarlow Field");
      expect(cb.log).toHaveBeenCalledWith("demo", "error", expect.stringContaining("dropped"));
      vi.advanceTimersByTime(30_000);
      w.emit({ t: "notify", title: "Third", body: "" });
      expect(cb.notify).toHaveBeenLastCalledWith("demo", "Demo · Tonearm plugin", "Third");
    });

    it("cuts title and body", () => {
      const w = start("demo", ["notify"]);
      w.emit({ t: "notify", title: "t".repeat(100), body: "b".repeat(300) });
      expect(cb.notify).toHaveBeenCalledWith("demo", "Demo · Tonearm plugin", `${"t".repeat(80)}\n${"b".repeat(200)}`);
    });

    it("ignores an empty notification without using up the limit", () => {
      const w = start("demo", ["notify"]);
      w.emit({ t: "notify", title: " ", body: "​" });
      w.emit({ t: "notify", title: "Real", body: "" });
      expect(cb.notify).toHaveBeenCalledTimes(1);
    });
  });

  describe("storage", () => {
    it("saves storage up to 64 KB", () => {
      const w = start("demo", []);
      w.emit({ t: "storage", data: { days: { x: 1 } } });
      expect(cb.storageSave).toHaveBeenCalledWith("demo", { days: { x: 1 } });
    });

    it("refuses storage over 64 KB", () => {
      const w = start("demo", []);
      w.emit({ t: "storage", data: { big: "x".repeat(70_000) } });
      w.emit({ t: "storage", data: { big: "x".repeat(STORAGE_MAX) } });
      expect(cb.storageSave).not.toHaveBeenCalled();
      expect(cb.log.mock.calls).toEqual([
        ["demo", "error", expect.stringContaining("64 KB")],
        ["demo", "error", expect.stringContaining("64 KB")],
      ]);
    });
  });

  describe("storage boundary", () => {
    const withSize = (n: number) => ({ k: "x".repeat(n - JSON.stringify({ k: "" }).length) });

    it("accepts exactly 65536 bytes of data and rejects 65537", () => {
      const w = start("demo", []);
      w.emit({ t: "storage", data: withSize(STORAGE_MAX) });
      expect(cb.storageSave).toHaveBeenCalledTimes(1);
      w.emit({ t: "storage", data: withSize(STORAGE_MAX + 1) });
      expect(cb.storageSave).toHaveBeenCalledTimes(1);
      expect(cb.log).toHaveBeenCalledWith("demo", "error", expect.stringContaining("64 KB"));
    });
  });

  describe("flooding", () => {
    it("allows 50 messages in a second (ready included) and stops the plugin on the 51st", () => {
      const w = start("demo", []);
      for (let i = 0; i < 49; i++) w.emit({ t: "pong", n: i });
      expect(cb.failed).not.toHaveBeenCalled();
      w.emit({ t: "pong", n: 51 });
      expect(cb.failed).toHaveBeenCalledWith("demo", "sent too many messages");
      expect(w.terminated).toBe(true);
    });

    it("starts counting again after a second", () => {
      const w = start("demo", []);
      for (let i = 0; i < 40; i++) w.emit({ t: "pong", n: i });
      vi.advanceTimersByTime(1001);
      w.autoPong = false;
      for (let i = 0; i < 40; i++) w.emit({ t: "pong", n: i });
      expect(cb.failed).not.toHaveBeenCalled();
    });

    it("stops the plugin that sends more than 256 KB in a second", () => {
      const w = start("demo", ["slot"]);
      for (let i = 0; i < 4; i++) w.emit({ t: "log", level: "info", message: "x".repeat(60_000) });
      expect(cb.failed).not.toHaveBeenCalled();
      w.emit({ t: "log", level: "info", message: "x".repeat(60_000) });
      expect(cb.failed).toHaveBeenCalledWith("demo", "sent too many messages");
    });

    it("checks string lengths before turning a message into JSON", () => {
      const w = start("demo", ["slot"]);
      const spy = vi.spyOn(JSON, "stringify");
      const huge = { t: "slot", text: "x".repeat(100_000) };
      w.emit(huge);
      expect(spy.mock.calls.some(([v]) => v === huge)).toBe(false);
      spy.mockRestore();
      expect(cb.slot).not.toHaveBeenCalled();
      expect(cb.log).toHaveBeenCalledWith("demo", "error", expect.stringContaining("invalid message"));
    });

    it("forwards at most 10 log lines per second and notes the drop once", () => {
      const w = start("demo", []);
      for (let i = 0; i < 30; i++) w.emit({ t: "log", level: "info", message: `line ${i}` });
      const lines = cb.log.mock.calls.map((c) => c[2]);
      expect(lines.filter((l) => /^line /.test(l))).toHaveLength(10);
      expect(lines.filter((l) => /log lines dropped/.test(l))).toHaveLength(1);
      vi.advanceTimersByTime(1001);
      w.emit({ t: "log", level: "info", message: "again" });
      expect(cb.log).toHaveBeenLastCalledWith("demo", "info", "again");
    });
  });

  it("passes settings schemas and logs on", () => {
    const w = start("demo", []);
    const schema = { album: { type: "boolean", label: "Album", default: false } };
    w.emit({ t: "settings", schema });
    w.emit({ t: "log", level: "info", message: "hello\u0000 there" });
    expect(cb.schema).toHaveBeenCalledWith("demo", schema);
    expect(cb.log).toHaveBeenCalledWith("demo", "info", "hello there");
  });

  it("logs invalid messages once and ignores them", () => {
    const w = start("demo", ["slot"]);
    w.emit({ t: "slot", text: 1 });
    w.emit({ t: "eval", code: "x" });
    w.emit("nonsense");
    expect(cb.log).toHaveBeenCalledTimes(1);
    expect(cb.log).toHaveBeenCalledWith("demo", "error", expect.stringContaining("invalid message"));
    expect(cb.slot).not.toHaveBeenCalled();
  });

  describe("heartbeat", () => {
    it("pings every 2 seconds and keeps a plugin that answers", () => {
      const w = start("demo", []);
      w.autoPong = false;
      for (let i = 0; i < 10; i++) {
        vi.advanceTimersByTime(2000);
        const ping = w.of("ping").at(-1)!;
        w.emit({ t: "pong", n: ping.n });
      }
      expect(w.of("ping")).toHaveLength(10);
      expect(cb.failed).not.toHaveBeenCalled();
      expect(w.terminated).toBe(false);
    });

    it("stops a plugin that does not answer for 6 seconds", () => {
      const w = start("demo", ["slot"]);
      w.autoPong = false;
      vi.advanceTimersByTime(5999);
      expect(cb.failed).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(w.terminated).toBe(true);
      expect(cb.failed).toHaveBeenCalledWith("demo", "stopped responding");
      expect(cb.slot).toHaveBeenCalledWith("demo", "");
      expect(host.running()).toEqual([]);
    });
  });

  describe("start errors", () => {
    it("stops a plugin that fails before ready", () => {
      const w = start("demo", [], false);
      w.onerror?.({ message: "Uncaught SyntaxError: Unexpected token" });
      expect(w.terminated).toBe(true);
      expect(cb.failed).toHaveBeenCalledWith("demo", "failed to start: Uncaught SyntaxError: Unexpected token");
      expect(host.running()).toEqual([]);
    });

    it("only logs errors after ready", () => {
      const w = start("demo", []);
      w.onerror?.({ message: "late" });
      expect(w.terminated).toBe(false);
      expect(cb.failed).not.toHaveBeenCalled();
      expect(cb.log).toHaveBeenCalledWith("demo", "error", "late");
    });

    it("reports a worker that cannot be created", () => {
      const broken = new PluginHost(cb as unknown as HostCallbacks, () => {
        throw new Error("blocked by CSP");
      });
      broken.start(meta("demo", []), "", INIT);
      expect(cb.failed).toHaveBeenCalledWith("demo", "failed to start: blocked by CSP");
      expect(broken.running()).toEqual([]);
    });
  });

  it("stop terminates and clears the slot, and ignores later messages", () => {
    const w = start("demo", ["slot"]);
    host.stop("demo");
    expect(w.terminated).toBe(true);
    expect(cb.slot).toHaveBeenCalledWith("demo", "");
    w.emit({ t: "slot", text: "late" });
    expect(cb.slot).toHaveBeenCalledTimes(1);
    expect(host.running()).toEqual([]);
  });

  it("drops a pending slot update when stopped", () => {
    const w = start("demo", ["slot"]);
    for (const text of ["1", "2", "3"]) w.emit({ t: "slot", text });
    host.stop("demo");
    vi.advanceTimersByTime(2000);
    expect(cb.slot.mock.calls.map((c) => c[1])).toEqual(["1", "2", ""]);
  });

  it("restarting a running plugin replaces its worker", () => {
    const first = start("demo", []);
    const second = start("demo", []);
    expect(first.terminated).toBe(true);
    expect(second.terminated).toBe(false);
    expect(host.running()).toEqual(["demo"]);
  });

  it("stopAll and dispose stop everything", () => {
    const a = start("a", []);
    const b = start("b", []);
    host.stopAll();
    expect(a.terminated && b.terminated).toBe(true);
    expect(host.running()).toEqual([]);
    start("c", []);
    host.dispose();
    expect(host.running()).toEqual([]);
  });
});

describe("defaultCreateWorker", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds the worker from the prelude plus the plugin and revokes the URL", () => {
    const parts: unknown[][] = [];
    class FakeBlob {
      constructor(p: unknown[]) {
        parts.push(p);
      }
    }
    const urls = { createObjectURL: vi.fn(() => "blob:fake"), revokeObjectURL: vi.fn() };
    const made: string[] = [];
    class FakeWorker2 {
      constructor(url: string) {
        made.push(url);
        expect(urls.revokeObjectURL).not.toHaveBeenCalled();
      }
    }
    vi.stubGlobal("Blob", FakeBlob);
    vi.stubGlobal("URL", urls);
    vi.stubGlobal("Worker", FakeWorker2);

    const w = defaultCreateWorker("plugin();");
    expect(w).toBeInstanceOf(FakeWorker2);
    expect(made).toEqual(["blob:fake"]);
    const script = String(parts[0]?.[0]);
    expect(script.startsWith(PRELUDE)).toBe(true);
    expect(script).toContain("plugin();");
    expect(urls.revokeObjectURL).toHaveBeenCalledWith("blob:fake");
  });

  it("revokes the URL when the worker cannot be created", () => {
    const urls = { createObjectURL: vi.fn(() => "blob:fake"), revokeObjectURL: vi.fn() };
    vi.stubGlobal("Blob", class {});
    vi.stubGlobal("URL", urls);
    vi.stubGlobal("Worker", () => {
      throw new Error("no");
    });
    expect(() => defaultCreateWorker("")).toThrow();
    expect(urls.revokeObjectURL).toHaveBeenCalledWith("blob:fake");
  });
});
