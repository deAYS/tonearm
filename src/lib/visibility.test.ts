import { describe, expect, it } from "vitest";
import { shouldHide, sizeClass } from "./visibility";

const base = { userHidden: false, fullscreen: false, hideFullscreen: true, idle: false, hideIdle: true, seenTrack: true };

describe("shouldHide", () => {
  it("shows the widget by default", () => {
    expect(shouldHide(base)).toBe(false);
  });

  it("hides when the user hid it", () => {
    expect(shouldHide({ ...base, userHidden: true })).toBe(true);
  });

  it("hides over fullscreen apps only when that setting is on", () => {
    expect(shouldHide({ ...base, fullscreen: true })).toBe(true);
    expect(shouldHide({ ...base, fullscreen: true, hideFullscreen: false })).toBe(false);
  });

  it("hides after a quiet while, but never before the first track was seen", () => {
    expect(shouldHide({ ...base, idle: true })).toBe(true);
    expect(shouldHide({ ...base, idle: true, seenTrack: false })).toBe(false);
    expect(shouldHide({ ...base, idle: true, hideIdle: false })).toBe(false);
  });
});

describe("sizeClass", () => {
  it("maps the scale to s, m and l", () => {
    expect(sizeClass(0.7)).toBe("s");
    expect(sizeClass(1)).toBe("m");
    expect(sizeClass(1.3)).toBe("l");
  });
});
