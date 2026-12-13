# Contributing

Bug reports, skins and pull requests are welcome.

## Setup

You need Windows 10 1809 or newer, Node 22+, pnpm, stable Rust with the MSVC build tools, and
WebView2 (part of Windows 11).

```sh
pnpm install
pnpm tauri dev
```

Nothing playing? Run `node scripts/serve-fixture.mjs` and open the address it prints in Edge or
Chrome. It plays generated tones with made-up titles and covers and reports them to Windows media
controls.

`pnpm dev` and `http://127.0.0.1:1420/preview.html` show every built-in skin in a browser, without
Tauri, for quick CSS work.

## Before a pull request

```sh
pnpm typecheck
pnpm lint
pnpm test
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

- Tests sit next to the code (`src/lib/x.ts` and `src/lib/x.test.ts`).
- Every string a person reads goes through `t("English text")`, with Turkish in `src/i18n/tr.ts`.
  A test fails when a Turkish string is missing.
- Comments explain why, not what.
- Commits: `type(scope): what changed`, lower case, imperative (`fix(widget): keep the cover square`).

## Skins

New built-in skins should follow [docs/skins.md](docs/skins.md), keep to the contract, handle the
preview cases in Settings (long title, no cover, paused, no timeline, right-to-left, nothing
playing) and pause their animations with `--ta-play-state`.
