import { invoke } from "@tauri-apps/api/core";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { Snapshot } from "../lib/media";

export const inTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export type LibraryKind = "skins" | "plugins";
export interface Screen {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  workX: number;
  workY: number;
  workWidth: number;
  workHeight: number;
  scale: number;
  current: boolean;
}

export interface LibraryEntry {
  name: string;
  size: number;
  modified: number;
}

export const native = {
  loadState: () => invoke<{ json: string | null; recovered: boolean }>("load_state"),
  saveState: (json: string) => invoke<void>("save_state", { json }),
  list: (kind: LibraryKind) => invoke<LibraryEntry[]>("list_library", { kind }),
  readText: (kind: LibraryKind, name: string) => invoke<string>("read_library_text", { kind, name }),
  saveText: (kind: LibraryKind, name: string, text: string, replace = false) =>
    invoke<string>("save_library_text", { kind, name, text, replace }),
  exportSkin: (name: string, text: string) => invoke<boolean>("export_skin", { name, text }),
  openExternal: (target: string) => invoke<void>("open_external", { target }),
  remove: (kind: LibraryKind, name: string) => invoke<void>("remove_library_file", { kind, name }),
  openFolder: (kind: LibraryKind) => invoke<void>("open_library_folder", { kind }),
  mediaNow: () => invoke<Snapshot>("media_now"),
  mediaArt: () => invoke<ArrayBuffer>("media_art"),
  control: (action: "toggle" | "next" | "previous" | "seek", positionMs?: number) =>
    invoke<boolean>("media_control", { action, positionMs }),
  setMediaPrefs: (prefs: { pinned: string | null; ignored: string[] }) => invoke<void>("set_media_prefs", { prefs }),
  openSettings: () => invoke<void>("open_settings_window"),
  notify: (title: string, body: string) => invoke<void>("show_notification", { title, body }),
  setTray: (tooltip: string, labels: string[]) => invoke<void>("set_tray", { text: { tooltip, labels } }),
  quit: () => invoke<void>("quit_app"),
  screens: () => invoke<Screen[]>("screens"),
  log: (line: string) => invoke<void>("log_line", { line }).catch(() => {}),
};

/** Events shared by the widget and Settings windows. */
export interface Events {
  "state-changed": { from: string; json: string };
  "plugin-log": { id: string; level: "info" | "error"; message: string; at: number };
  "plugin-schema": { id: string; schema: unknown };
  "plugin-failed": { id: string; reason: string };
  "plugins-reload": null;
  "skin-preview": { css: string | null };
  "widget-report": { dropped: string[]; skin: string };
  "request-report": null;
  "widget-recenter": null;
  "settings-visible": boolean;
  "request-plugin-info": null;
}

export const send = <K extends keyof Events>(name: K, payload: Events[K]) => emit(name, payload);

export function on<K extends keyof Events>(name: K, fn: (payload: Events[K]) => void): Promise<UnlistenFn> {
  return listen<Events[K]>(name, (e) => fn(e.payload));
}

/** In development, page errors are copied to the terminal running `tauri dev`. */
export function reportErrors(where: string) {
  if (!import.meta.env.DEV || !inTauri()) return;
  window.addEventListener("error", (e) => void native.log(`${where} error: ${e.message} @ ${e.filename}:${e.lineno}`));
  window.addEventListener("unhandledrejection", (e) => void native.log(`${where} rejection: ${String(e.reason)}`));
}
