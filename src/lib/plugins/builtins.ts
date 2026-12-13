import endsAt from "../../plugins/ends-at.plugin.js?raw";
import listeningLog from "../../plugins/listening-log.plugin.js?raw";
import trackToast from "../../plugins/track-toast.plugin.js?raw";
import { type PluginMeta, parsePluginHeader } from "./header";

function builtin(source: string, name: string): { meta: PluginMeta; source: string } {
  const r = parsePluginHeader(source, { builtin: true });
  if (!r.ok) throw new Error(`built-in plugin ${name}: ${r.error}`);
  return { meta: r.meta, source };
}

export const BUILTIN_PLUGINS: { meta: PluginMeta; source: string }[] = [
  builtin(listeningLog, "listening-log.plugin.js"),
  builtin(endsAt, "ends-at.plugin.js"),
  builtin(trackToast, "track-toast.plugin.js"),
];
