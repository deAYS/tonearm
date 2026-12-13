import { getVersion } from "@tauri-apps/api/app";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { ask } from "@tauri-apps/plugin-dialog";
import { createResource, createSignal, Show } from "solid-js";
import { inTauri, native, send } from "../app/bridge";
import { state, update } from "../app/store";
import { systemLanguage, t } from "../lib/i18n";
import { DEFAULT_STATE } from "../lib/state";
import { Row, Segmented, Switch, showToast } from "./ui";

export function GeneralPane() {
  const g = () => state().general;
  const setG = (p: Partial<ReturnType<typeof g>>) => update((s) => ({ ...s, general: { ...s.general, ...p } }));
  const [version] = createResource(() => (inTauri() ? getVersion() : Promise.resolve("dev")));
  const [autostart, setAutostart] = createSignal(false);
  if (inTauri()) void isEnabled().then(setAutostart, () => {});

  async function toggleAutostart(on: boolean) {
    try {
      if (on) await enable();
      else await disable();
      setAutostart(await isEnabled());
    } catch (e) {
      showToast(String(e));
    }
  }

  async function resetAll() {
    const ok = await ask(
      t(
        "This puts every setting back to its default, turns off all plugins and forgets which ones you approved, turns off Start with Windows and shows the welcome tips again. Your skin and plugin files stay. Plugins' saved data is deleted.",
      ),
      { title: t("Reset all settings?"), kind: "warning", okLabel: t("Reset"), cancelLabel: t("Cancel") },
    );
    if (!ok) return;
    await toggleAutostart(false);
    update(() => DEFAULT_STATE);
    void send("widget-recenter", null);
    showToast(t("All settings reset."));
  }

  const windowsLanguage = () => (systemLanguage() === "tr" ? "Türkçe" : "English");

  return (
    <div class="page">
      <h1>{t("General")}</h1>
      <p class="lead">{t("Language, animations, startup and the rest.")}</p>

      <div class="card rows">
        <Row label={t("Language")}>
          <select
            class="select"
            aria-label={t("Language")}
            value={g().language}
            onChange={(e) => setG({ language: e.currentTarget.value as "system" | "en" | "tr" })}
          >
            <option value="system">{t("Windows language ({name})", { name: windowsLanguage() })}</option>
            <option value="en">English</option>
            <option value="tr">Türkçe</option>
          </select>
        </Row>
        <Row label={t("Animations")} hint={t("Fewer turns off spinning, scrolling titles and slides.")}>
          <Segmented
            label={t("Animations")}
            value={g().motion}
            onChange={(v) => setG({ motion: v })}
            options={[
              { value: "system", label: t("Like Windows") },
              { value: "reduce", label: t("Fewer") },
              { value: "full", label: t("All") },
            ]}
          />
        </Row>
        <Row label={t("Start with Windows")} hint={t("Starts quietly in the tray when you sign in.")}>
          <Switch checked={autostart()} label={t("Start with Windows")} onChange={(v) => void toggleAutostart(v)} />
        </Row>
      </div>

      <div class="caption">{t("Keyboard")}</div>
      <div class="card kbd-list">
        <span>
          <kbd>Ctrl</kbd> <kbd>1</kbd>–<kbd>5</kbd>
        </span>
        <span>{t("Switch between the sections of this window")}</span>
        <span>
          <kbd>Ctrl</kbd> <kbd>W</kbd> · <kbd>Esc</kbd>
        </span>
        <span>{t("Close this window (Tonearm keeps running)")}</span>
        <span>
          <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>R</kbd>
        </span>
        <span>{t("Reset appearance when a skin went wrong")}</span>
        <span>
          <kbd>←</kbd> <kbd>→</kbd>
        </span>
        <span>{t("Move between choices in a group")}</span>
      </div>

      <div class="caption">{t("Your data")}</div>
      <div class="card rows">
        <Row
          label={"%APPDATA%\\Tonearm"}
          hint={t("Settings, skins and plugins live here. Uninstalling keeps this folder unless you tick Delete the application data.")}
        >
          <button type="button" class="btn" onClick={() => void native.openExternal("data")}>
            {t("Open folder")}
          </button>
        </Row>
        <Row label={t("Welcome tips")} hint={t("Shows where the widget and the tray icon are.")}>
          <button type="button" class="btn" onClick={() => setG({ firstRunDone: false })}>
            {t("Show again")}
          </button>
        </Row>
        <Row label={t("Reset all settings")}>
          <button type="button" class="btn danger" onClick={() => void resetAll()}>
            {t("Reset all")}
          </button>
        </Row>
      </div>

      <div class="caption">{t("About")}</div>
      <div class="card rows">
        <Row label={`Tonearm ${version() ?? ""}`} hint={t("Works offline and never sends anything anywhere. MIT licensed.")}>
          <div class="actions">
            <button
              type="button"
              class="btn"
              onClick={() => {
                void navigator.clipboard.writeText(`Tonearm ${version() ?? ""}`);
                showToast(t("Version copied."));
              }}
            >
              {t("Copy version")}
            </button>
            <button type="button" class="btn" onClick={() => void native.openExternal("https://github.com/deAYS/tonearm/releases")}>
              {t("Check for new versions")}
            </button>
            <button type="button" class="btn" onClick={() => void native.openExternal("https://github.com/deAYS/tonearm/issues/new?template=bug.yml")}>
              {t("Report a problem")}
            </button>
          </div>
        </Row>
      </div>
      <Show when={!inTauri()}>
        <p class="status">{t("Preview mode: native actions are off.")}</p>
      </Show>
    </div>
  );
}
