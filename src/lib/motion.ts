import { createSignal } from "solid-js";

export type MotionChoice = "system" | "reduce" | "full";

const query = typeof matchMedia === "undefined" ? null : matchMedia("(prefers-reduced-motion: reduce)");
const [choice, setChoice] = createSignal<MotionChoice>("system");
const [systemReduces, setSystemReduces] = createSignal(query?.matches ?? false);
query?.addEventListener("change", (e) => setSystemReduces(e.matches));

export const reducedMotion = () => resolveMotion(choice(), systemReduces()) === "reduce";

export function resolveMotion(c: MotionChoice, systemReduce: boolean): "reduce" | "full" {
  if (c === "system") return systemReduce ? "reduce" : "full";
  return c;
}

export function applyMotion(c: MotionChoice) {
  setChoice(c);
  if (typeof document !== "undefined") {
    document.documentElement.dataset.motion = resolveMotion(c, systemReduces());
  }
}
