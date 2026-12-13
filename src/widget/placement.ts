import { LogicalSize, PhysicalPosition } from "@tauri-apps/api/dpi";
import { availableMonitors, currentMonitor, getCurrentWindow, type Monitor } from "@tauri-apps/api/window";
import { update } from "../app/store";
import type { State } from "../lib/state";

const MARGIN = 24;

export const monitorKey = (m: Monitor) => `${m.name ?? "screen"}|${m.size.width}x${m.size.height}`;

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

const workArea = (m: Monitor): Rect => {
  const wa = (m as Monitor & { workArea?: { position: { x: number; y: number }; size: { width: number; height: number } } })
    .workArea;
  return wa
    ? { x: wa.position.x, y: wa.position.y, w: wa.size.width, h: wa.size.height }
    : { x: m.position.x, y: m.position.y, w: m.size.width, h: m.size.height };
};

export async function applySize(width: number, height: number, scale: number) {
  await getCurrentWindow().setSize(new LogicalSize(Math.round(width * scale), Math.round(height * scale)));
}

/** Puts the widget where it was on this screen, or bottom-right of the main screen. */
export async function place(state: State, width: number, height: number, scale: number) {
  const monitors = await availableMonitors();
  if (!monitors.length) return;
  const saved = Object.entries(state.widget.positions);
  for (const [key, offset] of saved.reverse()) {
    const m = monitors.find((mon) => monitorKey(mon) === key);
    if (!m) continue;
    const area = workArea(m);
    const f = m.scaleFactor;
    const p = clampInto(m.position.x + offset.x * f, m.position.y + offset.y * f, width * scale * f, height * scale * f, area);
    await getCurrentWindow().setPosition(new PhysicalPosition(p.x, p.y));
    return;
  }
  const m = monitors[0]!;
  const area = workArea(m);
  const f = m.scaleFactor;
  const w = width * scale * f;
  const h = height * scale * f;
  await getCurrentWindow().setPosition(
    new PhysicalPosition(Math.round(area.x + area.w - w - MARGIN * f), Math.round(area.y + area.h - h - MARGIN * f)),
  );
}

export async function rememberPosition() {
  const win = getCurrentWindow();
  const [pos, m] = await Promise.all([win.outerPosition(), currentMonitor()]);
  if (!m) return;
  const f = m.scaleFactor;
  const offset = { x: Math.round((pos.x - m.position.x) / f), y: Math.round((pos.y - m.position.y) / f) };
  const key = monitorKey(m);
  update((s) => {
    const positions = { ...s.widget.positions };
    delete positions[key];
    positions[key] = offset;
    return { ...s, widget: { ...s.widget, positions } };
  });
}
