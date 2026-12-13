# Writing Tonearm skins

A skin is a CSS file. Tonearm renders the same small set of elements for every skin, and your CSS
decides where they go and what they look like. If you can style a web page, you can make a skin.

The five built-in skins in [`src/skins`](../src/skins) are complete examples. Copy one and change it.

## Try it in two minutes

1. In Settings, open **Skins**, select a built-in skin and press **Export current skin**. Or start
   from an empty file `my-skin.css` in `%APPDATA%\Tonearm\skins` (press **Open skins folder**).
2. Press **Reload skins** and pick your skin in the gallery.
3. Turn on **Skin dev mode**. Tonearm re-applies the file a second after you save it in your editor.
4. Use **Preview with** to check the awkward cases: a very long title, no cover, paused, no timeline,
   right-to-left text, nothing playing.

## Header

Start the file with a comment. Every line is optional.

```css
/*
 * @name Night Bus
 * @author Your name
 * @description Sodium lights · rain
 * @version 1.0.0
 * @size 420x160
 * @contract 1
 */
```

- `@size` is the widget window in CSS pixels at 100 % size, from 48 to 900 on each side. Default
  `380x140`. The window is exactly this big, so keep shadows and glows inside it; leave a few
  pixels of margin (the built-ins use `inset: 8px` on `.ta-widget`).
- `@description` shows under the name in the gallery. The built-ins use "texture · accent".
- `@contract` is the version of the element and variable list below. Tonearm only ever adds to
  contract 1, it never renames or removes. A skin that asks for a newer contract still loads and
  shows a note in the gallery.

## The elements

```text
.ta-widget
  .ta-backdrop               a layer under everything else, empty
  .ta-deco.ta-deco-1/2/3     three empty elements for your own shapes
  .ta-art
    img.ta-art-img-prev      the previous cover, during a track change
    img.ta-art-img           the cover
    .ta-art-empty            a note icon, shown when there is no cover
  .ta-meta
    .ta-title > .ta-marquee > .ta-text + .ta-text
    .ta-artist > .ta-marquee > .ta-text + .ta-text
    .ta-album
    .ta-source               "Spotify", "Edge" ...
    .ta-empty-text           "Play something", shown when nothing plays
  .ta-progress
    .ta-time-now
    .ta-bar > .ta-fill
    .ta-time-total
  .ta-controls
    button.ta-prev  button.ta-play  button.ta-next   (inline SVG icons, fill: currentColor)
  .ta-slot                   one line of text from a plugin
```

Everything lives in its own shadow root, so your CSS cannot affect Settings and nothing outside
can affect your skin. Rules apply in this order: Tonearm's base layer, your skin, then the user's
custom CSS from Settings.

The base layer already handles: hiding the album when there is none, the empty state, play/pause
icon swapping, scrolling titles that do not fit, disabled buttons, and the reduced-motion setting.
Override any of it.

## State attributes on `.ta-widget`

| Attribute | Values |
| --- | --- |
| `data-state` | `playing`, `paused`, `stopped`, `none` |
| `data-changing` | present for about half a second around a track change |
| `data-has-art`, `data-has-album`, `data-has-artist`, `data-has-timeline` | present when there is one |
| `data-can-play`, `data-can-next`, `data-can-prev`, `data-can-seek` | present when the player allows it |
| `data-source` | `spotify`, `edge`, `chrome`, `firefox`, `apple-music` ... |
| `data-art-aspect` | `square` or `wide` (video thumbnails) |
| `data-size` | `s`, `m` or `l`, from the size slider |
| `data-motion` | `full` or `reduce` |
| `data-locked`, `data-hidden` | present when locked or faded out |

`.ta-title` and `.ta-artist` get `data-overflow` when their text does not fit, plus
`--ta-overflow-px` with the text width. The base layer scrolls them; to cut them with an ellipsis
instead:

```css
.ta-title[data-overflow] .ta-marquee { animation: none; }
.ta-title { text-overflow: ellipsis; }
```

## Variables

| Variable | What it is |
| --- | --- |
| `--ta-art` | `url(...)` of the cover, unset without one. Use it as a background. |
| `--ta-cover-accent`, `--ta-cover-ink` | the most vivid colour of the cover and a readable text colour on it |
| `--ta-cover-c1`, `--ta-cover-c2`, `--ta-cover-c3` | the three main colours of the cover |
| `--ta-cover-ink1` ... `--ta-cover-ink3` | readable text on each of them |
| `--ta-progress` | 0 to 1, updated four times a second |
| `--ta-duration-s`, `--ta-remaining-s` | the track length and time left, as `214.0s` |
| `--ta-play-state` | `running` or `paused`; use it as `animation-play-state` |
| `--ta-ease`, `--ta-spring` | Tonearm's two easing curves |
| `--ta-font-sans`, `--ta-font-mono`, `--ta-font-display`, `--ta-font-wide` | bundled fonts: Geist, Geist Mono, Instrument Serif, Martian Mono |

Cover variables are unset when there is no cover or the user turned "Colours from the cover" off,
so always give a fallback:

```css
.ta-widget { --ta-accent: var(--ta-cover-accent, #e9c08f); }
```

`--ta-accent` is what the base layer uses for the progress fill and focus rings.

Animations should pause when the music does, when the widget is hidden and under reduced motion.
`--ta-play-state` covers all three:

```css
.ta-art { animation: spin 1.8s linear infinite; animation-play-state: var(--ta-play-state); }
```

## Packs: skins with images and fonts

A `.tonearm-skin.json` file carries the CSS together with images and fonts:

```json
{
  "format": "tonearm-skin",
  "version": 1,
  "name": "Grain",
  "author": "Your name",
  "description": "Film grain · amber",
  "size": "380x140",
  "css": ".ta-widget { background: url(asset:grain.png); }",
  "assets": { "grain.png": "data:image/png;base64,..." }
}
```

- Refer to an asset with `url(asset:name)`.
- Allowed: PNG, JPEG, WebP, GIF, SVG and WOFF2, up to 24 assets, about 2 MB each, 8 MB per file.
- Fonts work as usual: `@font-face { font-family: "Pixel"; src: url(asset:pixel.woff2); }` and
  then `font-family: "Pixel"`. Tonearm renames the family behind the scenes so two skins never clash.
- **Export current skin** in Settings writes a pack for you.

## What gets removed

Skins cannot load anything from outside: `@import`, `url()` to web addresses and `image-set()` with
remote images are removed before the CSS is applied, and the app's content security policy blocks
them anyway. Settings lists every removed rule while dev mode is on.

## Sharing

Send the `.css` or `.tonearm-skin.json` file. Others press **Import skin** in Settings. Importing
never overwrites a file without asking; replaced files go to the Recycle Bin.
