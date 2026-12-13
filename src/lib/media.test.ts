import { describe, expect, it } from "vitest";
import { type Snapshot, EMPTY, formatTime, positionAt, sourceName } from "./media";

const playing: Snapshot = {
  ...EMPTY,
  source: "Spotify.exe",
  title: "Low Tide",
  artist: "Marlow Field",
  status: "playing",
  positionMs: 30_000,
  durationMs: 200_000,
  updatedAtMs: 1_000_000,
  rate: 1,
};

describe("positionAt", () => {
  it("moves forward from the last report while playing", () => {
    expect(positionAt(playing, 1_005_000)).toBe(35_000);
  });

  it("stays put while paused", () => {
    expect(positionAt({ ...playing, status: "paused" }, 1_005_000)).toBe(30_000);
  });

  it("follows the playback rate", () => {
    expect(positionAt({ ...playing, rate: 2 }, 1_005_000)).toBe(40_000);
  });

  it("never runs past the end or before the start", () => {
    expect(positionAt(playing, 9_000_000)).toBe(200_000);
    expect(positionAt({ ...playing, positionMs: -50 }, 1_000_000)).toBe(0);
  });

  it("does not move when the report time is unknown", () => {
    expect(positionAt({ ...playing, updatedAtMs: 0 }, 1_005_000)).toBe(30_000);
  });

  it("ignores a report time in the future", () => {
    expect(positionAt(playing, 990_000)).toBe(30_000);
  });
});

describe("formatTime", () => {
  it("shows minutes and seconds", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(65_400)).toBe("1:05");
  });

  it("adds hours for long tracks", () => {
    expect(formatTime(3_725_000)).toBe("1:02:05");
  });

  it("treats bad input as zero", () => {
    expect(formatTime(Number.NaN)).toBe("0:00");
    expect(formatTime(-5)).toBe("0:00");
  });
});

describe("sourceName", () => {
  it("names well-known players", () => {
    expect(sourceName("Spotify.exe")).toBe("Spotify");
    expect(sourceName("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify")).toBe("Spotify");
    expect(sourceName("MSEdge")).toBe("Edge");
    expect(sourceName("Chrome")).toBe("Chrome");
    expect(sourceName("308046B0AF4A39CB")).toBe("Firefox");
    expect(sourceName("AppleInc.AppleMusicWin_nzyj5cx40ttqa!App")).toBe("Apple Music");
    expect(sourceName("Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic")).toBe("Media Player");
  });

  it("cleans up unknown ids", () => {
    expect(sourceName("C:\\Apps\\Cool Player\\coolplayer.exe")).toBe("coolplayer");
    expect(sourceName("Vendor.NiceMusic_abc123!App")).toBe("NiceMusic");
    expect(sourceName("")).toBe("");
  });
});
