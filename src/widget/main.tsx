import "../styles/fonts.css";
import "./window.css";
import { listen } from "@tauri-apps/api/event";
import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { PhysicalPosition } from "@tauri-apps/api/dpi";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import { render } from "solid-js/web";
import { native, on as onEvent, reportErrors, send } from "../app/bridge";
import { type CoverLook, coverLook, EMPTY_COVER, sniffImageType } from "../app/cover";
import { listSkins, type LoadedSkin, loadSkin } from "../app/skins";
import { flushState, loadState, state, update } from "../app/store";
import { lang, t } from "../lib/i18n";
import { EMPTY, positionAt, type Snapshot } from "../lib/media";
import { reducedMotion } from "../lib/motion";
import { sanitizeCss } from "../lib/skins";
import { shouldHide, sizeClass } from "../lib/visibility";
import { startWidgetPlugins } from "./plugins";
import { applySize, cornerOf, place, rememberPosition } from "./placement";
import { SkinStage } from "./SkinStage";
import { WidgetView } from "./WidgetView";

const win = getCurrentWindow();
const trackKey = (s: Snapshot) => `${s.source}|${s.title}|${s.artist}|${s.album}`;

function WidgetApp() {
  const [snap, setSnap] = createSignal<Snapshot>(EMPTY);
  const [now, setNow] = createSignal(Date.now());
  const [artUrl, setArtUrl] = createSignal<string | null>(null);
  const [prevArtUrl, setPrevArtUrl] = createSignal<string | null>(null);
  const [changing, setChanging] = createSignal(false);
  const [cover, setCover] = createSignal<CoverLook>(EMPTY_COVER);
  const [skin, setSkin] = createSignal<LoadedSkin | null>(null);
  const [seenTrack, setSeenTrack] = createSignal(false);
  const [idle, setIdle] = createSignal(false);
  const [slot, setSlot] = createSignal<{ id: string; text: string } | null>(null);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const look = () => state().look;
  const widget = () => state().widget;

  // Media from the native side.
  onMount(async () => {
    setSnap(await native.mediaNow().catch(() => EMPTY));
    const stop = await listen<Snapshot>("media", (e) => setSnap(e.payload));
    onCleanup(stop);
  });

  const playing = createMemo(() => snap().status === "playing");
  const layerTop = createMemo(() => widget().layer === "top");
  const idleMinutes = createMemo(() => widget().idleMinutes);
  const userHidden = createMemo(() => widget().hidden);
  const devMode = createMemo(() => look().devMode);
  const mediaPrefs = createMemo(() => JSON.stringify({ pinned: state().media.pinned, ignored: state().media.ignored }));
  const trayTip = createMemo(() => {
    const s = snap();
    return s.title ? `${s.title}${s.artist ? ` · ${s.artist}` : ""}` : "Tonearm";
  });
  createEffect(() => {
    if (snap().title || snap().artist) setSeenTrack(true);
  });

  // Position ticks only while something moves and the widget is visible.
  createEffect(() => {
    if (!playing() || hidden()) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    onCleanup(() => clearInterval(id));
  });
  const position = createMemo(() => positionAt(snap(), now()));
  const hidden = createMemo(() =>
    shouldHide({
      userHidden: userHidden(),
      fullscreen: snap().fullscreen,
      hideFullscreen: widget().hideFullscreen,
      idle: idle() && !settingsOpen(),
      hideIdle: widget().hideIdle,
      seenTrack: seenTrack(),
    }),
  );

  createEffect(
    on(
      () => trackKey(snap()),
      (key, prev) => {
        if (prev === undefined || key === prev) return;
        setChanging(true);
        const id = setTimeout(() => setChanging(false), 450);
        onCleanup(() => clearTimeout(id));
      },
    ),
  );

  // Cover bytes arrive by version; the old one stays for a cross-fade.
  createEffect(
    on(
      () => snap().artVersion,
      async (version) => {
        const old = artUrl();
        if (!version) {
          setPrevArtUrl(old);
          setArtUrl(null);
        } else {
          const buffer = await native.mediaArt().catch(() => null);
          const bytes = buffer ? new Uint8Array(buffer) : new Uint8Array();
          if (!bytes.length) return;
          const url = URL.createObjectURL(new Blob([bytes], { type: sniffImageType(bytes) }));
          setPrevArtUrl(old);
          setArtUrl(url);
        }
        if (old) setTimeout(() => URL.revokeObjectURL(old), 1500);
        setTimeout(() => setPrevArtUrl(null), 600);
      },
    ),
  );

  createEffect(
    on([artUrl, () => look().coverColors], async ([url, colors]) => {
      setCover(await coverLook(url, colors));
    }),
  );

  // Skin loading; a broken skin falls back to Glass.
  createEffect(
    on([() => look().skin, () => state().general.language], async ([id]) => {
      let next: LoadedSkin;
      try {
        next = await loadSkin(id);
      } catch {
        next = await loadSkin("glass");
      }
      skin()?.revoke();
      setSkin(next);
      void send("widget-report", { dropped: next.dropped, skin: next.id });
    }),
  );
  onMount(() => onEvent("request-report", () => void send("widget-report", { dropped: skin()?.dropped ?? [], skin: skin()?.id ?? "" })));

  // Skin dev mode: re-apply a skin file a moment after it is saved.
  createEffect(() => {
    const s = skin();
    if (!devMode() || !s?.file) return;
    let last = 0;
    const id = setInterval(async () => {
      const entry = (await native.list("skins").catch(() => [])).find((f) => f.name === s.file);
      if (!entry) return;
      if (last && entry.modified !== last) setSkin(await loadSkin(s.id).catch(() => s));
      last = entry.modified;
    }, 1000);
    onCleanup(() => clearInterval(id));
  });

  // Window size follows the skin and the scale.
  let placed = false;
  createEffect(
    on([skin, () => look().scale], async ([s, scale]) => {
      if (!s) return;
      await applySize(s.header.width, s.header.height, scale, placed);
      if (!placed) {
        placed = true;
        await place(state(), s.header.width, s.header.height, scale);
        requestAnimationFrame(() => requestAnimationFrame(() => void win.show()));
      }
    }),
  );
  onMount(async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = await win.onMoved(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void rememberPosition(), 400);
    });
    onCleanup(stop);
  });

  createEffect(() => void win.setAlwaysOnTop(layerTop()));

  // Idle: nothing playing for a while.
  createEffect(() => {
    if (playing()) {
      setIdle(false);
      return;
    }
    const id = setTimeout(() => setIdle(true), idleMinutes() * 60_000);
    onCleanup(() => clearTimeout(id));
  });

  createEffect(() => void win.setIgnoreCursorEvents(hidden()));

  createEffect(() => void native.setMediaPrefs(JSON.parse(mediaPrefs())).catch(() => {}));

  // Tray text follows the language, the track and whether the widget is hidden.
  createEffect(() => {
    lang();
    void native
      .setTray(trayTip(), [
        t("Settings"),
        userHidden() ? t("Show widget") : t("Hide widget"),
        t("Play or pause"),
        t("Next track"),
        t("Reset appearance"),
        t("Quit Tonearm"),
      ])
      .catch(() => {});
  });

  const setHidden = (h: boolean) => update((s) => ({ ...s, widget: { ...s.widget, hidden: h } }));
  const control = (action: "toggle" | "next" | "previous" | "seek", positionMs?: number) =>
    void native.control(action, positionMs).catch(() => {});

  onMount(async () => {
    const stops = await Promise.all([
      listen<string>("tray", (e) => {
        if (e.payload === "toggle-widget") setHidden(!widget().hidden);
        if (e.payload === "play-pause") control("toggle");
        if (e.payload === "next") control("next");
      }),
      onEvent("settings-visible", (open) => setSettingsOpen(open)),
      onEvent("widget-recenter", async () => {
        const s = skin();
        if (!s) return;
        const screens = await native.screens();
        if (screens[0]) {
          const p = cornerOf(screens[0], s.header.width, s.header.height, look().scale);
          await win.setPosition(new PhysicalPosition(p.x, p.y));
        }
      }),
      listen("quit-requested", async () => {
        await flushState();
        await native.quit();
      }),
    ]);
    onCleanup(() => {
      for (const stop of stops) stop();
    });
    if (!state().general.firstRunDone) void native.openSettings();
  });

  const plugins = startWidgetPlugins({ snap, position, setSlot });
  onCleanup(() => plugins.dispose());

  async function openMenu() {
    const skins = await listSkins();
    const skinItems = await Promise.all(
      skins.map((s) =>
        CheckMenuItem.new({
          text: s.header.name,
          checked: s.id === look().skin,
          action: () => update((st) => ({ ...st, look: { ...st.look, skin: s.id } })),
        }),
      ),
    );
    const menu = await Menu.new({
      items: [
        await MenuItem.new({ text: t("Settings"), action: () => void native.openSettings() }),
        await Submenu.new({ text: t("Skin"), items: skinItems }),
        await CheckMenuItem.new({
          text: t("Lock position"),
          checked: widget().locked,
          action: () => update((s) => ({ ...s, widget: { ...s.widget, locked: !s.widget.locked } })),
        }),
        await CheckMenuItem.new({
          text: t("Keep on top"),
          checked: widget().layer === "top",
          action: () =>
            update((s) => ({ ...s, widget: { ...s.widget, layer: s.widget.layer === "top" ? "normal" : "top" } })),
        }),
        await MenuItem.new({ text: t("Hide widget"), action: () => setHidden(true) }),
        await PredefinedMenuItem.new({ item: "Separator" }),
        await MenuItem.new({
          text: t("Quit Tonearm"),
          action: async () => {
            await flushState();
            await native.quit();
          },
        }),
      ],
    });
    await menu.popup();
  }

  const customCss = createMemo(() => (look().customCssOn ? sanitizeCss(look().customCss).css : ""));
  const vars = createMemo(() => ({
    ...cover().vars,
    "--ta-play-state": playing() && !hidden() && !reducedMotion() ? "running" : "paused",
  }));

  return (
    <SkinStage
      skin={skin()}
      customCss={customCss()}
      vars={vars()}
      zoom={look().scale}
      opacity={look().opacity}
      view={() => (
        <WidgetView
          snap={snap()}
          artUrl={artUrl()}
          prevArtUrl={prevArtUrl()}
          artAspect={cover().aspect}
          changing={changing()}
          position={position()}
          slot={slot()}
          locked={widget().locked}
          hidden={hidden()}
          motion={reducedMotion() ? "reduce" : "full"}
          size={sizeClass(look().scale)}
          labels={{
            empty: t("Play something"),
            play: t("Play"),
            pause: t("Pause"),
            next: t("Next track"),
            previous: t("Previous track"),
            seek: t("Position in track"),
          }}
          onControl={control}
          onDrag={() => {
            if (!widget().locked) void win.startDragging();
          }}
          onMenu={() => void openMenu()}
        />
      )}
    />
  );
}

async function boot() {
  reportErrors("widget");
  await loadState();
  render(() => <WidgetApp />, document.getElementById("root")!);
}

void boot();
