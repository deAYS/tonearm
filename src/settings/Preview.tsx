import { createMemo, createResource } from "solid-js";
import { coverLook } from "../app/cover";
import type { LoadedSkin } from "../app/skins";
import { state } from "../app/store";
import { t } from "../lib/i18n";
import { EMPTY, type Snapshot } from "../lib/media";
import { reducedMotion } from "../lib/motion";
import { sanitizeCss } from "../lib/skins";
import { sizeClass } from "../lib/visibility";
import sampleCover from "../../test-fixtures/now-playing/low-tide.png";
import { SkinStage } from "../widget/SkinStage";
import { WidgetView } from "../widget/WidgetView";
import { live } from "./live";

export type Fixture = "live" | "long" | "noart" | "paused" | "notimeline" | "rtl" | "nothing";

const SAMPLE: Snapshot = {
  ...EMPTY,
  source: "Spotify.exe",
  title: "Low Tide",
  artist: "Marlow Field",
  album: "Harbour Lights",
  status: "playing",
  positionMs: 83_000,
  durationMs: 214_000,
  canPlayPause: true,
  canNext: true,
  canPrevious: true,
  canSeek: true,
};

function fixtureSnap(f: Fixture, base: Snapshot): Snapshot {
  switch (f) {
    case "long":
      return { ...base, title: "Sodium Glow on the Last Night Bus Home (Extended Version)", artist: "Night Bus Choir and the Late Shift Orchestra" };
    case "paused":
      return { ...base, status: "paused" };
    case "notimeline":
      return { ...base, durationMs: 0, positionMs: 0, canSeek: false };
    case "rtl":
      return { ...base, title: "على ضفاف النهر", artist: "فرقة الليل" };
    case "nothing":
      return { ...EMPTY, status: "none" };
    default:
      return base;
  }
}

/**
 * A widget preview: the live track when something plays, a sample track otherwise.
 * `animate` is off for gallery cards that are not hovered, to keep Settings light.
 */
export function Preview(props: { skin: LoadedSkin | null; sample?: Fixture; zoom?: number; animate?: boolean; withCustomCss?: boolean }) {
  const usingLive = () => live.hasTrack() && (props.sample ?? "live") !== "nothing";
  const base = () => (usingLive() ? live.snap() : SAMPLE);
  const snap = createMemo(() => fixtureSnap(props.sample ?? "live", base()));
  const [sampleLook] = createResource(() => coverLook(sampleCover, true));
  const art = () => {
    if (props.sample === "noart" || props.sample === "nothing") return null;
    return usingLive() ? live.artUrl() : sampleCover;
  };
  const look = () => {
    if (!art()) return { "--ta-art": undefined };
    return usingLive() ? live.cover().vars : (sampleLook()?.vars ?? {});
  };
  const moving = () => (props.animate ?? true) && snap().status === "playing" && !reducedMotion();
  return (
    <SkinStage
      skin={props.skin}
      customCss={props.withCustomCss && state().look.customCssOn ? sanitizeCss(state().look.customCss).css : ""}
      zoom={props.zoom ?? 1}
      vars={{ ...look(), "--ta-play-state": moving() ? "running" : "paused" }}
      view={() => (
        <WidgetView
          snap={snap()}
          artUrl={art()}
          prevArtUrl={null}
          artAspect={usingLive() ? live.cover().aspect : "square"}
          changing={false}
          position={usingLive() ? live.position() : snap().positionMs}
          slot={null}
          locked={false}
          hidden={false}
          motion={reducedMotion() ? "reduce" : "full"}
          size={sizeClass(props.zoom ?? 1)}
          labels={{
            empty: t("Play something"),
            play: t("Play"),
            pause: t("Pause"),
            next: t("Next track"),
            previous: t("Previous track"),
            seek: t("Position in track"),
          }}
        />
      )}
    />
  );
}
