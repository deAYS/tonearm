import { createResource, For } from "solid-js";
import { send } from "../app/bridge";
import { listPlugins } from "../app/pluginList";
import { state, update } from "../app/store";
import { t } from "../lib/i18n";
import type { State } from "../lib/state";
import { Row, Slider, Switch, SwitchRow, showToast } from "./ui";

export function WidgetPane() {
  const w = () => state().widget;
  const look = () => state().look;
  const setW = (p: Partial<State["widget"]>) => update((s) => ({ ...s, widget: { ...s.widget, ...p } }));
  const setLook = (p: Partial<State["look"]>) => update((s) => ({ ...s, look: { ...s.look, ...p } }));
  const [plugins] = createResource(listPlugins);
  const slotPlugins = () =>
    (plugins()?.plugins ?? []).filter((p) => p.meta.permissions.includes("slot") && p.meta.id in state().plugins.enabled);

  return (
    <div class="page">
      <h1>{t("Widget")}</h1>
      <p class="lead">{t("Where the widget sits and when it steps aside.")}</p>

      <div class="card rows">
        <SwitchRow label={t("Show the widget")} checked={!w().hidden} onChange={(v) => setW({ hidden: !v })} />
        <SwitchRow
          label={t("Keep on top of other windows")}
          hint={t("Off: the widget stays behind the window you are using.")}
          checked={w().layer === "top"}
          onChange={(v) => setW({ layer: v ? "top" : "normal" })}
        />
        <SwitchRow
          label={t("Hide over fullscreen apps")}
          hint={t("Games, videos and slideshows get the whole screen.")}
          checked={w().hideFullscreen}
          onChange={(v) => setW({ hideFullscreen: v })}
        />
        <Row label={t("Hide when nothing plays")} hint={t("Fades out after a quiet while and comes back with the music. Never before the first song.")}>
          <div class="actions" style={{ "align-items": "center" }}>
            <Slider
              label={t("Minutes before hiding")}
              min={1}
              max={30}
              step={1}
              value={w().idleMinutes}
              format={(v) => t("{n} min", { n: v })}
              onChange={(v) => setW({ idleMinutes: v })}
            />
            <Switch checked={w().hideIdle} label={t("Hide when nothing plays")} onChange={(v) => setW({ hideIdle: v })} />
          </div>
        </Row>
        <SwitchRow label={t("Lock position")} hint={t("Stops the widget from moving when you drag it.")} checked={w().locked} onChange={(v) => setW({ locked: v })} />
      </div>

      <div class="caption">{t("Look")}</div>
      <div class="card rows">
        <Row label={t("Size")}>
          <Slider label={t("Size")} min={0.6} max={1.6} step={0.05} value={look().scale} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setLook({ scale: v })} />
        </Row>
        <Row label={t("Opacity")}>
          <Slider label={t("Opacity")} min={0.3} max={1} step={0.05} value={look().opacity} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setLook({ opacity: v })} />
        </Row>
        <Row label={t("Text line from a plugin")} hint={t("Plugins like Listening log can add one short line to the widget.")}>
          <select
            class="select"
            aria-label={t("Text line from a plugin")}
            value={state().plugins.slotFrom ?? ""}
            onChange={(e) => update((s) => ({ ...s, plugins: { ...s.plugins, slotFrom: e.currentTarget.value || null } }))}
          >
            <option value="">{t("First plugin that has one")}</option>
            <For each={slotPlugins()}>{(p) => <option value={p.meta.id}>{p.meta.name}</option>}</For>
          </select>
        </Row>
      </div>

      <div class="caption">{t("Lost it?")}</div>
      <div class="card rows">
        <Row label={t("Bring the widget back")} hint={t("Shows it and moves it to the bottom-right corner of your main screen.")}>
          <button
            type="button"
            class="btn"
            onClick={() => {
              update((s) => ({ ...s, widget: { ...s.widget, hidden: false, positions: {} } }));
              void send("widget-recenter", null);
              showToast(t("The widget is in the bottom-right corner."));
            }}
          >
            {t("Bring it back")}
          </button>
        </Row>
        <Row label={t("Reset appearance")} hint={t("Glass skin, normal size and opacity, custom CSS off. Also in the tray menu.")}>
          <button
            type="button"
            class="btn"
            onClick={() => {
              setLook({ skin: "glass", scale: 1, opacity: 1, customCssOn: false });
              showToast(t("Appearance reset."));
            }}
          >
            {t("Reset")}
          </button>
        </Row>
      </div>
    </div>
  );
}
