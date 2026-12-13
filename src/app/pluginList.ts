import { BUILTIN_PLUGINS } from "../lib/plugins/builtins";
import { type PluginMeta, parsePluginHeader } from "../lib/plugins/header";
import { inTauri, native } from "./bridge";

export interface PluginEntry {
  meta: PluginMeta;
  source: string;
}

export interface BrokenPlugin {
  file: string;
  error: string;
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Built-ins first; a file that reuses a taken id is reported, not loaded. */
export async function listPlugins(): Promise<{ plugins: PluginEntry[]; broken: BrokenPlugin[] }> {
  const plugins: PluginEntry[] = BUILTIN_PLUGINS.map((p) => ({ meta: p.meta, source: p.source }));
  const broken: BrokenPlugin[] = [];
  if (!inTauri()) return { plugins, broken };
  const files = await native.list("plugins").catch(() => []);
  for (const f of files) {
    const source = await native.readText("plugins", f.name).catch(() => null);
    if (source === null) {
      broken.push({ file: f.name, error: "Could not read the file." });
      continue;
    }
    const r = parsePluginHeader(source, { builtin: false, file: f.name });
    if (!r.ok) {
      broken.push({ file: f.name, error: r.error });
    } else if (plugins.some((p) => p.meta.id === r.meta.id)) {
      broken.push({ file: f.name, error: `Another plugin already uses the id "${r.meta.id}".` });
    } else {
      plugins.push({ meta: r.meta, source });
    }
  }
  return { plugins, broken };
}
