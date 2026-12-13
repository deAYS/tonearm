import { LogicalSize, PhysicalPosition } from "@tauri-apps/api/dpi";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { native, type Screen } from "../app/bridge";
import { state, update } from "../app/store";
import type { State } from "../lib/state";

const MARGIN = 24;

export const screenKey = (s: Screen) => `${s.name}|${s.width}x${s.height}`;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Keeps a window of size w x h fully inside the area. */
export function clampInto(x: number, y: number, w: number, h: number, area: Rect) {
  return {
    x: Math.round(Math.min(Math.max(x, area.x), area.x + Math.max(0, area.w - w))),
    y: Math.round(Math.min(Math.max(y, area.y), area.y + Math.max(0, area.h - h))),
  };
}

const workArea = (s: Screen): Rect => ({ x: s.workX, y: s.workY, w: s.workWidth, h: s.workHeight });

export async function applySize(width: number, height: number, scale: number) {
  await getCurrentWindow().setSize(new LogicalSize(Math.round(width * scale), Math.round(height * scale)));
}

/** Where the widget goes: its saved spot on a connected screen, else bottom-right of the main screen. */
export function targetPosition(
  screens: Screen[],
  positions: State["widget"]["positions"],
  width: number,
  height: number,
  scale: number,
): { x: number; y: number } | null {
  if (!screens.length) return null;
  for (const [key, offset] of Object.entries(positions).reverse()) {
    const s = screens.find((sc) => screenKey(sc) === key);
    if (!s) continue;
    const f = s.scale;
    return clampInto(s.x + offset.x * f, s.y + offset.y * f, width * scale * f, height * scale * f, workArea(s));
  }
  return cornerOf(screens[0]!, width, height, scale);
}

export function cornerOf(s: Screen, width: number, height: number, scale: number) {
  const area = workArea(s);
  const f = s.scale;
  return {
    x: Math.round(area.x + area.w - width * scale * f - MARGIN * f),
    y: Math.round(area.y + area.h - height * scale * f - MARGIN * f),
  };
}

export async function place(state: State, width: number, height: number, scale: number) {
  const p = targetPosition(await native.screens(), state.widget.positions, width, height, scale);
  if (p) await getCurrentWindow().setPosition(new PhysicalPosition(p.x, p.y));
}

export async function rememberPosition() {
  const [pos, screens] = await Promise.all([getCurrentWindow().outerPosition(), native.screens()]);
  const s = screens.find((sc) => sc.current) ?? screens[0];
  if (!s) return;
  const offset = { x: Math.round((pos.x - s.x) / s.scale), y: Math.round((pos.y - s.y) / s.scale) };
  const key = screenKey(s);
  const current = state().widget.positions[key];
  if (current && current.x === offset.x && current.y === offset.y) return;
  update((st) => {
    const positions = { ...st.widget.positions };
    delete positions[key];
    positions[key] = offset;
    return { ...st, widget: { ...st.widget, positions } };
  });
}

