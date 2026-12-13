import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/window", () => ({}));
vi.mock("@tauri-apps/api/dpi", () => ({}));
vi.mock("../app/store", () => ({ update: () => {}, state: () => ({}) }));
vi.mock("../app/bridge", () => ({ native: {} }));

const { clampInto, targetPosition } = await import("./placement");

const area = { x: 0, y: 0, w: 1920, h: 1040 };
const screen = (over: Partial<Record<string, unknown>> = {}) => ({
  name: "\\.\DISPLAY1",
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  workX: 0,
  workY: 0,
  workWidth: 1920,
  workHeight: 1040,
  scale: 1,
  current: true,
  ...over,
});

describe("clampInto", () => {
  it("leaves a position that fits alone", () => {
    expect(clampInto(100, 200, 380, 140, area)).toEqual({ x: 100, y: 200 });
  });

  it("pulls a widget back from a screen edge it crossed", () => {
    expect(clampInto(1800, 1000, 380, 140, area)).toEqual({ x: 1540, y: 900 });
    expect(clampInto(-50, -10, 380, 140, area)).toEqual({ x: 0, y: 0 });
  });
});

describe("targetPosition", () => {
  it("starts bottom-right of the main screen, above the taskbar", () => {
    expect(targetPosition([screen()], {}, 380, 140, 1)).toEqual({ x: 1516, y: 876 });
  });

  it("scales the corner margin and size with the screen's DPI", () => {
    expect(targetPosition([screen({ scale: 1.5, width: 2880, height: 1620, workWidth: 2880, workHeight: 1560 })], {}, 380, 140, 1)).toEqual({
      x: 2880 - 570 - 36,
      y: 1560 - 210 - 36,
    });
  });

  it("returns to the saved spot on a screen that is still connected", () => {
    const left = screen({ name: "\\.\DISPLAY2", x: -1280, width: 1280, height: 1024, workX: -1280, workWidth: 1280, workHeight: 984 });
    const p = targetPosition([screen(), left], { "\\.\DISPLAY2|1280x1024": { x: 40, y: 60 } }, 380, 140, 1);
    expect(p).toEqual({ x: -1240, y: 60 });
  });

  it("falls back to the main screen when the saved screen is gone", () => {
    expect(targetPosition([screen()], { "gone|800x600": { x: 5, y: 5 } }, 380, 140, 1)).toEqual({ x: 1516, y: 876 });
  });
});
