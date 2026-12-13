import { z } from "zod";

export const SCHEMA_VERSION = 1;

const clamped = (min: number, max: number, fallback: number) =>
  z
    .number()
    .refine(Number.isFinite)
    .transform((v) => Math.min(max, Math.max(min, v)))
    .catch(fallback);

const bool = (fallback: boolean) => z.boolean().catch(fallback);
const record = <T extends z.ZodType>(value: T) => z.record(z.string(), value).catch({});
const obj = <T extends z.ZodRawShape>(shape: T) => {
  const schema = z.object(shape);
  return z.preprocess((v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}), schema);
};

const Position = z.object({ x: z.number(), y: z.number() });

export const StateSchema = obj({
  schemaVersion: z.number().catch(SCHEMA_VERSION),
  look: obj({
    skin: z.string().min(1).max(200).catch("glass"),
    customCss: z.string().max(200_000).catch(""),
    customCssOn: bool(false),
    coverColors: bool(true),
    scale: clamped(0.6, 1.6, 1),
    opacity: clamped(0.3, 1, 1),
    devMode: bool(false),
  }),
  widget: obj({
    layer: z.enum(["normal", "top"]).catch("normal"),
    hideIdle: bool(true),
    idleMinutes: clamped(1, 60, 3),
    hideFullscreen: bool(true),
    locked: bool(false),
    hidden: bool(false),
    /** Per monitor ("name|width|height"), offset from the monitor's top-left in logical pixels. */
    positions: record(Position),
  }),
  media: obj({
    pinned: z.string().nullable().catch(null),
    ignored: z.array(z.string()).max(50).catch([]),
  }),
  plugins: obj({
    enabled: record(obj({ hash: z.string().catch("") })),
    settings: record(record(z.unknown())),
    storage: record(record(z.unknown())),
    slotFrom: z.string().nullable().catch(null),
  }),
  general: obj({
    language: z.enum(["system", "en", "tr"]).catch("system"),
    motion: z.enum(["system", "reduce", "full"]).catch("system"),
    firstRunDone: bool(false),
    closeTipShown: bool(false),
  }),
});

export type State = z.infer<typeof StateSchema>;

export const DEFAULT_STATE: State = StateSchema.parse({});

export function parseState(raw: unknown): { state: State; readOnly: boolean } {
  const version =
    raw && typeof raw === "object" && "schemaVersion" in raw ? Number((raw as { schemaVersion: unknown }).schemaVersion) : 0;
  const state = StateSchema.parse(raw ?? {});
  return { state: { ...state, schemaVersion: SCHEMA_VERSION }, readOnly: version > SCHEMA_VERSION };
}

/** One write at a time, newest state wins, nothing written twice. */
export function createSaver(write: (json: string) => Promise<void>, delay = 300) {
  let pending: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> = Promise.resolve();

  const drain = (): Promise<void> => {
    if (timer) clearTimeout(timer);
    timer = null;
    running = running.then(async () => {
      const json = pending;
      pending = null;
      if (json !== null) await write(json).catch(() => {});
    });
    return running;
  };

  return {
    queue(json: string) {
      pending = json;
      if (timer) clearTimeout(timer);
      timer = setTimeout(drain, delay);
    },
    flush: drain,
  };
}
