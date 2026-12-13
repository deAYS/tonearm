# Writing Tonearm plugins

A plugin is one JavaScript file named `something.plugin.js`. It can read what is playing, put a
short line of text in the widget (the "slot"), show a notification, and keep a little data.

## What a plugin can and cannot do

Each plugin runs in its own background worker, away from the widget and from Settings.

It can:

- receive track and playback events,
- set one line of plain text in the widget slot,
- show a notification that Tonearm labels with the plugin's name,
- store up to 64 KB of JSON,
- declare settings that Tonearm shows in Settings,
- use timers, `Date`, `Intl`, `Math`, `JSON` and `OffscreenCanvas` with a `2d` context.

It cannot:

- use the network: `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `WebTransport` and
  `RTCPeerConnection` are removed, and the content security policy blocks any other request,
- load other code: `importScripts` and `Worker` are removed, and `import()` can only load
  Tonearm's own files, which give a plugin nothing extra,
- reach your files, Tauri or other plugins,
- use browser storage (`indexedDB`, `caches`, `navigator.storage`) or talk to other pages
  (`BroadcastChannel`, `SharedWorker`),
- touch the widget's page, its styles or Tonearm itself,
- show HTML: slot and notification text is shown as plain text.

## Install

1. Put `name.plugin.js` into `%APPDATA%\Tonearm\plugins`.
2. In Settings, open Plugins and press **Reload plugins**.
3. Turn the plugin on. Tonearm asks you to confirm the permissions it wants.

Plugins you add start turned off. Tonearm remembers the file's contents when you turn a plugin
on; if the file changes later, Tonearm turns the plugin off until you confirm it again.

## Header

The file starts with `//` comment lines, one `@key value` per line:

```js
// @id play-streak
// @name Play streak
// @description Shows how many tracks you played without pausing.
// @author Your name
// @version 1.0.0
// @permissions track, slot
```

- `@id` (required): 2 to 40 characters, lowercase letters, digits and `-`, starting with a
  letter or digit. It must be unique; Tonearm keeps settings and storage under it.
- `@name` (required): up to 40 characters. Names containing "Tonearm", "Windows" or
  "Microsoft" are refused.
- `@version` (required), `@description` and `@author` (optional).
- `@permissions`: a list separated by spaces or commas. Leave it out or empty if you need none.

## Permissions

| Permission | Allows | The consent dialog says |
| --- | --- | --- |
| `track` | `track` events: title, artist, album and player | The plugin can see what you play, in every app, browser tabs included. |
| `slot` | `tonearm.slot()` | The plugin can show text in the widget. |
| `notify` | `tonearm.notify()` | The plugin can show notifications. |

Playback events, storage, settings and logging need no permission. A call that needs a
permission you did not ask for is ignored and noted in the plugin log.

## How a plugin runs

1. Your file runs once from top to bottom. Register handlers and call `tonearm.settings()` here.
2. Tonearm then sends the plugin its id, language, stored data and settings, and the `settings`
   event fires with the current values. After that come `track` and `playback` events.

So `tonearm.id`, `tonearm.locale`, `tonearm.storage` and `tonearm.setting()` are ready inside
event handlers, not at the top of the file. Start your work in a `settings` handler.

Tonearm checks every 2 seconds that the plugin still responds. A plugin that stays busy for
6 seconds (an endless loop, for example) is stopped and turned off. An error in the first run
stops the plugin too. Errors after that go to the plugin log.

## API

All of it lives on the global `tonearm` object, which cannot be changed.

| Call | What it does |
| --- | --- |
| `tonearm.on(event, fn)` | Calls `fn` for `"track"`, `"playback"` or `"settings"`. Returns a function that removes the handler. |
| `tonearm.slot(text)` | Shows `text` in the slot. `""` clears it. Needs `slot`. |
| `tonearm.notify({ title, body })` | Shows a notification. Needs `notify`. |
| `tonearm.storage.get(key)` | Returns a copy of a stored value, or `undefined`. |
| `tonearm.storage.set(key, value)` | Stores a JSON value. `undefined` removes the key. |
| `tonearm.settings(schema)` | Declares your settings. |
| `tonearm.setting(key)` | The current value of a setting, or its default. |
| `tonearm.log(...args)` | Writes a line to the plugin log in Settings. |
| `tonearm.id` | Your `@id`. |
| `tonearm.locale` | `"en"` or `"tr"`, the language Tonearm is shown in. |

## Events

`track` (needs `track`): the current track, or `null` when nothing is playing.

| Field | Meaning |
| --- | --- |
| `title`, `artist`, `album` | Text from the player; any of them can be `""`. |
| `source` | The player, for example `"Spotify"`. |
| `durationMs` | Length in milliseconds, `0` when unknown. |

`playback`: sent when the state, position or length changes.

| Field | Meaning |
| --- | --- |
| `state` | `"playing"`, `"paused"`, `"stopped"` or `"none"`. |
| `positionMs` | Position at the time `at`. |
| `durationMs` | Length in milliseconds, `0` when unknown. |
| `at` | `Date.now()` when Tonearm sent the event. While playing, the position now is `positionMs + (Date.now() - at)`. |

`settings`: an object with the current value of every setting, defaults included. Fires once at
start, after each change, and when the user switches language, so redraw your text in it.

When a plugin is turned on, it gets the current track and playback right away.

## Settings

`tonearm.settings(schema)` takes an object of up to 12 settings. Keys are 1 to 40 letters,
digits, `_` or `-`. A label is either a string or `{ en: "...", tr: "..." }`.

```js
tonearm.settings({
  album: { type: "boolean", label: { en: "Include the album", tr: "Albümü de göster" }, default: false },
  show: {
    type: "select",
    label: "Show",
    options: [{ value: "today", label: "Today" }, { value: "week", label: "This week" }],
    default: "today",
  },
  size: { type: "number", label: "Size", min: 1, max: 10, step: 1, default: 5 },
});
```

A select's `default` must be one of its options, and a number's `default` must be between
`min` and `max`. Tonearm ignores a schema with mistakes and notes it in the plugin log.

## Limits

- Slot: plain text, one line, 80 characters, at most 2 updates per second. Faster updates are
  merged and only the latest is shown.
- Notifications: title 80 and body 200 characters, at most one per 30 seconds. Extra ones are
  dropped. Tonearm always titles them "<plugin name> · Tonearm plugin" and shows your title
  and body below.
- Storage: 64 KB of JSON in total. Larger data is not saved and an error goes to the log.
  Writes are saved 300 ms after the last `set`.
- Messages: 64 KB each. More than 50 messages or 256 KB in one second stops the plugin. Log lines beyond 10 per second are dropped.
- Control characters, invisible characters and right-to-left overrides are removed from all text.

## Example

```js
// @id play-streak
// @name Play streak
// @description Counts tracks played in a row without pausing.
// @author Your name
// @version 1.0.0
// @permissions track, slot

let streak = 0;
let last = "";
const show = () => {
  const best = tonearm.storage.get("best") || 0;
  tonearm.slot(tonearm.locale === "tr" ? `üst üste ${streak} (en iyi ${best})` : `${streak} in a row (best ${best})`);
};
tonearm.on("track", (t) => {
  if (!t || t.title === last) return;
  last = t.title;
  streak += 1;
  if (streak > (tonearm.storage.get("best") || 0)) tonearm.storage.set("best", streak);
  show();
});
tonearm.on("playback", (p) => {
  if (p.state !== "playing" && streak > 0) {
    streak = 0;
    show();
  }
});
tonearm.on("settings", show);
```

## Editor hints

Copy [`tonearm-plugin.d.ts`](tonearm-plugin.d.ts) next to your plugin and add this first line to
get completion in VS Code:

```js
/// <reference path="tonearm-plugin.d.ts" />
```

This line can sit above the header: Tonearm reads the header from all `//` lines at the top of
the file and stops at the first line that is not a comment.
