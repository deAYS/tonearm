/**
 * Worker-side runtime. The worker file is PRELUDE + plugin source + EPILOGUE, so this runs
 * first: it removes network, storage and cross-context APIs, then installs `tonearm`.
 */
export const PRELUDE = `(function () {
  "use strict";
  var g = self;
  var apply = Reflect.apply;
  var fnToString = Function.prototype.toString;
  var keysOf = Object.keys;
  var defineProp = Object.defineProperty;
  var protoOf = Object.getPrototypeOf;
  var hasOwn = Object.prototype.hasOwnProperty;
  var freeze = Object.freeze;
  var stringify = JSON.stringify;
  var parse = JSON.parse;

  function isNative(fn) {
    try {
      return typeof fn === "function" && apply(fnToString, fn, []).indexOf("[native code]") >= 0;
    } catch (e) {
      return false;
    }
  }
  if (![fnToString, g.postMessage, g.addEventListener, g.setTimeout, g.clearTimeout, stringify, parse, freeze,
        defineProp, keysOf, protoOf].every(isNative)) {
    throw new Error("tonearm: the worker runtime was modified before the prelude ran");
  }

  var post = g.postMessage.bind(g);
  var listen = g.addEventListener.bind(g);
  var later = g.setTimeout.bind(g);
  var cancel = g.clearTimeout.bind(g);
  var STORAGE_MAX = 65536;
  var SETTINGS_MAX = 65536;

  function cut(v, max) {
    return String(v).slice(0, max);
  }

  function scrub(target, name) {
    var o = target;
    while (o) {
      try { delete o[name]; } catch (e) {}
      o = protoOf(o);
    }
    try {
      if (target[name] !== undefined) {
        defineProp(target, name, { value: undefined, writable: false, configurable: false });
      }
    } catch (e) {
      try { target[name] = undefined; } catch (e2) {}
    }
  }

  ["fetch", "XMLHttpRequest", "WebSocket", "WebSocketStream", "WebTransport", "EventSource",
   "importScripts", "Worker", "SharedWorker", "indexedDB", "caches", "BroadcastChannel",
   "FontFace", "fonts", "Notification", "RTCPeerConnection", "postMessage",
   "webkitRequestFileSystem", "webkitRequestFileSystemSync", "webkitResolveLocalFileSystemURL"].forEach(function (n) { scrub(g, n); });
  if (g.navigator) {
    ["storage", "locks", "gpu", "serviceWorker", "usb", "hid", "serial", "bluetooth"].forEach(function (n) { scrub(g.navigator, n); });
  }
  try {
    var canvas = g.OffscreenCanvas && g.OffscreenCanvas.prototype;
    var getContext = canvas && canvas.getContext;
    if (getContext) {
      defineProp(canvas, "getContext", {
        value: function (kind, opts) { return kind === "2d" ? apply(getContext, this, [kind, opts]) : null; },
        writable: false, configurable: false
      });
    }
  } catch (e) {}

  var EVENTS = ["track", "playback", "settings"];
  var handlers = { track: [], playback: [], settings: [] };
  var id = "";
  var locale = "en";
  var store = {};
  var values = {};
  var defaults = {};
  var saveTimer = null;

  function text(v) {
    if (typeof v === "string") return v;
    if (v instanceof Error) return v.stack || String(v);
    try {
      var s = stringify(v);
      return s === undefined ? String(v) : s;
    } catch (e) {
      return String(v);
    }
  }

  function log(level, args) {
    var parts = [];
    for (var i = 0; i < args.length; i++) parts.push(text(args[i]));
    post({ t: "log", level: level, message: cut(parts.join(" "), 2000) });
  }

  function emit(event, payload) {
    var list = handlers[event].slice();
    for (var i = 0; i < list.length; i++) {
      try { list[i](payload); } catch (e) { log("error", [e]); }
    }
  }

  function copy(v) {
    var s = stringify(v);
    return s === undefined ? undefined : parse(s);
  }

  function current() {
    var out = copy(defaults) || {};
    var keys = keysOf(values);
    for (var i = 0; i < keys.length; i++) out[keys[i]] = copy(values[keys[i]]);
    return out;
  }

  var readyHook = function () {
    readyHook = null;
    try { delete g.__tonearmReady; } catch (e) {}
    post({ t: "ready" });
  };
  defineProp(g, "__tonearmReady", {
    value: function () { if (readyHook) readyHook(); },
    writable: false, configurable: true
  });

  listen("message", function (e) {
    var m = e && e.data;
    if (!m || typeof m !== "object") return;
    switch (m.t) {
      case "ping":
        post({ t: "pong", n: m.n });
        break;
      case "init":
        id = String(m.id);
        locale = m.locale === "tr" ? "tr" : "en";
        store = m.storage && typeof m.storage === "object" ? m.storage : {};
        values = m.settings && typeof m.settings === "object" ? m.settings : {};
        emit("settings", current());
        break;
      case "locale":
        locale = m.locale === "tr" ? "tr" : "en";
        emit("settings", current());
        break;
      case "track":
        emit("track", m.track);
        break;
      case "playback":
        emit("playback", m.playback);
        break;
      case "settings":
        values = m.values && typeof m.values === "object" ? m.values : {};
        emit("settings", current());
        break;
    }
  });

  listen("error", function (e) {
    log("error", [e && e.error ? e.error : e && e.message]);
    if (!readyHook && e && e.preventDefault) e.preventDefault();
  });
  listen("unhandledrejection", function (e) {
    log("error", ["Unhandled rejection:", e && e.reason]);
    if (e && e.preventDefault) e.preventDefault();
  });

  var storage = freeze({
    get: function (key) { return copy(store[String(key)]); },
    set: function (key, value) {
      var k = String(key);
      var v = copy(value);
      if (v === undefined) delete store[k];
      else store[k] = v;
      if (saveTimer !== null) cancel(saveTimer);
      saveTimer = later(function () {
        saveTimer = null;
        var json = stringify(store);
        if (json.length > STORAGE_MAX) {
          log("error", ["storage is over 64 KB and was not saved"]);
          return;
        }
        post({ t: "storage", data: store });
      }, 300);
    }
  });

  var api = {
    on: function (event, fn) {
      if (EVENTS.indexOf(event) < 0) throw new TypeError("tonearm.on: unknown event " + String(event));
      if (typeof fn !== "function") throw new TypeError("tonearm.on: handler must be a function");
      var list = handlers[event];
      list.push(fn);
      return function () {
        var i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
      };
    },
    slot: function (value) {
      post({ t: "slot", text: value == null ? "" : cut(value, 200) });
    },
    notify: function (n) {
      var title = n && n.title != null ? cut(n.title, 400) : "";
      var body = n && n.body != null ? cut(n.body, 400) : "";
      post({ t: "notify", title: title, body: body });
    },
    storage: storage,
    settings: function (schema) {
      defaults = {};
      var keys = schema && typeof schema === "object" ? keysOf(schema) : [];
      for (var i = 0; i < keys.length; i++) {
        var item = schema[keys[i]];
        if (item && typeof item === "object") defaults[keys[i]] = item.default;
      }
      var json = stringify(schema);
      if (json === undefined || json.length > SETTINGS_MAX) {
        log("error", ["settings schema is too large and was ignored"]);
        return;
      }
      post({ t: "settings", schema: parse(json) });
    },
    setting: function (key) {
      var k = String(key);
      return apply(hasOwn, values, [k]) ? copy(values[k]) : copy(defaults[k]);
    },
    log: function () { log("info", arguments); }
  };
  defineProp(api, "id", { get: function () { return id; }, enumerable: true });
  defineProp(api, "locale", { get: function () { return locale; }, enumerable: true });
  defineProp(g, "tonearm", { value: freeze(api), writable: false, configurable: false, enumerable: true });
})();
`;

export const EPILOGUE = "\n;self.__tonearmReady();\n";

export function buildScript(source: string): string {
  return `${PRELUDE}\n${source}${EPILOGUE}`;
}
