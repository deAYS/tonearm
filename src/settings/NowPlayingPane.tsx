import { createResource, For, Show } from "solid-js";
import { native } from "../app/bridge";
import { loadSkin } from "../app/skins";
import { state, update } from "../app/store";
import { t } from "../lib/i18n";
import { sourceName } from "../lib/media";
import { live } from "./live";
import { Preview } from "./Preview";
import { Row, Switch } from "./ui";

export function NowPlayingPane() {
  const [skin] = createResource(() => state().look.skin, (id) => loadSkin(id).catch(() => loadSkin("glass")));
  const media = () => state().media;
  const setMedia = (m: Partial<ReturnType<typeof media>>) => update((s) => ({ ...s, media: { ...s.media, ...m } }));
  const visible = () => live.snap().sources.filter((id) => !media().ignored.includes(id));
  const ignore = (id: string, on: boolean) =>
    setMedia({
      ignored: on ? [...new Set([...media().ignored, id])] : media().ignored.filter((i) => i !== id),
      pinned: on && media().pinned === id ? null : media().pinned,
    });

  return (
    <div class="page">
      <Show when={!state().general.firstRunDone}>
        <section class="banner" aria-labelledby="welcome">
          <h2 id="welcome">{t("Tonearm is running")}</h2>
          <p>
            {t(
              "The widget sits in the bottom-right corner of your screen. Drag it anywhere, right-click it for skins and options. Tonearm also lives in the tray: on Windows 11 new tray icons hide under the ^ arrow, so turn it on in the taskbar settings to keep it in reach. You can always open this window again from the Start menu.",
            )}
          </p>
          <div class="actions">
            <button type="button" class="btn" onClick={() => void native.openExternal("ms-settings:taskbar")}>
              {t("Open taskbar settings")}
            </button>
            <button
              type="button"
              class="btn primary"
              onClick={() => update((s) => ({ ...s, general: { ...s.general, firstRunDone: true } }))}
            >
              {t("Got it")}
            </button>
          </div>
        </section>
      </Show>

      <h1>{t("Now playing")}</h1>
      <p class="lead">{t("What the widget shows right now, and which players it follows.")}</p>

      <div class="desk" aria-hidden="true" inert>
        <Preview skin={skin() ?? null} withCustomCss />
      </div>
      <p class="status" role="status" aria-live="polite">
        {live.snap().status === "unsupported"
          ? t("Tonearm needs Windows 10 version 1809 or newer to read what is playing.")
          : live.hasTrack()
            ? t("Showing {title} from {app}.", { title: live.snap().title, app: sourceName(live.snap().source ?? "") })
            : t("Nothing is playing. The preview uses a sample track.")}
      </p>

      <div class="caption">{t("Players")}</div>
      <div class="card rows">
        <Row label={t("Follow the player that is playing")} hint={t("Switches when another player keeps playing for two seconds.")}>
          <Switch checked={media().pinned === null} label={t("Follow the player that is playing")} onChange={(v) => setMedia({ pinned: v ? null : (live.snap().source ?? null) })} />
        </Row>
        <Show when={media().pinned && !live.snap().sources.includes(media().pinned!)}>
          <Row label={t("Pinned: {app} (not running)", { app: sourceName(media().pinned!) })} hint={t("Nothing shows until it plays.")}>
            <button type="button" class="btn" onClick={() => setMedia({ pinned: null })}>
              {t("Follow automatically")}
            </button>
          </Row>
        </Show>
        <For each={visible()} fallback={<Row label={t("No players right now")} hint={t("Start music in any app and it shows up here.")}>{null}</Row>}>
          {(id) => (
            <Row
              label={sourceName(id) || id}
              hint={id === live.snap().source ? t("On the widget now") : /chrome|edge|firefox|opera|brave|vivaldi|308046/i.test(id) ? t("A browser: this covers every tab and site in it.") : undefined}
            >
              <div class="actions">
                <Show when={media().pinned !== null}>
                  <button
                    type="button"
                    class="btn"
                    aria-pressed={media().pinned === id}
                    disabled={media().pinned === id}
                    onClick={() => setMedia({ pinned: id })}
                  >
                    {media().pinned === id ? t("Pinned") : t("Pin")}
                  </button>
                </Show>
                <Switch checked label={t("Show in Tonearm")} onChange={(v) => ignore(id, !v)} />
              </div>
            </Row>
          )}
        </For>
      </div>

      <Show when={media().ignored.length > 0}>
        <div class="caption">{t("Hidden players")}</div>
        <div class="card rows">
          <For each={media().ignored}>
            {(id) => (
              <Row label={sourceName(id) || id} hint={t("Never shown, and plugins never hear about it.")}>
                <button type="button" class="btn" onClick={() => ignore(id, false)}>
                  {t("Show again")}
                </button>
              </Row>
            )}
          </For>
        </div>
      </Show>

      <div class="caption">{t("Not showing up?")}</div>
      <div class="card" style={{ padding: "14px 16px", color: "var(--mid)" }}>
        <p style={{ margin: "0 0 8px" }}>
          {t(
            "Tonearm reads Windows media controls, the same thing the volume flyout and Quick Settings use. If your player does not appear there, Tonearm cannot see it either.",
          )}
        </p>
        <p style={{ margin: 0 }}>
          {t(
            "Works: Spotify, Apple Music, Media Player, TIDAL, Edge, Chrome, Firefox and most browser players. foobar2000 needs its media controls component. VLC 3 does not report what it plays.",
          )}
        </p>
      </div>
    </div>
  );
}
