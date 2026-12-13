import { type Accessor, createEffect, createMemo, on, type Setter } from "solid-js";
import { native, on as onEvent, send } from "../app/bridge";
import { listPlugins, sha256 } from "../app/pluginList";
import { state, update } from "../app/store";
import { lang, t } from "../lib/i18n";
import { type Snapshot, sourceName } from "../lib/media";
import { PluginHost } from "../lib/plugins/host";

interface Context {
  snap: Accessor<Snapshot>;
  position: Accessor<number>;
  setSlot: Setter<{ id: string; text: string } | null>;
}

function disable(id: string) {
  update((s) => {
    const enabled = { ...s.plugins.enabled };
    delete enabled[id];
    return { ...s, plugins: { ...s.plugins, enabled } };
  });
}

/** Runs enabled plugins in workers next to the widget and feeds them track and playback events. */
export function startWidgetPlugins(ctx: Context) {
  const slots = new Map<string, string>();
  const schemas = new Map<string, unknown>();
  const recent = new Map<string, { level: "info" | "error"; message: string; at: number }[]>();
  const names = new Map<string, string>();

  const pickSlot = () => {
    const chosen = state().plugins.slotFrom;
    const text = chosen ? slots.get(chosen) : undefined;
    if (chosen && text) return ctx.setSlot({ id: chosen, text });
    for (const [id, value] of slots) if (value) return ctx.setSlot({ id, text: value });
    ctx.setSlot(null);
  };

  const host = new PluginHost({
    slot(id, text) {
      slots.set(id, text);
      pickSlot();
    },
    notify(_id, title, body) {
      void native.notify(title, body).catch(() => {});
    },
    log(id, level, message) {
      const line = { level, message, at: Date.now() };
      recent.set(id, [...(recent.get(id) ?? []), line].slice(-50));
      void send("plugin-log", { id, ...line });
    },
    storageSave(id, data) {
      update((s) => ({ ...s, plugins: { ...s.plugins, storage: { ...s.plugins.storage, [id]: data } } }));
    },
    schema(id, schema) {
      schemas.set(id, schema);
      void send("plugin-schema", { id, schema });
    },
    failed(id, reason) {
      slots.delete(id);
      pickSlot();
      disable(id);
      void send("plugin-failed", { id, reason });
      void native.notify(t("Plugin turned off"), `${names.get(id) ?? id}: ${reason}`).catch(() => {});
    },
  });

  let syncing = Promise.resolve();
  const sync = () => {
    syncing = syncing.then(async () => {
      const wanted = state().plugins.enabled;
      for (const id of host.running()) {
        if (!(id in wanted)) {
          host.stop(id);
          slots.delete(id);
        }
      }
      const missing = Object.keys(wanted).filter((id) => !host.running().includes(id));
      if (!missing.length) {
        pickSlot();
        return;
      }
      const { plugins } = await listPlugins();
      for (const id of missing) {
        const entry = plugins.find((p) => p.meta.id === id);
        if (!entry) continue;
        names.set(id, entry.meta.name);
        if (!entry.meta.builtin && (await sha256(entry.source)) !== wanted[id]?.hash) {
          disable(id);
          void send("plugin-failed", { id, reason: t("The file changed since you turned it on.") });
          continue;
        }
        host.start(entry.meta, entry.source, {
          locale: lang(),
          storage: state().plugins.storage[id] ?? {},
          settings: state().plugins.settings[id] ?? {},
        });
      }
      pickSlot();
      sendTrack();
      sendPlayback();
    });
  };

  const sendTrack = () => {
    const s = ctx.snap();
    host.track(
      s.title || s.artist
        ? { title: s.title, artist: s.artist, album: s.album, source: sourceName(s.source ?? ""), durationMs: s.durationMs }
        : null,
    );
  };

  const sendPlayback = () => {
    const s = ctx.snap();
    const st = s.status === "unsupported" ? "none" : s.status;
    host.playback({ state: st, positionMs: Math.round(ctx.position()), durationMs: s.durationMs, at: Date.now() });
  };

  const enabledKey = createMemo(() => JSON.stringify(Object.keys(state().plugins.enabled).sort()));
  const slotFrom = createMemo(() => state().plugins.slotFrom);
  createEffect(on(enabledKey, sync));
  createEffect(on(() => `${ctx.snap().source}|${ctx.snap().title}|${ctx.snap().artist}|${ctx.snap().album}`, sendTrack, { defer: true }));
  createEffect(
    on(
      () => `${ctx.snap().status}|${ctx.snap().positionMs}|${ctx.snap().durationMs}|${ctx.snap().title}`,
      sendPlayback,
      { defer: true },
    ),
  );
  createEffect(on(lang, (l) => host.locale(l), { defer: true }));
  createEffect(on(slotFrom, pickSlot, { defer: true }));

  let lastSettings = "";
  createEffect(() => {
    const all = state().plugins.settings;
    const json = JSON.stringify(all);
    if (json === lastSettings) return;
    const before = lastSettings ? (JSON.parse(lastSettings) as typeof all) : {};
    lastSettings = json;
    for (const id of host.running()) {
      if (JSON.stringify(before[id]) !== JSON.stringify(all[id])) host.settings(id, all[id] ?? {});
    }
  });

  void onEvent("request-plugin-info", () => {
    for (const [id, schema] of schemas) void send("plugin-schema", { id, schema });
    for (const [id, lines] of recent) for (const l of lines) void send("plugin-log", { id, ...l });
  });

  void onEvent("plugins-reload", () => {
    recent.clear();
    host.stopAll();
    slots.clear();
    sync();
  });

  return { dispose: () => host.dispose() };
}
