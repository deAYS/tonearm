export type PlayStatus = "playing" | "paused" | "stopped" | "none" | "unsupported";

/** Mirrors `media::Snapshot` on the Rust side. */
export interface Snapshot {
  source: string | null;
  sources: string[];
  title: string;
  artist: string;
  album: string;
  status: PlayStatus;
  positionMs: number;
  durationMs: number;
  updatedAtMs: number;
  rate: number;
  canPlayPause: boolean;
  canNext: boolean;
  canPrevious: boolean;
  canSeek: boolean;
  artVersion: number;
  /** A fullscreen app covers the widget's screen. */
  fullscreen: boolean;
}

export const EMPTY: Snapshot = {
  source: null,
  sources: [],
  title: "",
  artist: "",
  album: "",
  status: "none",
  positionMs: 0,
  durationMs: 0,
  updatedAtMs: 0,
  rate: 1,
  canPlayPause: false,
  canNext: false,
  canPrevious: false,
  canSeek: false,
  artVersion: 0,
  fullscreen: false,
};

/** Players report the position only now and then; between reports it is extrapolated. */
export function positionAt(s: Snapshot, now: number): number {
  let pos = s.positionMs;
  if (s.status === "playing" && s.updatedAtMs > 0 && now > s.updatedAtMs) {
    pos += (now - s.updatedAtMs) * (s.rate || 1);
  }
  const end = s.durationMs > 0 ? s.durationMs : Number.POSITIVE_INFINITY;
  return Math.max(0, Math.min(end, pos));
}

export function formatTime(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

const KNOWN: [RegExp, string][] = [
  [/spotify/i, "Spotify"],
  [/^msedge|microsoftedge/i, "Edge"],
  [/^chrome/i, "Chrome"],
  [/^308046B0AF4A39CB$|firefox/i, "Firefox"],
  [/applemusic/i, "Apple Music"],
  [/zunemusic/i, "Media Player"],
  [/^brave/i, "Brave"],
  [/^opera/i, "Opera"],
  [/vivaldi/i, "Vivaldi"],
  [/tidal/i, "TIDAL"],
  [/deezer/i, "Deezer"],
  [/foobar2000/i, "foobar2000"],
  [/musicbee/i, "MusicBee"],
  [/vlc/i, "VLC"],
  [/amazonmusic|amazon\.music/i, "Amazon Music"],
  [/youtube\s?music/i, "YouTube Music"],
];

/** Turns an AppUserModelId into something a person recognises. */
export function sourceName(id: string): string {
  if (!id) return "";
  for (const [re, name] of KNOWN) if (re.test(id)) return name;
  const file = id.split(/[\\/]/).pop() ?? id;
  const app = file.split("!")[0] ?? file;
  const pkg = app.includes(".") && app.includes("_") ? (app.split("_")[0]?.split(".").pop() ?? app) : app;
  return pkg.replace(/\.exe$/i, "");
}
