import vm from "node:vm";
import { buildScript } from "./prelude";

type Listener = (e: unknown) => void;
type Msg = Record<string, unknown>;

export interface Sandbox {
  /** Messages the worker posted, as plain JSON copies. */
  posted: Msg[];
  /** The worker's global object. */
  self: Record<string, unknown>;
  /** The plugin threw during its first run. */
  error: unknown;
  send(msg: Msg): void;
  fire(type: string, event: Record<string, unknown>): void;
  of(t: string): Msg[];
  run(code: string): unknown;
}

/** Bound functions report "[native code]", like the real worker built-ins the prelude checks for. */
function native<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  return fn.bind(undefined);
}

/**
 * Runs PRELUDE + plugin + EPILOGUE in a node:vm context shaped like a dedicated worker.
 * Timers and Date come from the test realm so vitest fake timers drive them.
 */
export function runPlugin(source: string, opts: { before?: string } = {}): Sandbox {
  const posted: Msg[] = [];
  const listeners: Record<string, Listener[]> = {};

  const navProto = {
    get storage() {
      return { persist: () => true };
    },
    get locks() {
      return {};
    },
    userAgent: "test",
  };
  const self: Record<string, unknown> = {
    fetch: () => "network",
    XMLHttpRequest: () => undefined,
    Notification: () => undefined,
    navigator: Object.create(navProto),
    addEventListener: native((type: string, fn: Listener) => {
      const list = listeners[type] ?? [];
      list.push(fn);
      listeners[type] = list;
    }),
    setTimeout: native((fn: () => void, ms?: number) => setTimeout(fn, ms)),
    clearTimeout: native((h: ReturnType<typeof setTimeout>) => clearTimeout(h)),
    setInterval: native((fn: () => void, ms?: number) => setInterval(fn, ms)),
    clearInterval: native((h: ReturnType<typeof setInterval>) => clearInterval(h)),
    Date,
    __post: (m: unknown) => posted.push(JSON.parse(JSON.stringify(m))),
  };
  const ctx = vm.createContext(self);
  // Like WorkerGlobalScope.prototype: some APIs live on the global's prototype, not on the global.
  vm.runInContext(
    `(function (post) {
      var scope = Object.create(Object.getPrototypeOf(globalThis));
      scope.fetch = function () { return "network"; };
      scope.importScripts = function () {};
      scope.indexedDB = {};
      scope.caches = {};
      scope.WebSocket = function () {};
      scope.postMessage = (function (m) { post(m); }).bind(null);
      scope.OffscreenCanvas = function () {};
      scope.OffscreenCanvas.prototype.getContext = function (kind) { return { kind: kind }; };
      Object.setPrototypeOf(globalThis, scope);
      globalThis.self = globalThis;
      delete globalThis.__post;
    })(__post);`,
    ctx,
  );

  const fire = (type: string, event: Record<string, unknown>) => {
    for (const fn of listeners[type] ?? []) fn(event);
  };

  if (opts.before) vm.runInContext(opts.before, ctx);

  let error: unknown;
  try {
    vm.runInContext(buildScript(source), ctx);
  } catch (e) {
    error = e;
    fire("error", { message: String(e), error: e, preventDefault() {} });
  }

  return {
    posted,
    self,
    error,
    send: (msg) => fire("message", { data: JSON.parse(JSON.stringify(msg)) }),
    fire,
    of: (t) => posted.filter((m) => m.t === t),
    run: (code) => vm.runInContext(code, ctx),
  };
}
