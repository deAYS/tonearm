import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/window", () => ({}));
vi.mock("@tauri-apps/api/dpi", () => ({}));
vi.mock("../app/store", () => ({ update: () => {} }));

const { clampInto } = await import("./placement");

const area = { x: 0, y: 0, w: 1920, h: 1040 };

describe("clampInto", () => {
  it("leaves a position that fits alone", () => {
    expect(clampInto(100, 200, 380, 140, area)).toEqual({ x: 100, y: 200 });
  });

  it("pulls a widget back from a screen edge it crossed", () => {
    expect(clampInto(1800, 1000, 380, 140, area)).toEqual({ x: 1540, y: 900 });
    expect(clampInto(-50, -10, 380, 140, area)).toEqual({ x: 0, y: 0 });
  });

  it("works on a screen to the left of the main one", () => {
    const left = { x: -1280, y: 0, w: 1280, h: 984 };
    expect(clampInto(-100, 50, 380, 140, left)).toEqual({ x: -380, y: 50 });
  });
});
