import "../styles/fonts.css";
import "./settings.css";
import { message } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createSignal, For, type JSX, Match, onCleanup, onMount, Switch } from "solid-js";
import { render } from "solid-js/web";
import { inTauri, native, reportErrors, send } from "../app/bridge";
import { flushState, loadState, recovered, state, update } from "../app/store";
import { t } from "../lib/i18n";
import { GeneralPane } from "./GeneralPane";
import { NowPlayingPane } from "./NowPlayingPane";
import { PluginsPane } from "./PluginsPane";
import { SkinsPane } from "./SkinsPane";
import { Icon, showToast, Toast } from "./ui";
import { WidgetPane } from "./WidgetPane";

type Section = "now" | "widget" | "skins" | "plugins" | "general";

const SECTIONS: { id: Section; label: string; icon: () => JSX.Element }[] = [
  { id: "now", label: "Now playing", icon: Icon.playing },
  { id: "widget", label: "Widget", icon: Icon.widget },
  { id: "skins", label: "Skins", icon: Icon.skins },
  { id: "plugins", label: "Plugins", icon: Icon.plugins },
  { id: "general", label: "General", icon: Icon.general },
];

const win = inTauri() ? getCurrentWindow() : null;

async function closeWindow() {
  await flushState();
  if (!state().general.closeTipShown) {
    update((s) => ({ ...s, general: { ...s.general, closeTipShown: true } }));
    await flushState();
    await message(t("Tonearm is still running. Quit it from this window, the widget's right-click menu or the tray icon."), {
      title: "Tonearm",
      kind: "info",
    }).catch(() => {});
  }
  void send("settings-visible", false);
  await win?.close();
}

async function quit() {
  await flushState();
  await native.quit();
}

function App() {
  const [section, setSection] = createSignal<Section>("now");
  let content!: HTMLElement;

  const go = (s: Section) => {
    setSection(s);
    content.scrollTop = 0;
  };

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, textarea, select");
      if (e.ctrlKey && !e.altKey && /^[1-5]$/.test(e.key)) {
        e.preventDefault();
        go(SECTIONS[Number(e.key) - 1]!.id);
      } else if (e.ctrlKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        void closeWindow();
      } else if (e.key === "Escape" && !typing) {
        void closeWindow();
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "r") {
        e.preventDefault();
        update((s) => ({ ...s, look: { ...s.look, skin: "glass", scale: 1, opacity: 1, customCssOn: false } }));
        showToast(t("Appearance reset."));
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    onCleanup(() => window.removeEventListener("keydown", onKey, { capture: true }));
    if (recovered()) showToast(t("Your settings file could not be read. Tonearm used the last good copy."));
  });

  return (
    <div class="app">
      <header class="titlebar">
        <div class="drag" data-tauri-drag-region>
          <div class="brand">
            <Icon.logo />
            Tonearm
          </div>
        </div>
        <button type="button" class="winbtn" aria-label={t("Minimise")} onClick={() => void win?.minimize()}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M0 5h10" stroke="currentColor" />
          </svg>
        </button>
        <button type="button" class="winbtn close" aria-label={t("Close")} onClick={() => void closeWindow()}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M0 0l10 10M10 0L0 10" stroke="currentColor" />
          </svg>
        </button>
      </header>

      <nav class="side" aria-label={t("Settings sections")}>
        <For each={SECTIONS}>
          {(s, i) => (
            <button
              type="button"
              class="navbtn"
              aria-current={section() === s.id ? "page" : undefined}
              onClick={() => go(s.id)}
            >
              <s.icon />
              {t(s.label)}
              <kbd>Ctrl {i() + 1}</kbd>
            </button>
          )}
        </For>
        <div class="grow" />
        <button type="button" class="quit" onClick={() => void quit()}>
          {t("Quit Tonearm")}
        </button>
      </nav>

      <main class="content" ref={content} tabIndex={-1}>
        <Switch>
          <Match when={section() === "now"}>
            <NowPlayingPane />
          </Match>
          <Match when={section() === "widget"}>
            <WidgetPane />
          </Match>
          <Match when={section() === "skins"}>
            <SkinsPane />
          </Match>
          <Match when={section() === "plugins"}>
            <PluginsPane />
          </Match>
          <Match when={section() === "general"}>
            <GeneralPane />
          </Match>
        </Switch>
      </main>
      <Toast />
    </div>
  );
}

async function boot() {
  reportErrors("settings");
  await loadState();
  render(() => <App />, document.getElementById("root")!);
  if (!win) return;
  void send("settings-visible", true);
  requestAnimationFrame(() => requestAnimationFrame(() => void win.show().then(() => win.setFocus())));
}

void boot();
