// Dev-only page: every built-in skin with sample tracks, for tuning skins in a browser.
import "../styles/fonts.css";
import { createResource, For } from "solid-js";
import { render } from "solid-js/web";
import { BUILTIN_SKINS, prepareSkin } from "../app/skins";
import { coverLook } from "../app/cover";
import { EMPTY, type Snapshot } from "../lib/media";
import { SkinStage } from "../widget/SkinStage";
import { WidgetView } from "../widget/WidgetView";

const params = new URLSearchParams(location.search);
const only = params.get("skin");
const state = (params.get("state") ?? "playing") as Snapshot["status"];
const track = Number(params.get("track") ?? 0);

const TRACKS = [
  { title: "Low Tide", artist: "Marlow Field", album: "Harbour Lights", cover: "low-tide.png" },
  { title: "Paper Lanterns", artist: "The Quiet Season", album: "", cover: "paper-lanterns.png" },
  { title: "Sodium Glow on the Last Night Bus Home", artist: "Night Bus Choir", album: "Last Stop", cover: "sodium-glow.png" },
];

function Card(props: { id: string; css: string; t: (typeof TRACKS)[number] }) {
  const skin = prepareSkin({ id: props.id, builtin: true }, props.css);
  const url = `/test-fixtures/now-playing/${props.t.cover}`;
  const [look] = createResource(() => coverLook(state === "none" ? null : url, true));
  const snap: Snapshot = {
    ...EMPTY,
    source: "Spotify.exe",
    title: props.t.title,
    artist: props.t.artist,
    album: props.t.album,
    status: state,
    positionMs: 83_000,
    durationMs: 214_000,
    canPlayPause: true,
    canNext: true,
    canPrevious: true,
    canSeek: true,
  };
  return (
    <figure style={{ margin: "0 0 28px" }}>
      <SkinStage
        skin={skin}
        customCss=""
        zoom={1}
        vars={{ ...(look()?.vars ?? {}), "--ta-play-state": state === "playing" ? "running" : "paused" }}
        view={() => (
          <WidgetView
            snap={snap}
            artUrl={state === "none" ? null : url}
            prevArtUrl={null}
            artAspect={look()?.aspect ?? "square"}
            changing={false}
            position={83_000}
            slot={{ id: "ends-at", text: "ends 14:32" }}
            locked={false}
            hidden={false}
            motion="full"
            size="m"
            labels={{ empty: "Play something", play: "Play", pause: "Pause", next: "Next", previous: "Previous", seek: "Seek" }}
          />
        )}
      />
      <figcaption style={{ font: "11px Geist Mono", color: "#fff8", "margin-top": "4px" }}>{skin.header.name}</figcaption>
    </figure>
  );
}

function Preview() {
  const skins = BUILTIN_SKINS.filter((s) => !only || s.id === only);
  return (
    <main
      style={{
        "min-height": "100vh",
        padding: "28px",
        background: "radial-gradient(120% 90% at 20% 10%, #3a4a6b, #1b2233 55%, #0f131c)",
        display: "flex",
        "flex-wrap": "wrap",
        gap: "8px 24px",
        "align-content": "flex-start",
      }}
    >
      <For each={skins}>{(s, i) => <Card id={s.id} css={s.css} t={TRACKS[(track + i()) % TRACKS.length]!} />}</For>
    </main>
  );
}

document.body.style.margin = "0";
render(() => <Preview />, document.getElementById("root")!);
