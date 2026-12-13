import { createEffect, createSignal, on, onCleanup, onMount, Show } from "solid-js";
import { formatTime, type Snapshot, sourceName } from "../lib/media";
import { NextIcon, NoteIcon, PauseIcon, PlayIcon, PrevIcon } from "./icons";

export interface ViewLabels {
  empty: string;
  play: string;
  pause: string;
  next: string;
  previous: string;
  seek: string;
}

export interface ViewProps {
  snap: Snapshot;
  artUrl: string | null;
  prevArtUrl: string | null;
  artAspect: "square" | "wide";
  changing: boolean;
  position: number;
  slot: { id: string; text: string } | null;
  locked: boolean;
  hidden: boolean;
  motion: "reduce" | "full";
  size: "s" | "m" | "l";
  labels: ViewLabels;
  onControl?: (action: "toggle" | "next" | "previous" | "seek", positionMs?: number) => void;
  onDrag?: (e: MouseEvent) => void;
  onMenu?: (e: MouseEvent) => void;
}

const sourceSlug = (id: string | null) =>
  sourceName(id ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** A line of text that scrolls when it does not fit. Skins can turn the scrolling off. */
function Marquee(props: { class: string; text: string }) {
  let box!: HTMLDivElement;
  let first!: HTMLSpanElement;
  const [overflow, setOverflow] = createSignal(0);
  const measure = () => {
    const extra = first.offsetWidth - box.clientWidth;
    setOverflow(extra > 2 ? first.offsetWidth : 0);
  };
  onMount(() => {
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    onCleanup(() => ro.disconnect());
  });
  createEffect(on(() => props.text, () => queueMicrotask(measure)));
  return (
    <div
      ref={box}
      class={props.class}
      dir="auto"
      title={props.text}
      data-overflow={overflow() > 0 ? "" : undefined}
      style={{ "--ta-overflow-px": `${overflow()}px` }}
    >
      <span class="ta-marquee">
        <span ref={first} class="ta-text">
          {props.text}
        </span>
        <span class="ta-text" aria-hidden="true">
          {props.text}
        </span>
      </span>
    </div>
  );
}

export function WidgetView(props: ViewProps) {
  const s = () => props.snap;
  const has = (v: unknown) => (v ? "" : undefined);
  const progress = () => (s().durationMs > 0 ? Math.min(1, props.position / s().durationMs) : 0);

  const seek = (e: MouseEvent) => {
    if (!s().canSeek || s().durationMs <= 0) return;
    const bar = (e.currentTarget as HTMLElement).querySelector(".ta-bar") ?? (e.currentTarget as HTMLElement);
    const rect = bar.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    props.onControl?.("seek", Math.round(t * s().durationMs));
  };

  const down = (e: MouseEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, .ta-progress")) return;
    props.onDrag?.(e);
  };

  return (
    <div
      class="ta-widget"
      data-state={s().status === "unsupported" ? "none" : s().status}
      data-changing={has(props.changing)}
      data-has-art={has(props.artUrl)}
      data-has-timeline={has(s().durationMs > 0)}
      data-has-album={has(s().album)}
      data-has-artist={has(s().artist)}
      data-can-play={has(s().canPlayPause)}
      data-can-next={has(s().canNext)}
      data-can-prev={has(s().canPrevious)}
      data-can-seek={has(s().canSeek && s().durationMs > 0)}
      data-source={sourceSlug(s().source) || undefined}
      data-art-aspect={props.artAspect}
      data-motion={props.motion}
      data-size={props.size}
      data-locked={has(props.locked)}
      data-hidden={has(props.hidden)}
      style={{
        "--ta-progress": progress().toFixed(4),
        "--ta-duration-s": `${(s().durationMs / 1000).toFixed(1)}s`,
        "--ta-remaining-s": `${(Math.max(0, s().durationMs - props.position) / 1000).toFixed(1)}s`,
      }}
      onMouseDown={down}
      onContextMenu={(e) => {
        e.preventDefault();
        props.onMenu?.(e);
      }}
    >
      <div class="ta-backdrop" aria-hidden="true" />
      <div class="ta-deco ta-deco-1" aria-hidden="true" />
      <div class="ta-deco ta-deco-2" aria-hidden="true" />
      <div class="ta-deco ta-deco-3" aria-hidden="true" />
      <div class="ta-art">
        <Show when={props.prevArtUrl}>
          <img class="ta-art-img-prev" src={props.prevArtUrl!} alt="" draggable={false} />
        </Show>
        <Show when={props.artUrl}>
          <img class="ta-art-img" src={props.artUrl!} alt="" draggable={false} />
        </Show>
        <div class="ta-art-empty" aria-hidden="true">
          <NoteIcon />
        </div>
      </div>
      <div class="ta-meta">
        <Marquee class="ta-title" text={s().title} />
        <Marquee class="ta-artist" text={s().artist} />
        <div class="ta-album" dir="auto" title={s().album}>
          {s().album}
        </div>
        <div class="ta-source">{sourceName(s().source ?? "")}</div>
        <div class="ta-empty-text">{props.labels.empty}</div>
      </div>
      <div
        class="ta-progress"
        role="progressbar"
        aria-label={props.labels.seek}
        aria-valuemin={0}
        aria-valuemax={Math.round(s().durationMs / 1000)}
        aria-valuenow={Math.round(props.position / 1000)}
        aria-valuetext={`${formatTime(props.position)} / ${formatTime(s().durationMs)}`}
        onClick={seek}
      >
        <span class="ta-time-now">{formatTime(props.position)}</span>
        <div class="ta-bar">
          <div class="ta-fill" />
        </div>
        <span class="ta-time-total">{formatTime(s().durationMs)}</span>
      </div>
      <div class="ta-controls">
        <button
          class="ta-prev"
          type="button"
          aria-label={props.labels.previous}
          disabled={!s().canPrevious}
          onClick={() => props.onControl?.("previous")}
        >
          <PrevIcon />
        </button>
        <button
          class="ta-play"
          type="button"
          aria-label={s().status === "playing" ? props.labels.pause : props.labels.play}
          disabled={!s().canPlayPause}
          onClick={() => props.onControl?.("toggle")}
        >
          <PlayIcon />
          <PauseIcon />
        </button>
        <button
          class="ta-next"
          type="button"
          aria-label={props.labels.next}
          disabled={!s().canNext}
          onClick={() => props.onControl?.("next")}
        >
          <NextIcon />
        </button>
      </div>
      <div class="ta-slot" data-plugin={props.slot?.id} data-empty={has(!props.slot?.text)}>
        {props.slot?.text ?? ""}
      </div>
    </div>
  );
}
