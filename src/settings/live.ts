import { listen } from "@tauri-apps/api/event";
import { createEffect, createMemo, createRoot, createSignal, on } from "solid-js";
import { inTauri, native } from "../app/bridge";
import { type CoverLook, coverLook, EMPTY_COVER, sniffImageType } from "../app/cover";
import { state } from "../app/store";
import { EMPTY, positionAt, type Snapshot } from "../lib/media";

/** What is playing right now, mirrored into the Settings window for previews. */
export const live = createRoot(() => {
  const [snap, setSnap] = createSignal<Snapshot>(EMPTY);
  const [now, setNow] = createSignal(Date.now());
  const [artUrl, setArtUrl] = createSignal<string | null>(null);
  const [cover, setCover] = createSignal<CoverLook>(EMPTY_COVER);

  if (inTauri()) {
    void native.mediaNow().then(setSnap, () => {});
    void listen<Snapshot>("media", (e) => setSnap(e.payload));
  }
  setInterval(() => setNow(Date.now()), 500);

  createEffect(
    on(
      () => snap().artVersion,
      async (v) => {
        const old = artUrl();
        if (!v) setArtUrl(null);
        else {
          const buf = await native.mediaArt().catch(() => null);
          const bytes = buf ? new Uint8Array(buf) : new Uint8Array();
          setArtUrl(bytes.length ? URL.createObjectURL(new Blob([bytes], { type: sniffImageType(bytes) })) : null);
        }
        if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
      },
    ),
  );
  createEffect(on([artUrl, () => state().look.coverColors], async ([url, c]) => setCover(await coverLook(url, c))));

  const position = createMemo(() => positionAt(snap(), now()));
  const hasTrack = () => Boolean(snap().title || snap().artist);
  return { snap, artUrl, cover, position, hasTrack };
});
