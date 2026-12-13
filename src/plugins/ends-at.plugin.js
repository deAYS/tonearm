// @id ends-at
// @name Ends at
// @description Shows the time the current track ends, or the time left.
// @author Tonearm
// @version 1.0.0
// @permissions slot

(() => {
  tonearm.settings({
    seconds: {
      type: "boolean",
      label: { en: "Show the time left instead", tr: "Bunun yerine kalan süreyi göster" },
      default: false,
    },
  });

  // Turkish locative suffix after a number, decided by how the number is read aloud.
  const ONES = ["da", "de", "de", "te", "te", "te", "da", "de", "de", "da"];
  const TENS = ["da", "da", "de", "da", "ta", "de"];

  let playback = null;
  let ticker = null;
  let shown = null;

  function show(text) {
    if (text !== shown) tonearm.slot(text);
    shown = text;
  }

  function suffixTr(clock) {
    const parts = clock.match(/\d+/g);
    if (!parts || parts.length < 2) return "de";
    const minute = Number(parts[1]);
    const n = minute === 0 ? Number(parts[0]) : minute;
    if (n % 10 !== 0) return ONES[n % 10];
    return TENS[(n % 100) / 10] || "da";
  }

  function remainingText(ms) {
    const total = Math.ceil(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
  }

  function render() {
    const p = playback;
    if (p?.state !== "playing" || !(p.durationMs > 0)) return show("");
    const now = Date.now();
    const left = Math.max(0, p.durationMs - p.positionMs - Math.max(0, now - p.at));
    const tr = tonearm.locale === "tr";
    if (tonearm.setting("seconds")) {
      const t = remainingText(left);
      return show(tr ? `${t} kaldı` : `${t} left`);
    }
    const clock = new Intl.DateTimeFormat(tonearm.locale, { hour: "2-digit", minute: "2-digit" }).format(
      new Date(now + left),
    );
    show(tr ? `${clock}'${suffixTr(clock)} biter` : `ends ${clock}`);
  }

  function update() {
    const playing = playback && playback.state === "playing" && playback.durationMs > 0;
    if (playing && ticker === null) ticker = setInterval(render, 1000);
    if (!playing && ticker !== null) {
      clearInterval(ticker);
      ticker = null;
    }
    render();
  }

  tonearm.on("playback", (p) => {
    playback = p;
    update();
  });
  tonearm.on("settings", update);
})();
