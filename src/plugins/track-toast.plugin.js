// @id track-toast
// @name Track toast
// @description Shows a notification when a new track has been playing for a few seconds.
// @author Tonearm
// @version 1.0.0
// @permissions track, notify

(() => {
  const AFTER_MS = 3000;

  tonearm.settings({
    album: {
      type: "boolean",
      label: { en: "Include the album", tr: "Albümü de göster" },
      default: false,
    },
  });

  let track = null;
  let trackKey = "";
  let shown = true;
  let playing = false;
  let timer = null;

  function fire() {
    timer = null;
    if (!track || shown) return;
    shown = true;
    let body = track.artist || "";
    if (tonearm.setting("album") && track.album) body = body ? `${body} · ${track.album}` : track.album;
    tonearm.notify({ title: track.title, body });
  }

  function sync() {
    const want = playing && track !== null && !shown;
    if (want && timer === null) timer = setTimeout(fire, AFTER_MS);
    if (!want && timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  tonearm.on("track", (t) => {
    const key = t ? [t.source, t.artist, t.title].join("\n") : "";
    track = t;
    if (key === trackKey) return;
    trackKey = key;
    shown = !t?.title;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    sync();
  });

  tonearm.on("playback", (p) => {
    playing = p.state === "playing";
    sync();
  });
})();
