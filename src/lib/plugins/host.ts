import { cleanText, type Permission, type PluginMeta } from "./header";
import { buildScript } from "./prelude";
import {
  type HostMessage,
  isStorageMessage,
  jsonSize,
  type Locale,
    type Message,
  type Playback,
  messageLimit,
  parseMessage,
  roughSize,
  type SettingsSchema,
  type Track,
} from "./protocol";

export type { Locale, Playback, Track };

export interface WorkerLike {
  postMessage(m: unknown): void;
  terminate(): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: unknown) => void) | null;
}

export interface HostCallbacks {
  slot(id: string, text: string): void;
  /** `title` is always "<plugin name> · Tonearm plugin"; the plugin's own title and body are in `body`. */
  notify(id: string, title: string, body: string): void;
  log(id: string, level: "info" | "error", message: string): void;
  storageSave(id: string, data: Record<string, unknown>): void;
  schema(id: string, schema: SettingsSchema): void;
  /** The host stopped the plugin; the UI should disable it and tell the user. */
  failed(id: string, reason: string): void;
}

export interface PluginInit {
  locale: Locale;
  storage: Record<string, unknown>;
  settings: Record<string, unknown>;
}

export const PING_EVERY = 2000;
export const PING_TIMEOUT = 6000;
export const SLOT_MAX = 80;
export const SLOT_PER_SECOND = 2;
export const NOTIFY_EVERY = 30_000;
export const NOTIFY_TITLE_MAX = 80;
export const NOTIFY_BODY_MAX = 200;
export const STORAGE_MAX = 65536;
const LOG_MAX = 2000;
export const BUDGET_MESSAGES = 50;
export const BUDGET_BYTES = 256 * 1024;
export const LOG_PER_SECOND = 10;

const NEEDS: Partial<Record<Message["t"], Permission>> = { slot: "slot", notify: "notify" };

interface Running {
  meta: PluginMeta;
  worker: WorkerLike;
  ready: boolean;
  lastPong: number;
  ping: number;
  heartbeat: ReturnType<typeof setInterval>;
  slotTimes: number[];
  slotPending: string | null;
  slotTimer: ReturnType<typeof setTimeout> | null;
  lastNotify: number | null;
  warned: Set<string>;
  budget: { at: number; size: number }[];
  logTimes: number[];
  logDropped: boolean;
}

export function defaultCreateWorker(source: string): WorkerLike {
  const url = URL.createObjectURL(new Blob([buildScript(source)], { type: "text/javascript" }));
  try {
    return new Worker(url) as unknown as WorkerLike;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e && typeof e.message === "string") return e.message;
  return String(e);
}

export class PluginHost {
  private readonly plugins = new Map<string, Running>();
  private lastTrack: Track | null | undefined;
  private lastPlayback: Playback | undefined;

  constructor(
    private readonly cb: HostCallbacks,
    private readonly createWorker: (source: string) => WorkerLike = defaultCreateWorker,
    private readonly now: () => number = () => Date.now(),
  ) {}

  start(meta: PluginMeta, source: string, init: PluginInit): void {
    if (this.plugins.has(meta.id)) this.stop(meta.id);
    let worker: WorkerLike;
    try {
      worker = this.createWorker(source);
    } catch (e) {
      this.cb.failed(meta.id, `failed to start: ${cleanText(errorText(e), 200)}`);
      return;
    }
    const p: Running = {
      meta,
      worker,
      ready: false,
      lastPong: this.now(),
      ping: 0,
      heartbeat: setInterval(() => this.beat(p), PING_EVERY),
      slotTimes: [],
      slotPending: null,
      slotTimer: null,
      lastNotify: null,
      warned: new Set(),
      budget: [],
      logTimes: [],
      logDropped: false,
    };
    this.plugins.set(meta.id, p);
    worker.onmessage = (e) => {
      if (this.plugins.get(meta.id) === p) this.receive(p, e.data);
    };
    worker.onerror = (e) => {
      if (this.plugins.get(meta.id) === p) this.crashed(p, e);
    };

    this.send(p, { t: "init", id: meta.id, locale: init.locale, storage: init.storage, settings: init.settings });
    if (this.lastTrack !== undefined && meta.permissions.includes("track")) {
      this.send(p, { t: "track", track: this.lastTrack });
    }
    if (this.lastPlayback) this.send(p, { t: "playback", playback: this.lastPlayback });
  }

  stop(id: string): void {
    const p = this.plugins.get(id);
    if (!p) return;
    this.plugins.delete(id);
    clearInterval(p.heartbeat);
    if (p.slotTimer !== null) clearTimeout(p.slotTimer);
    p.worker.onmessage = null;
    p.worker.onerror = null;
    try {
      p.worker.terminate();
    } catch {
      // Already gone.
    }
    this.cb.slot(id, "");
  }

  stopAll(): void {
    for (const id of [...this.plugins.keys()]) this.stop(id);
  }

  running(): string[] {
    return [...this.plugins.keys()];
  }

  track(t: Track | null): void {
    this.lastTrack = t;
    for (const p of this.plugins.values()) {
      if (p.meta.permissions.includes("track")) this.send(p, { t: "track", track: t });
    }
  }

  playback(pb: Playback): void {
    this.lastPlayback = pb;
    for (const p of this.plugins.values()) this.send(p, { t: "playback", playback: pb });
  }

  settings(id: string, values: Record<string, unknown>): void {
    const p = this.plugins.get(id);
    if (p) this.send(p, { t: "settings", values });
  }

  locale(l: Locale): void {
    for (const p of this.plugins.values()) this.send(p, { t: "locale", locale: l });
  }

  dispose(): void {
    this.stopAll();
    this.lastTrack = undefined;
    this.lastPlayback = undefined;
  }

  private send(p: Running, m: HostMessage): void {
    try {
      p.worker.postMessage(m);
    } catch (e) {
      this.cb.log(p.meta.id, "error", `could not send "${m.t}": ${cleanText(errorText(e), 200)}`);
    }
  }

  private fail(p: Running, reason: string): void {
    this.stop(p.meta.id);
    this.cb.failed(p.meta.id, reason);
  }

  private beat(p: Running): void {
    if (this.now() - p.lastPong >= PING_TIMEOUT) {
      this.fail(p, "stopped responding");
      return;
    }
    p.ping += 1;
    this.send(p, { t: "ping", n: p.ping });
  }

  private crashed(p: Running, e: unknown): void {
    const message = cleanText(errorText(e), 200);
    if (!p.ready) this.fail(p, `failed to start: ${message}`);
    else this.cb.log(p.meta.id, "error", message);
  }

  private warnOnce(p: Running, key: string, message: string): void {
    if (p.warned.has(key)) return;
    p.warned.add(key);
    this.cb.log(p.meta.id, "error", message);
  }

  private receive(p: Running, raw: unknown): void {
    const id = p.meta.id;
    const size = roughSize(raw, BUDGET_BYTES + 1);
    if (this.overBudget(p, size)) {
      this.fail(p, "sent too many messages");
      return;
    }
    const msg = size > messageLimit(raw) ? null : parseMessage(raw);
    if (!msg) {
      if (isStorageMessage(raw) && (size > messageLimit(raw) || jsonSize(raw) > messageLimit(raw))) {
        this.cb.log(id, "error", "storage is over 64 KB and was not saved");
      } else {
        this.warnOnce(p, "invalid", "ignored an invalid message from the plugin");
      }
      return;
    }
    const needs = NEEDS[msg.t];
    if (needs && !p.meta.permissions.includes(needs)) {
      this.warnOnce(p, `perm:${needs}`, `"${msg.t}" needs the "${needs}" permission; ignored`);
      return;
    }
    switch (msg.t) {
      case "ready":
        p.ready = true;
        break;
      case "pong":
        p.lastPong = this.now();
        break;
      case "slot":
        this.slot(p, cleanText(msg.text, SLOT_MAX));
        break;
      case "notify":
        this.notify(p, msg.title, msg.body);
        break;
      case "storage": {
        if (jsonSize(msg.data) > STORAGE_MAX) {
          this.cb.log(id, "error", "storage is over 64 KB and was not saved");
        } else {
          this.cb.storageSave(id, JSON.parse(JSON.stringify(msg.data)));
        }
        break;
      }
      case "settings":
        this.cb.schema(id, msg.schema);
        break;
      case "log":
        this.log(p, msg.level, msg.message);
        break;
    }
  }

  private overBudget(p: Running, size: number): boolean {
    const t = this.now();
    p.budget = p.budget.filter((m) => t - m.at < 1000);
    p.budget.push({ at: t, size });
    let total = 0;
    for (const m of p.budget) total += m.size;
    return p.budget.length > BUDGET_MESSAGES || total > BUDGET_BYTES;
  }

  private log(p: Running, level: "info" | "error", message: string): void {
    const t = this.now();
    p.logTimes = p.logTimes.filter((x) => t - x < 1000);
    if (p.logTimes.length >= LOG_PER_SECOND) {
      if (!p.logDropped) {
        p.logDropped = true;
        this.cb.log(p.meta.id, "error", "log lines dropped: at most 10 per second");
      }
      return;
    }
    p.logDropped = false;
    p.logTimes.push(t);
    this.cb.log(p.meta.id, level, cleanText(message, LOG_MAX));
  }

  private slot(p: Running, text: string): void {
    const t = this.now();
    p.slotTimes = p.slotTimes.filter((x) => t - x < 1000);
    if (p.slotTimer === null && p.slotTimes.length < SLOT_PER_SECOND) {
      p.slotTimes.push(t);
      this.cb.slot(p.meta.id, text);
      return;
    }
    p.slotPending = text;
    if (p.slotTimer !== null) return;
    const wait = Math.max(0, (p.slotTimes[0] ?? t) + 1000 - t);
    p.slotTimer = setTimeout(() => {
      p.slotTimer = null;
      const next = p.slotPending;
      p.slotPending = null;
      if (next !== null && this.plugins.get(p.meta.id) === p) this.slot(p, next);
    }, wait);
  }

  private notify(p: Running, rawTitle: string, rawBody: string): void {
    const title = cleanText(rawTitle, NOTIFY_TITLE_MAX);
    const body = cleanText(rawBody, NOTIFY_BODY_MAX);
    if (!title && !body) return;
    const t = this.now();
    if (p.lastNotify !== null && t - p.lastNotify < NOTIFY_EVERY) {
      this.cb.log(p.meta.id, "error", "notification dropped: at most one every 30 seconds");
      return;
    }
    p.lastNotify = t;
    const text = title && body ? `${title}\n${body}` : title || body;
    this.cb.notify(p.meta.id, `${p.meta.name} · Tonearm plugin`, text);
  }
}
