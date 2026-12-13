import { createSignal, For, type JSX, Show } from "solid-js";

export function Row(props: { label: string; hint?: string; children: JSX.Element; id?: string }) {
  return (
    <div class="row">
      <div class="text">
        <div class="label" id={props.id}>
          {props.label}
        </div>
        <Show when={props.hint}>
          <div class="hint">{props.hint}</div>
        </Show>
      </div>
      {props.children}
    </div>
  );
}

export function Switch(props: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      class="switch"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      onClick={() => props.onChange(!props.checked)}
    />
  );
}

export function SwitchRow(props: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row label={props.label} hint={props.hint}>
      <Switch checked={props.checked} onChange={props.onChange} label={props.label} />
    </Row>
  );
}

export function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const move = (e: KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = props.options.findIndex((o) => o.value === props.value);
    const next = props.options[(i + (e.key === "ArrowRight" ? 1 : -1) + props.options.length) % props.options.length];
    if (next) props.onChange(next.value);
    queueMicrotask(() => (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>("[aria-checked=true]")?.focus());
  };
  return (
    <div class="seg" role="radiogroup" aria-label={props.label} onKeyDown={move}>
      <For each={props.options}>
        {(o) => (
          <button
            type="button"
            role="radio"
            aria-checked={o.value === props.value}
            tabIndex={o.value === props.value ? 0 : -1}
            onClick={() => props.onChange(o.value)}
          >
            {o.label}
          </button>
        )}
      </For>
    </div>
  );
}

export function Slider(props: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <div class="slider">
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        aria-label={props.label}
        aria-valuetext={props.format(props.value)}
        onInput={(e) => props.onChange(Number(e.currentTarget.value))}
      />
      <output>{props.format(props.value)}</output>
    </div>
  );
}

const [toast, setToast] = createSignal<string | null>(null);
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function showToast(text: string) {
  setToast(text);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => setToast(null), 3200);
}

export function Toast() {
  return (
    <Show when={toast()}>
      <div class="toast" role="status" aria-live="polite">
        {toast()}
      </div>
    </Show>
  );
}

export const Icon = {
  playing: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.2" />
    </svg>
  ),
  widget: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <rect x="3.5" y="6" width="17" height="12" rx="3" />
      <path d="M7 10h5M7 13.5h8" />
    </svg>
  ),
  skins: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.6-.9 1.2-1.8-.5-1.1.2-2.2 1.4-2.2H17a3.5 3.5 0 0 0 3.5-3.5c0-5.2-3.8-9.5-8.5-9.5Z" />
      <circle cx="8" cy="11" r="1.1" fill="currentColor" />
      <circle cx="11.5" cy="7.8" r="1.1" fill="currentColor" />
      <circle cx="15.5" cy="9.5" r="1.1" fill="currentColor" />
    </svg>
  ),
  plugins: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <path d="M9 4.5h6v4h-6zM5 8.5h14v11H5z" />
      <path d="M9 13.5h6" />
    </svg>
  ),
  general: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.5M12 18v2.5M3.5 12H6M18 12h2.5M6 6l1.8 1.8M16.2 16.2 18 18M6 18l1.8-1.8M16.2 7.8 18 6" />
    </svg>
  ),
  logo: () => (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="10" cy="13" r="8" fill="#211d26" stroke="#e6b874" stroke-width="1.4" />
      <circle cx="10" cy="13" r="2.4" fill="#e6b874" />
      <path d="M19.5 3.5 13.5 12" stroke="#e6b874" stroke-width="1.8" stroke-linecap="round" />
      <circle cx="19.5" cy="3.5" r="1.8" fill="#e6b874" />
    </svg>
  ),
};
