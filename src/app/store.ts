import { createSignal } from "solid-js";
import { setLanguage } from "../lib/i18n";
import { applyMotion } from "../lib/motion";
import { createSaver, DEFAULT_STATE, parseState, type State } from "../lib/state";
import { inTauri, native, on, send } from "./bridge";

const [state, setState] = createSignal<State>(DEFAULT_STATE);
const [readOnly, setReadOnly] = createSignal(false);
const [recovered, setRecovered] = createSignal(false);
export { readOnly, recovered, state };

const label = Math.random().toString(36).slice(2);
const saver = createSaver((json) => (inTauri() ? native.saveState(json) : Promise.resolve()), 300);

function applyGlobal(s: State) {
  setLanguage(s.general.language);
  applyMotion(s.general.motion);
}

export async function loadState(): Promise<State> {
  let raw: unknown = null;
  if (inTauri()) {
    try {
      const loaded = await native.loadState();
      setRecovered(loaded.recovered);
      raw = loaded.json ? JSON.parse(loaded.json) : null;
    } catch {
      setRecovered(true);
    }
    await on("state-changed", ({ from, json }) => {
      if (from === label) return;
      const next = parseState(JSON.parse(json)).state;
      setState(next);
      applyGlobal(next);
    });
  }
  const parsed = parseState(raw);
  setReadOnly(parsed.readOnly);
  setState(parsed.state);
  applyGlobal(parsed.state);
  return parsed.state;
}

/** Changes state, saves it and tells the other window. */
export function update(change: (s: State) => State) {
  const next = change(state());
  setState(next);
  applyGlobal(next);
  if (readOnly()) return;
  const json = JSON.stringify(next);
  saver.queue(json);
  if (inTauri()) void send("state-changed", { from: label, json });
}

export const flushState = () => saver.flush();
