import { ask } from "@tauri-apps/plugin-dialog";
import { createEffect, createResource, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { native, on as onEvent, send } from "../app/bridge";
import { listPlugins, type PluginEntry, sha256 } from "../app/pluginList";
import { state, update } from "../app/store";
import { lang, t } from "../lib/i18n";
import type { Permission } from "../lib/plugins/header";
import type { Label, SettingsSchema } from "../lib/plugins/protocol";
import { Switch, showToast } from "./ui";

interface LogLine {
  level: "info" | "error";
  message: string;
  at: number;
}

const PERMISSION_TEXT: Record<Permission, string> = {
  track: "Can read the title, artist and app of everything you play, including browser tabs.",
  slot: "Can show one short line of text on the widget.",
  notify: "Can show Windows notifications, at most one every 30 seconds.",
};

const label = (l: Label) => (typeof l === "string" ? l : (lang() === "tr" && l.tr) || l.en);

function SettingsForm(props: { id: string; schema: SettingsSchema }) {
  const values = () => state().plugins.settings[props.id] ?? {};
  const set = (key: string, value: unknown) =>
    update((s) => ({
      ...s,
      plugins: { ...s.plugins, settings: { ...s.plugins.settings, [props.id]: { ...values(), [key]: value } } },
    }));
  return (
    <div class="rows" style={{ "margin-top": "8px" }}>
      <For each={Object.entries(props.schema)}>
        {([key, field]) => (
          <div class="row" style={{ padding: "10px 0" }}>
            <div class="text">
              <div class="label">{label(field.label)}</div>
            </div>
            {field.type === "boolean" ? (
              <Switch
                checked={(values()[key] as boolean | undefined) ?? field.default}
                label={label(field.label)}
                onChange={(v) => set(key, v)}
              />
            ) : field.type === "select" ? (
              <select
                class="select"
                aria-label={label(field.label)}
                value={String(values()[key] ?? field.default)}
                onChange={(e) => set(key, e.currentTarget.value)}
              >
                <For each={field.options}>{(o) => <option value={o.value}>{label(o.label)}</option>}</For>
              </select>
            ) : (
              <input
                class="select"
                type="number"
                aria-label={label(field.label)}
                min={field.min}
                max={field.max}
                step={field.step ?? 1}
                value={Number(values()[key] ?? field.default)}
                onChange={(e) => set(key, Math.min(field.max, Math.max(field.min, Number(e.currentTarget.value))))}
              />
            )}
          </div>
        )}
      </For>
    </div>
  );
}

export function PluginsPane() {
  const [list, { refetch }] = createResource(listPlugins);
  const [schemas, setSchemas] = createSignal<Record<string, SettingsSchema>>({});
  const [logs, setLogs] = createSignal<Record<string, LogLine[]>>({});
  const [problems, setProblems] = createSignal<Record<string, string>>({});
  const [changed, setChanged] = createSignal<Record<string, boolean>>({});
  const enabled = () => state().plugins.enabled;

  onMount(async () => {
    const stops = await Promise.all([
      onEvent("plugin-schema", ({ id, schema }) => setSchemas((s) => ({ ...s, [id]: schema as SettingsSchema }))),
      onEvent("plugin-log", ({ id, level, message, at }) =>
        setLogs((l) => ({ ...l, [id]: [...(l[id] ?? []), { level, message, at }].slice(-200) })),
      ),
      onEvent("plugin-failed", ({ id, reason }) => setProblems((p) => ({ ...p, [id]: reason }))),
    ]);
    onCleanup(() => {
      for (const stop of stops) stop();
    });
    void send("request-plugin-info", null);
  });

  // A third-party plugin whose file changed needs a fresh approval.
  const checkChanged = async (plugins: PluginEntry[]) => {
    const out: Record<string, boolean> = {};
    for (const p of plugins) {
      const saved = enabled()[p.meta.id];
      if (!p.meta.builtin && saved && (await sha256(p.source)) !== saved.hash) out[p.meta.id] = true;
    }
    setChanged(out);
  };
  createEffect(() => {
    const l = list()?.plugins ?? [];
    enabled();
    void checkChanged(l);
  });
  const plugins = () => list()?.plugins ?? [];

  async function turnOn(p: PluginEntry) {
    if (!p.meta.builtin) {
      const perms = p.meta.permissions.map((x) => t(PERMISSION_TEXT[x])).join("\n");
      const ok = await ask(
        [
          t("By {author} (not verified) · {file}", { author: p.meta.author || t("unknown author"), file: p.meta.file ?? "" }),
          "",
          perms || t("It asks for no permissions."),
          "",
          t("It cannot use the internet, read your files or change Tonearm."),
        ].join("\n"),
        { title: t("Turn on {name}?", { name: p.meta.name }), kind: "warning", okLabel: t("Turn on"), cancelLabel: t("Cancel") },
      );
      if (!ok) return;
    }
    const hash = p.meta.builtin ? "" : await sha256(p.source);
    setProblems((x) => ({ ...x, [p.meta.id]: "" }));
    update((s) => ({
      ...s,
      plugins: {
        ...s.plugins,
        enabled: { ...s.plugins.enabled, [p.meta.id]: { hash } },
        slotFrom: s.plugins.slotFrom ?? (p.meta.permissions.includes("slot") ? p.meta.id : null),
      },
    }));
  }

  function turnOff(id: string) {
    update((s) => {
      const next = { ...s.plugins.enabled };
      delete next[id];
      return { ...s, plugins: { ...s.plugins, enabled: next } };
    });
  }

  async function deleteData(p: PluginEntry) {
    const ok = await ask(t("Delete what {name} has saved? Its settings stay.", { name: p.meta.name }), {
      title: t("Delete saved data?"),
      kind: "warning",
      okLabel: t("Delete"),
      cancelLabel: t("Cancel"),
    });
    if (!ok) return;
    update((s) => {
      const storage = { ...s.plugins.storage };
      delete storage[p.meta.id];
      return { ...s, plugins: { ...s.plugins, storage } };
    });
    void send("plugins-reload", null);
    showToast(t("Saved data deleted."));
  }

  async function remove(p: PluginEntry) {
    if (!p.meta.file) return;
    const ok = await ask(t("Remove {name}? The file goes to the Recycle Bin and its saved data and settings are deleted.", { name: p.meta.name }), {
      title: t("Remove plugin?"),
      kind: "warning",
      okLabel: t("Remove"),
      cancelLabel: t("Cancel"),
    });
    if (!ok) return;
    await native.remove("plugins", p.meta.file).catch((e) => showToast(String(e)));
    update((s) => {
      const enabledNext = { ...s.plugins.enabled };
      const storage = { ...s.plugins.storage };
      const settings = { ...s.plugins.settings };
      delete enabledNext[p.meta.id];
      delete storage[p.meta.id];
      delete settings[p.meta.id];
      return { ...s, plugins: { ...s.plugins, enabled: enabledNext, storage, settings } };
    });
    await refetch();
  }

  const size = (id: string) => {
    const data = state().plugins.storage[id];
    return data ? `${Math.max(1, Math.round(JSON.stringify(data).length / 1024))} KB` : "";
  };

  return (
    <div class="page">
      <h1>{t("Plugins")}</h1>
      <p class="lead">
        {t("Small add-ons that react to what you play. They run in a sandbox: no internet, no files, no access to Tonearm itself.")}
      </p>
      <div class="actions" style={{ "margin-bottom": "14px" }}>
        <button type="button" class="btn" onClick={() => void native.openFolder("plugins")}>
          {t("Open plugins folder")}
        </button>
        <button
          type="button"
          class="btn"
          onClick={() => {
            void refetch();
            void send("plugins-reload", null);
            setLogs({});
            showToast(t("Plugins reloaded."));
          }}
        >
          {t("Reload plugins")}
        </button>
        <button type="button" class="btn" onClick={() => void native.openExternal("https://github.com/deAYS/tonearm/blob/main/docs/plugins.md")}>
          {t("Write a plugin")}
        </button>
      </div>

      <div class="card rows">
        <For each={plugins()}>
          {(p) => {
            const on = () => p.meta.id in enabled() && !changed()[p.meta.id];
            return (
              <article class="plugin" aria-labelledby={`p-${p.meta.id}`}>
                <header>
                  <div style={{ flex: 1 }}>
                    <h3 id={`p-${p.meta.id}`}>{p.meta.builtin ? t(p.meta.name) : p.meta.name}</h3>
                    <div class="by">
                      {p.meta.builtin ? t("Built-in") : (p.meta.author || t("unknown author"))} · {p.meta.version || "0"} ·{" "}
                      {p.meta.builtin ? p.meta.id : p.meta.file}
                    </div>
                  </div>
                  <Switch checked={on()} label={p.meta.name} onChange={(v) => (v ? void turnOn(p) : turnOff(p.meta.id))} />
                </header>
                <p class="desc">{p.meta.builtin ? t(p.meta.description) : p.meta.description}</p>
                <ul class="perms">
                  <For each={p.meta.permissions}>{(perm) => <li>· {t(PERMISSION_TEXT[perm])}</li>}</For>
                </ul>
                <Show when={changed()[p.meta.id]}>
                  <p class="status" style={{ color: "var(--danger)" }}>
                    {t("The file changed since you turned it on.")}{" "}
                    <button type="button" class="btn" onClick={() => void turnOn(p)}>
                      {t("Review and turn on")}
                    </button>
                  </p>
                </Show>
                <Show when={problems()[p.meta.id]}>
                  <p class="status" style={{ color: "var(--danger)" }}>
                    {t("Tonearm turned it off: {reason}", { reason: problems()[p.meta.id]! })}
                  </p>
                </Show>
                <Show when={p.meta.permissions.includes("notify") && on()}>
                  <p class="status">{t("Nothing showing? Check that Windows notifications are on and Do not disturb is off.")}</p>
                </Show>
                <Show when={on() || size(p.meta.id) || (logs()[p.meta.id]?.length ?? 0) > 0 || !p.meta.builtin}>
                  <details>
                    <summary>{t("Options and log")}</summary>
                    <Show when={schemas()[p.meta.id]}>
                      <SettingsForm id={p.meta.id} schema={schemas()[p.meta.id]!} />
                    </Show>
                    <div class="actions" style={{ margin: "10px 0" }}>
                      <Show when={p.meta.permissions.includes("slot")}>
                        <button
                          type="button"
                          class="btn"
                          disabled={state().plugins.slotFrom === p.meta.id}
                          onClick={() => update((s) => ({ ...s, plugins: { ...s.plugins, slotFrom: p.meta.id } }))}
                        >
                          {state().plugins.slotFrom === p.meta.id ? t("Its line is on the widget") : t("Show its line on the widget")}
                        </button>
                      </Show>
                      <Show when={size(p.meta.id)}>
                        <button type="button" class="btn" onClick={() => void deleteData(p)}>
                          {t("Delete saved data ({size})", { size: size(p.meta.id) })}
                        </button>
                      </Show>
                      <Show when={!p.meta.builtin}>
                        <button type="button" class="btn danger" onClick={() => void remove(p)}>
                          {t("Remove plugin")}
                        </button>
                      </Show>
                      <Show when={(logs()[p.meta.id]?.length ?? 0) > 0}>
                        <button
                          type="button"
                          class="btn"
                          onClick={() => {
                            void navigator.clipboard.writeText((logs()[p.meta.id] ?? []).map((l) => `${l.level}: ${l.message}`).join("\n"));
                            showToast(t("Log copied."));
                          }}
                        >
                          {t("Copy log")}
                        </button>
                      </Show>
                    </div>
                    <Show when={(logs()[p.meta.id]?.length ?? 0) > 0}>
                      <pre class="log">
                        <For each={logs()[p.meta.id]}>{(l) => <div class={l.level === "error" ? "error" : ""}>{l.message}</div>}</For>
                      </pre>
                    </Show>
                  </details>
                </Show>
              </article>
            );
          }}
        </For>
      </div>

      <Show when={(list()?.broken.length ?? 0) > 0}>
        <div class="caption">{t("Files that could not load")}</div>
        <div class="card rows">
          <For each={list()?.broken}>
            {(b) => (
              <div class="row">
                <div class="text">
                  <div class="label">{b.file}</div>
                  <div class="hint">{b.error}</div>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
