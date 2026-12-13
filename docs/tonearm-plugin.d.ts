/**
 * The `tonearm` global available to Tonearm plugins.
 * Add `/// <reference path="tonearm-plugin.d.ts" />` to the top of your plugin for editor hints.
 */

type TonearmLabel = string | { en: string; tr?: string };

type TonearmSetting =
  | { type: "boolean"; label: TonearmLabel; default: boolean }
  | {
      type: "select";
      label: TonearmLabel;
      options: { value: string; label: TonearmLabel }[];
      default: string;
    }
  | { type: "number"; label: TonearmLabel; min: number; max: number; step?: number; default: number };

/** At most 12 settings. Keys: 1-40 letters, digits, `_` or `-`. */
type TonearmSettingsSchema = Record<string, TonearmSetting>;

interface TonearmTrack {
  title: string;
  artist: string;
  album: string;
  /** The player, for example "Spotify" or "Edge". */
  source: string;
  /** 0 when unknown. */
  durationMs: number;
}

interface TonearmPlayback {
  state: "playing" | "paused" | "stopped" | "none";
  /** Position at the moment `at`. While playing, add `Date.now() - at`. */
  positionMs: number;
  /** 0 when unknown. */
  durationMs: number;
  /** `Date.now()` when Tonearm sent this. */
  at: number;
}

interface TonearmEvents {
  /** Needs the "track" permission. `null` when nothing is playing. */
  track: TonearmTrack | null;
  playback: TonearmPlayback;
  /** Current values, defaults included. Fires once at start and again after every change. */
  settings: Record<string, unknown>;
}

interface TonearmStorage {
  /** A copy of the stored value, or undefined. */
  get(key: string): unknown;
  /** Stores a JSON value; `undefined` removes the key. Saved 300 ms after the last call. Limit 64 KB in total. */
  set(key: string, value: unknown): void;
}

interface Tonearm {
  /** Your plugin's `@id`. Empty until the first event. */
  readonly id: string;
  /** The interface language. "en" until the first event. */
  readonly locale: "en" | "tr";
  /** Returns a function that removes the handler. */
  on<E extends keyof TonearmEvents>(event: E, fn: (value: TonearmEvents[E]) => void): () => void;
  /** Needs the "slot" permission. Plain text, 80 characters, at most 2 updates per second. "" clears it. */
  slot(text: string): void;
  /** Needs the "notify" permission. Title 80, body 200 characters, at most one every 30 seconds. */
  notify(n: { title: string; body?: string }): void;
  readonly storage: TonearmStorage;
  /** Declares the settings Tonearm shows for your plugin. Call once, at the top of the file. */
  settings(schema: TonearmSettingsSchema): void;
  /** The current value of a setting, or its default. */
  setting(key: string): unknown;
  /** Writes to the plugin log in Settings. */
  log(...args: unknown[]): void;
}

declare const tonearm: Tonearm;
