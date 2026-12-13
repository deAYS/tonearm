import { ask, save } from "@tauri-apps/plugin-dialog";
import { createResource, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { native, on as onEvent, send } from "../app/bridge";
import { listSkins, type LoadedSkin, loadSkin, type SkinInfo } from "../app/skins";
import { state, update } from "../app/store";
import { t } from "../lib/i18n";
import { CONTRACT, makePack, parsePack, parseSkinHeader, sanitizeCss } from "../lib/skins";
import { type Fixture, Preview } from "./Preview";
import { Row, Switch, SwitchRow, showToast } from "./ui";

const CARD_W = 268;
const CARD_H = 160;
const fit = (s: LoadedSkin | undefined) => (s ? Math.min(1, CARD_W / s.header.width, CARD_H / s.header.height) : 1);

function SkinCard(props: { info: SkinInfo; selected: boolean; sample: Fixture; onPick: () => void }) {
  const [skin] = createResource(() => props.info.id, (id) => loadSkin(id).catch(() => null));
  const [hover, setHover] = createSignal(false);
  const tooNew = () => props.info.header.contract > CONTRACT;
  return (
    <button
      type="button"
      class="skin-card"
      aria-pressed={props.selected}
      aria-label={`${props.info.header.name}${props.selected ? `, ${t("in use")}` : ""}`}
      onClick={props.onPick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div class="stage" aria-hidden="true" inert>
        <Show when={skin()}>
          <Preview skin={skin()!} zoom={fit(skin()!)} sample={props.sample} animate={hover() || props.selected} />
        </Show>
      </div>
      <div class="meta">
        <div class="name">
          {props.info.header.name}
          <span class={props.info.builtin ? "chip" : "chip acc"}>{props.info.builtin ? t("Built-in") : t("Imported")}</span>
          <Show when={props.selected}>
            <span class="chip acc">{t("In use")}</span>
          </Show>
        </div>
        <div class="tag">
          {props.info.header.description || " "}
          {props.info.header.author && !props.info.builtin ? ` · ${props.info.header.author}` : ""}
        </div>
        <Show when={tooNew()}>
          <span class="chip warn">{t("Made for a newer Tonearm")}</span>
        </Show>
      </div>
    </button>
  );
}

export function SkinsPane() {
  const [skins, { refetch }] = createResource(listSkins);
  const [fixture, setFixture] = createSignal<Fixture>("live");
  const [dropped, setDropped] = createSignal<string[]>([]);
  const look = () => state().look;
  const setLook = (p: Partial<ReturnType<typeof look>>) => update((s) => ({ ...s, look: { ...s.look, ...p } }));
  const current = () => skins()?.find((s) => s.id === look().skin);
  let fileInput!: HTMLInputElement;

  onMount(async () => {
    const stop = await onEvent("widget-report", (r) => setDropped(r.dropped));
    onCleanup(stop);
    void send("request-report", null);
  });

  async function importFile(file: File) {
    if (file.size > 8 * 1024 * 1024) return showToast(t("That file is larger than 8 MB."));
    const text = await file.text();
    const name = file.name.replace(/[\\/:*?"<>|]/g, "_");
    if (name.toLowerCase().endsWith(".json")) {
      const r = parsePack(text);
      if (!r.ok) return showToast(r.error);
    } else if (!name.toLowerCase().endsWith(".css")) {
      return showToast(t("Pick a .css or .tonearm-skin.json file."));
    }
    const existing = (await native.list("skins").catch(() => [])).some((f) => f.name.toLowerCase() === name.toLowerCase());
    let replace = false;
    if (existing) {
      replace = await ask(t("A skin file named {name} is already there. Replace it? The old one goes to the Recycle Bin.", { name }), {
        title: t("Replace skin?"),
        kind: "warning",
        okLabel: t("Replace"),
        cancelLabel: t("Keep both"),
      });
    }
    try {
      const saved = await native.saveText("skins", name, text, replace);
      await refetch();
      setLook({ skin: `file:${saved}` });
      showToast(t("Skin added."));
    } catch (e) {
      showToast(String(e));
    }
  }

  async function exportCurrent() {
    const info = current();
    if (!info) return;
    const loaded = await loadSkin(info.id);
    let css = "";
    let assets: Record<string, string> | undefined;
    if (info.builtin) {
      css = (await import("../app/skins")).BUILTIN_SKINS.find((s) => s.id === info.id)?.css ?? "";
    } else if (info.file) {
      const text = await native.readText("skins", info.file);
      const pack = info.file.endsWith(".json") ? parsePack(text) : null;
      css = pack?.ok ? pack.pack.css : text;
      assets = pack?.ok ? pack.pack.assets : undefined;
    }
    const path = await save({
      defaultPath: `${info.header.name}.tonearm-skin.json`,
      filters: [{ name: "Tonearm skin", extensions: ["json"] }],
    });
    if (!path) return;
    const target = path.toLowerCase().endsWith(".tonearm-skin.json") ? path : path.replace(/(\.json)?$/i, ".tonearm-skin.json");
    const header = parseSkinHeader(css, info.file);
    await native
      .exportSkin(
        target,
        makePack({
          name: info.header.name,
          author: header.author,
          description: header.description,
          css,
          width: loaded.header.width,
          height: loaded.header.height,
          assets,
        }),
      )
      .then(() => showToast(t("Skin saved.")))
      .catch((e) => showToast(String(e)));
    loaded.revoke();
  }

  async function removeCurrent() {
    const info = current();
    if (!info?.file) return;
    const ok = await ask(t("Remove {name}? The file goes to the Recycle Bin and Tonearm switches to Glass.", { name: info.header.name }), {
      title: t("Remove skin?"),
      kind: "warning",
      okLabel: t("Remove"),
      cancelLabel: t("Cancel"),
    });
    if (!ok) return;
    await native.remove("skins", info.file).catch((e) => showToast(String(e)));
    setLook({ skin: "glass" });
    await refetch();
  }

  const customDropped = () => (look().customCss ? sanitizeCss(look().customCss).dropped : []);

  return (
    <div class="page">
      <h1>{t("Skins")}</h1>
      <p class="lead">{t("Pick a look, import one, or write your own CSS.")}</p>

      <div class="actions" style={{ "margin-bottom": "14px" }}>
        <button type="button" class="btn primary" onClick={() => fileInput.click()}>
          {t("Import skin")}
        </button>
        <button type="button" class="btn" onClick={() => void native.openFolder("skins")}>
          {t("Open skins folder")}
        </button>
        <button type="button" class="btn" onClick={() => void refetch()}>
          {t("Reload skins")}
        </button>
        <button type="button" class="btn" onClick={() => void exportCurrent()}>
          {t("Export current skin")}
        </button>
        <Show when={current() && !current()!.builtin}>
          <button type="button" class="btn danger" onClick={() => void removeCurrent()}>
            {t("Remove current skin")}
          </button>
        </Show>
        <input
          ref={fileInput}
          type="file"
          accept=".css,.json"
          hidden
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            if (f) void importFile(f);
            e.currentTarget.value = "";
          }}
        />
      </div>

      <ul class="gallery">
        <For each={skins() ?? []}>
          {(info) => (
            <li>
              <SkinCard info={info} selected={info.id === look().skin} sample={fixture()} onPick={() => setLook({ skin: info.id })} />
            </li>
          )}
        </For>
      </ul>

      <div class="caption">{t("Colour")}</div>
      <div class="card rows">
        <SwitchRow
          label={t("Colours from the cover")}
          hint={t("Skins that support it take their accent from the album art.")}
          checked={look().coverColors}
          onChange={(v) => setLook({ coverColors: v })}
        />
      </div>

      <div class="caption">{t("Advanced")}</div>
      <div class="card rows">
        <Row label={t("Custom CSS")} hint={t("Applied on top of any skin. Saved as you type.")}>
          <Switch checked={look().customCssOn} label={t("Custom CSS")} onChange={(v) => setLook({ customCssOn: v })} />
        </Row>
        <div style={{ padding: "12px 16px" }}>
          <textarea
            class="code"
            spellcheck={false}
            aria-label={t("Custom CSS")}
            placeholder={".ta-title { letter-spacing: 0.04em; }"}
            value={look().customCss}
            onInput={(e) => setLook({ customCss: e.currentTarget.value })}
            onKeyDown={(e) => {
              if (e.key !== "Tab") return;
              e.preventDefault();
              const el = e.currentTarget;
              el.setRangeText("  ", el.selectionStart, el.selectionEnd, "end");
              setLook({ customCss: el.value });
            }}
          />
          <Show when={customDropped().length > 0}>
            <p class="status">{t("Removed because they load files from outside Tonearm:")}</p>
            <pre class="log">{customDropped().join("\n")}</pre>
          </Show>
        </div>
        <SwitchRow
          label={t("Skin dev mode")}
          hint={t("Re-applies the current skin file a second after you save it in your editor.")}
          checked={look().devMode}
          onChange={(v) => setLook({ devMode: v })}
        />
        <Row label={t("Preview with")} hint={t("Try skins against awkward cases.")}>
          <select class="select" aria-label={t("Preview with")} value={fixture()} onChange={(e) => setFixture(e.currentTarget.value as Fixture)}>
            <option value="live">{t("What is playing")}</option>
            <option value="long">{t("A very long title")}</option>
            <option value="noart">{t("No cover")}</option>
            <option value="paused">{t("Paused")}</option>
            <option value="notimeline">{t("No timeline")}</option>
            <option value="rtl">{t("Right-to-left text")}</option>
            <option value="nothing">{t("Nothing playing")}</option>
          </select>
        </Row>
        <Show when={dropped().length > 0}>
          <div style={{ padding: "12px 16px" }}>
            <p class="status">{t("Rules removed from the current skin:")}</p>
            <pre class="log">{dropped().join("\n")}</pre>
          </div>
        </Show>
        <Row label={t("Writing a skin")} hint={t("The class names, variables and examples are in the skin guide.")}>
          <button type="button" class="btn" onClick={() => void native.openExternal("https://github.com/deAYS/tonearm/blob/main/docs/skins.md")}>
            {t("Open the skin guide")}
          </button>
        </Row>
      </div>
    </div>
  );
}
