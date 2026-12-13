<p align="center"><img src="docs/images/hero.png" alt="Tonearm's Vinyl skin on a desktop, showing a track from Edge" width="860"></p>

<h1 align="center">Tonearm</h1>
<p align="center">What's playing, on your desktop, in a skin you pick or write.</p>
<p align="center"><a href="https://github.com/deAYS/tonearm/releases">Download</a> · <a href="docs/skins.md">Write a skin</a> · <a href="docs/plugins.md">Write a plugin</a> · <a href="CONTRIBUTING.md">Contributing</a></p>

Tonearm is a small widget for Windows that shows the song playing in any app that reports to
Windows media controls: Spotify, Apple Music, TIDAL, Media Player, and music or video in Edge,
Chrome or Firefox. Cover, title, artist, progress and controls, in one of five built-in skins or
your own CSS. The colours follow the album art.

<p align="center"><img src="docs/images/demo.gif" alt="Switching between Tonearm skins while a song plays" width="720"></p>

**Early release:** the installer is not code-signed yet, so Windows SmartScreen warns when you run
it. Click **More info**, then **Run anyway**. Check the file against `SHA256SUMS.txt` on the release
page if you want to be sure it is the one built here.

## Get started

1. Download `Tonearm_0.1.0_x64-setup.exe` from [Releases](https://github.com/deAYS/tonearm/releases)
   and run it.
2. Tonearm opens Settings with a short welcome, and the widget appears in the bottom-right corner
   of your screen. Play something.
3. Drag the widget where you want it. Right-click it for skins, Settings, lock and quit.

There is also a zip with just `tonearm.exe` and no installer. Settings still go to
`%APPDATA%\Tonearm`, it needs WebView2 (part of Windows 11), and Windows notifications from
plugins only work with the installer.

Tonearm also lives in the tray. Windows 11 hides new tray icons under the **^** arrow; turn
Tonearm on in **Settings → Personalization → Taskbar → Other system tray icons** to keep it in reach,
or open it from the Start menu.

Needs Windows 10 version 1809 or newer.

## What it does

- **Follows the right player.** It shows the player that is playing and stays with it; a muted
  preview video in another tab does not steal the widget. Pin one player, or hide players you never
  want to see (a browser covers all of its tabs).
- **Five skins, or yours.** Glass, Vinyl, Pill, Paper and Terminal, each with its own size. Import a
  `.css` file or a `.tonearm-skin.json` pack with images and fonts, export any skin as a pack, or
  type custom CSS on top of any skin. Skin dev mode re-applies your file every time you save it.
- **Colours from the cover.** Skins can take their accent and background from the album art.
- **Stays out of the way.** No taskbar button, no Alt+Tab entry, and clicking its buttons hands
  focus straight back to the app you were in. It fades out over fullscreen games and videos, and
  after a few quiet minutes with nothing playing, then comes back with the music. Keep it on top
  or behind your windows.
- **Plugins.** Small JavaScript add-ons that react to what you play, in a sandbox with no internet,
  no files and no access to Tonearm itself. Three come with it: Listening log, Ends at and Track
  toast.
- **English and Turkish**, an animations setting (like Windows, fewer, all), Start with Windows,
  and a Settings window you can drive from the keyboard.

<p align="center"><img src="docs/images/settings.png" alt="The Skins page in Tonearm's Settings" width="760"></p>

## Skins

<p align="center"><img src="docs/images/skins.png" alt="The five built-in skins: Glass, Vinyl, Pill, Paper and Terminal" width="860"></p>

| Skin | Look |
| --- | --- |
| Glass | Frosted cover · soft light |
| Vinyl | Black wax · warm gold. The record spins and the arm follows the song. |
| Pill | Ink capsule · cover accent. Progress is a ring around the cover. |
| Paper | Warm paper · ink. A taped photo print. |
| Terminal | Phosphor · green |

A skin is plain CSS against a small, fixed set of elements:

```css
/*
 * @name Night Bus
 * @description Sodium lights · rain
 * @size 400x140
 */
.ta-widget {
  --ta-accent: var(--ta-cover-accent, #f2a33a);
  position: absolute;
  inset: 8px;
  display: grid;
  grid-template-columns: 100px 1fr;
  gap: 14px;
  padding: 12px;
  border-radius: 16px;
  background: #101318;
}
.ta-title { font: 600 16px var(--ta-font-sans); }
.ta-art { border-radius: 10px; }
```

The full list of elements, state attributes and variables is in [docs/skins.md](docs/skins.md).

## Writing a plugin

```js
// @id play-count
// @name Play count
// @description Shows how many songs you heard since Tonearm started.
// @author Your name
// @version 1.0.0
// @permissions track, slot

let count = 0;
tonearm.on("track", (track) => {
  if (!track) return;
  count += 1;
  tonearm.slot(tonearm.locale === "tr" ? `${count}. parça` : `song ${count}`);
});
```

Save it as `play-count.plugin.js` in `%APPDATA%\Tonearm\plugins`, press **Reload plugins** in
Settings and turn it on. Tonearm asks you to confirm what it may do first. The API, events,
settings and limits are in [docs/plugins.md](docs/plugins.md), with TypeScript definitions in
[docs/tonearm-plugin.d.ts](docs/tonearm-plugin.d.ts).

## Why not ...

- **Windows' own media flyout:** it appears only when you press a media key, then disappears.
- **FluentFlyout:** a better media flyout, but still a flyout you summon rather than something that
  stays on the desktop.
- **Rainmeter with WebNowPlaying:** endlessly flexible, but it needs Rainmeter, a skin, a plugin and
  a browser extension, and skins are written in Rainmeter's own format.
- **Spicetify:** themes the Spotify app itself, so it only helps while Spotify is open and in front.
- **Sleeve:** the closest idea, but it is a paid macOS app.

## Privacy

Tonearm has no telemetry, no account and no update check. It reads what Windows media controls
report and keeps everything in `%APPDATA%\Tonearm`. Uninstalling keeps that folder unless you tick
**Delete the application data**. The installer downloads Microsoft's WebView2 runtime only if it
is missing.

## Roadmap

Planned, roughly in this order:

- A mode that sits on the desktop itself and survives Win+D.
- A global shortcut you choose (none is set by default, because Ctrl+Alt combinations type
  characters on many keyboard layouts).
- A skin gallery in this repository, open to pull requests.
- Backdrop plugins that draw behind the widget, and a visualiser using audio loopback.
- Lyrics and scrobbling plugins, behind a separate, opt-in network permission limited to named sites.
- Signed installers, automatic updates and a winget package.
- More than one widget, for example one per screen.

## Build from source

You need Windows 10 1809 or newer, Node 22+, pnpm, stable Rust with the MSVC build tools, and
WebView2 (part of Windows 11).

```sh
pnpm install
pnpm tauri dev      # run with hot reload
pnpm tauri build    # NSIS installer in src-tauri/target/release/bundle/nsis
```

Tests and checks are listed in [CONTRIBUTING.md](CONTRIBUTING.md).

| Path | What |
| --- | --- |
| `src/widget` | The widget window: the element contract, skin stage, placement, plugin host wiring |
| `src/settings` | The Settings window |
| `src/lib` | Logic with tests: media timing, cover palette, skins, plugin sandbox, state, i18n |
| `src/skins` | The built-in skins |
| `src/plugins` | The built-in plugins |
| `src-tauri` | Windows media controls, tray, windows, the state file and the skins and plugins folders |
| `test-fixtures/now-playing` | A local test player with made-up songs |

## License

MIT. The bundled fonts (Geist, Geist Mono, Martian Mono, Instrument Serif) are under the SIL Open
Font License 1.1; their license texts are in `src/assets/fonts`.

Tonearm is an independent project and is not affiliated with Microsoft, Spotify or any player it
works with.
