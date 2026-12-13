import { z } from "zod";

export const MAX_MESSAGE = 65536;
/** Room for `{"t":"storage","data":}` around 64 KB of data. */
export const STORAGE_ENVELOPE = 64;

export interface Track {
  title: string;
  artist: string;
  album: string;
  source: string;
  durationMs: number;
}

/** `positionMs` was true at `at` (Date.now() when sent); while playing, add the time since. */
export interface Playback {
  state: "playing" | "paused" | "stopped" | "none";
  positionMs: number;
  durationMs: number;
  at: number;
}

export type Locale = "en" | "tr";

export type HostMessage =
  | { t: "init"; id: string; locale: Locale; storage: Record<string, unknown>; settings: Record<string, unknown> }
  | { t: "ping"; n: number }
  | { t: "track"; track: Track | null }
  | { t: "playback"; playback: Playback }
  | { t: "settings"; values: Record<string, unknown> }
  | { t: "locale"; locale: Locale };
export const MAX_SETTINGS = 12;

const Label = z.union([z.string().max(200), z.strictObject({ en: z.string().max(200), tr: z.string().max(200).optional() })]);
export type Label = z.infer<typeof Label>;

const BooleanSetting = z.strictObject({ type: z.literal("boolean"), label: Label, default: z.boolean() });

const SelectSetting = z
  .strictObject({
    type: z.literal("select"),
    label: Label,
    options: z
      .array(z.strictObject({ value: z.string().max(100), label: Label }))
      .min(1)
      .max(50),
    default: z.string(),
  })
  .refine((s) => s.options.some((o) => o.value === s.default), "default must be one of the options");

const NumberSetting = z
  .strictObject({
    type: z.literal("number"),
    label: Label,
    min: z.number(),
    max: z.number(),
    step: z.number().positive().optional(),
    default: z.number(),
  })
  .refine((s) => s.min <= s.max && s.default >= s.min && s.default <= s.max, "default must be between min and max");

const Setting = z.discriminatedUnion("type", [BooleanSetting, SelectSetting, NumberSetting]);
export type Setting = z.infer<typeof Setting>;

export const SettingsSchema = z
  .record(z.string().regex(/^[A-Za-z0-9_-]{1,40}$/), Setting)
  .refine((s) => Object.keys(s).length <= MAX_SETTINGS, `at most ${MAX_SETTINGS} settings`);
export type SettingsSchema = z.infer<typeof SettingsSchema>;

export const Message = z.discriminatedUnion("t", [
  z.strictObject({ t: z.literal("ready") }),
  z.strictObject({ t: z.literal("pong"), n: z.number() }),
  z.strictObject({ t: z.literal("slot"), text: z.string() }),
  z.strictObject({ t: z.literal("notify"), title: z.string(), body: z.string() }),
  z.strictObject({ t: z.literal("storage"), data: z.record(z.string(), z.unknown()) }),
  z.strictObject({ t: z.literal("settings"), schema: SettingsSchema }),
  z.strictObject({ t: z.literal("log"), level: z.enum(["info", "error"]), message: z.string() }),
]);
export type Message = z.infer<typeof Message>;

/** JSON length of a value, or Infinity when it cannot be turned into JSON. */
export function jsonSize(raw: unknown): number {
  try {
    const s = JSON.stringify(raw);
    return typeof s === "string" ? s.length : Number.POSITIVE_INFINITY;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/**
 * Cheap lower-bound size of a value without serialising it: string and key lengths plus a
 * few bytes per node. Stops early and returns Infinity past `limit` or on very large or deep values.
 */
export function roughSize(raw: unknown, limit: number): number {
  let size = 0;
  let nodes = 0;
  const stack: unknown[] = [raw];
  while (stack.length > 0) {
    const v = stack.pop();
    if (++nodes > 20_000) return Number.POSITIVE_INFINITY;
    size += 1;
    if (typeof v === "string") size += v.length + 1;
    else if (v && typeof v === "object") {
      if (Array.isArray(v)) {
        for (const item of v) stack.push(item);
      } else {
        for (const key of Object.keys(v)) {
          size += key.length + 3;
          stack.push((v as Record<string, unknown>)[key]);
        }
      }
    }
    if (size > limit) return Number.POSITIVE_INFINITY;
  }
  return size;
}

export function isStorageMessage(raw: unknown): boolean {
  return !!raw && typeof raw === "object" && (raw as { t?: unknown }).t === "storage";
}

/** Largest message the host looks at; storage gets its 64 KB of data plus the envelope. */
export function messageLimit(raw: unknown): number {
  return isStorageMessage(raw) ? MAX_MESSAGE + STORAGE_ENVELOPE : MAX_MESSAGE;
}

/** Validates a message from a plugin worker; null for anything malformed or too large. */
export function parseMessage(raw: unknown): Message | null {
  if (roughSize(raw, messageLimit(raw) * 2) === Number.POSITIVE_INFINITY) return null;
  if (jsonSize(raw) > messageLimit(raw)) return null;
  const r = Message.safeParse(raw);
  return r.success ? r.data : null;
}
