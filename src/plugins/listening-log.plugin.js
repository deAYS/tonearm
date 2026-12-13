// @id listening-log
// @name Listening log
// @description Counts what you play each day and shows it on the widget.
// @author Tonearm
// @version 1.0.0
// @permissions track, slot

(() => {
  const KEEP_DAYS = 30;
  const MAX_TRACKS = 200;
  const MAX_ARTISTS = 100;
  const COUNT_AFTER_MS = 30_000;

  const TEXT = {
    en: {
      today: (n) => (n === 1 ? "1 track today" : `${n} tracks today`),
      this: (n) => `${ordinal(n)} play today`,
      artist: (name) => `Most played today: ${name}`,
    },
    tr: {
      today: (n) => `bugün ${n} parça`,
      this: (n) => `bugün ${n}. kez`,
      artist: (name) => `bugün en çok: ${name}`,
    },
  };

  tonearm.settings({
    show: {
      type: "select",
      label: { en: "Show", tr: "Göster" },
      options: [
        { value: "today", label: { en: "Tracks played today", tr: "Bugün çalınan parça sayısı" } },
        { value: "this", label: { en: "Plays of this track today", tr: "Bu parçanın bugün kaçıncı kez çaldığı" } },
        { value: "artist", label: { en: "Most played artist today", tr: "Bugün en çok çalınan sanatçı" } },
      ],
      default: "today",
    },
  });

  let track = null;
  let trackKey = "";
  let counted = false;
  let playing = false;
  let playedMs = 0;
  let playingSince = 0;
  let timer = null;
  let days = null;

  function ordinal(n) {
    const tens = n % 100;
    if (tens >= 11 && tens <= 13) return `${n}th`;
    return n + (["th", "st", "nd", "rd"][n % 10] || "th");
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function dayKey(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function loadDays() {
    if (!days) {
      const stored = tonearm.storage.get("days");
      days = stored && typeof stored === "object" ? stored : {};
    }
    return days;
  }

  function trackName(t) {
    return t.artist ? `${t.artist} — ${t.title}` : t.title;
  }

  function countOf(counts, name) {
    return Object.hasOwn(counts, name) ? counts[name] : 0;
  }

  function bump(counts, name) {
    Object.defineProperty(counts, name, {
      value: countOf(counts, name) + 1,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  function trim(counts, max, keep) {
    const names = Object.keys(counts);
    if (names.length <= max) return;
    names.sort((a, b) => counts[a] - counts[b]);
    for (const name of names) {
      if (Object.keys(counts).length <= max) break;
      if (name !== keep) delete counts[name];
    }
  }

  function topOf(counts) {
    let best = "";
    let bestCount = 0;
    for (const name of Object.keys(counts)) {
      if (counts[name] > bestCount) {
        best = name;
        bestCount = counts[name];
      }
    }
    return best;
  }

  function count() {
    if (!track || counted) return;
    counted = true;
    const now = new Date();
    const key = dayKey(now);
    const all = loadDays();
    const day = all[key] || { plays: 0, tracks: {}, artists: {} };
    all[key] = day;
    day.plays += 1;
    const name = trackName(track);
    bump(day.tracks, name);
    trim(day.tracks, MAX_TRACKS, name);
    if (track.artist) {
      bump(day.artists, track.artist);
      trim(day.artists, MAX_ARTISTS, track.artist);
    }
    const oldest = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (KEEP_DAYS - 1)));
    for (const k of Object.keys(all)) if (k < oldest) delete all[k];
    tonearm.storage.set("days", all);
    render();
  }

  function render() {
    const text = TEXT[tonearm.locale] || TEXT.en;
    const day = loadDays()[dayKey(new Date())];
    const show = tonearm.setting("show");
    if (!day) return tonearm.slot("");
    if (show === "this") {
      const n = track && counted ? countOf(day.tracks, trackName(track)) : 0;
      return tonearm.slot(n ? text.this(n) : "");
    }
    if (show === "artist") {
      const top = topOf(day.artists);
      return tonearm.slot(top ? text.artist(top) : "");
    }
    tonearm.slot(text.today(day.plays));
  }

  function threshold() {
    const half = track && track.durationMs > 0 ? track.durationMs / 2 : COUNT_AFTER_MS;
    return Math.min(COUNT_AFTER_MS, half);
  }

  function stopClock() {
    if (timer !== null) {
      clearTimeout(timer);
      playedMs += Date.now() - playingSince;
    }
    timer = null;
  }

  function sync() {
    const want = playing && track !== null && !counted;
    if (want && timer === null) {
      playingSince = Date.now();
      timer = setTimeout(() => {
        timer = null;
        count();
      }, Math.max(0, threshold() - playedMs));
    } else if (!want) {
      stopClock();
    }
  }

  tonearm.on("track", (t) => {
    const key = t ? [t.source, t.artist, t.title].join("\n") : "";
    track = t;
    if (key === trackKey) return;
    stopClock();
    trackKey = key;
    counted = false;
    playedMs = 0;
    sync();
    render();
  });

  tonearm.on("playback", (p) => {
    playing = p.state === "playing";
    sync();
  });

  tonearm.on("settings", render);
})();
