use std::sync::Mutex;
use std::sync::mpsc::Sender;

use serde::{Deserialize, Serialize};

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    /// AppUserModelId of the session shown, e.g. "Spotify.exe" or "MSEdge".
    pub source: Option<String>,
    pub sources: Vec<String>,
    pub title: String,
    pub artist: String,
    pub album: String,
    /// "playing", "paused", "stopped", "none" or "unsupported".
    pub status: String,
    pub position_ms: i64,
    pub duration_ms: i64,
    /// When `position_ms` was true (Unix ms); 0 when unknown.
    pub updated_at_ms: i64,
    pub rate: f64,
    pub can_play_pause: bool,
    pub can_next: bool,
    pub can_previous: bool,
    pub can_seek: bool,
    /// Bumps whenever the cover changes; 0 means no cover.
    pub art_version: u64,
    /// A fullscreen app covers the widget's screen.
    pub fullscreen: bool,
}

#[derive(Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Prefs {
    pub pinned: Option<String>,
    pub ignored: Vec<String>,
}

pub enum Command {
    Control {
        action: String,
        position_ms: Option<i64>,
        reply: Sender<Result<bool, String>>,
    },
}

#[derive(Default)]
pub struct Media {
    pub snapshot: Mutex<Snapshot>,
    pub art: Mutex<Vec<u8>>,
    pub prefs: Mutex<Prefs>,
    pub commands: Mutex<Option<Sender<Command>>>,
    /// The widget window handle, read once on the main thread at startup.
    pub widget_hwnd: Mutex<Option<isize>>,
}

/// Windows FILETIME ticks (100 ns since 1601) to Unix milliseconds.
pub fn filetime_to_unix_ms(ticks: i64) -> i64 {
    if ticks <= 0 {
        return 0;
    }
    (ticks - 116_444_736_000_000_000) / 10_000
}

/// Remembers which session is shown so the widget does not jump to every muted preview video.
#[derive(Default, Debug)]
pub struct Chooser {
    pub shown: Option<String>,
    candidate: Option<(String, i64)>,
}

pub const SWITCH_AFTER_MS: i64 = 2_000;

impl Chooser {
    /// `sessions` holds (app id, playing) pairs.
    pub fn choose(
        &mut self,
        sessions: &[(String, bool)],
        prefs: &Prefs,
        current: Option<&str>,
        now: i64,
    ) -> Option<String> {
        let list: Vec<&(String, bool)> = sessions
            .iter()
            .filter(|(id, _)| !prefs.ignored.iter().any(|i| i == id))
            .collect();
        let has = |id: &str| list.iter().any(|(s, _)| s == id);
        let playing = |id: &str| list.iter().any(|(s, p)| s == id && *p);

        if let Some(pin) = prefs.pinned.as_deref().filter(|p| has(p)) {
            self.candidate = None;
            self.shown = Some(pin.to_string());
            return self.shown.clone();
        }
        let shown = self.shown.clone().filter(|s| has(s));
        if let Some(s) = shown.as_deref().filter(|s| playing(s)) {
            self.candidate = None;
            return Some(s.to_string());
        }
        let next_playing = current
            .filter(|c| playing(c))
            .map(str::to_string)
            .or_else(|| list.iter().find(|(_, p)| *p).map(|(id, _)| id.clone()));

        let pick = match (shown, next_playing) {
            (None, Some(p)) => Some(p),
            (Some(s), Some(p)) => match &self.candidate {
                Some((id, since)) if *id == p && now - since >= SWITCH_AFTER_MS => Some(p),
                Some((id, _)) if *id == p => Some(s),
                _ => {
                    self.candidate = Some((p, now));
                    Some(s)
                }
            },
            (Some(s), None) => Some(s),
            (None, None) => current
                .filter(|c| has(c))
                .map(str::to_string)
                .or_else(|| list.first().map(|(id, _)| id.clone())),
        };
        if pick.as_deref() != self.shown.as_deref() {
            self.candidate = None;
        }
        self.shown = pick.clone();
        pick
    }
}

/// Picks a trustworthy "position was true at" time. Some players report 0, a time in the
/// future, or a stale time that would put the position past the end of the track.
pub fn timeline_stamp(
    position: i64,
    duration: i64,
    reported_at: i64,
    now: i64,
    seen: &mut (i64, i64),
) -> i64 {
    if seen.0 != position || seen.1 == 0 {
        *seen = (position, now);
    }
    let plausible = reported_at > 0
        && reported_at <= now + 1_000
        && (duration <= 0 || position + (now - reported_at) <= duration + 2_000);
    if plausible { reported_at } else { seen.1 }
}

#[cfg(windows)]
mod imp {
    use super::*;
    use std::sync::mpsc::{self, Receiver};
    use std::thread;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    use tauri::{AppHandle, Emitter, Manager};
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session,
        GlobalSystemMediaTransportControlsSessionManager as SessionManager,
        GlobalSystemMediaTransportControlsSessionMediaProperties as Properties,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };
    use windows::Storage::Streams::DataReader;
    use windows::Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize};
    use windows_future::{AsyncOperationCompletedHandler, IAsyncOperation};

    const FAST: Duration = Duration::from_millis(700);
    const SLOW: Duration = Duration::from_millis(2_000);
    const WAIT: Duration = Duration::from_millis(1_500);
    const MAX_ART: u32 = 8 * 1024 * 1024;
    const HOLD_MS: i64 = 1_500;
    const ART_WINDOW_MS: i64 = 5_000;

    fn now_ms() -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_millis() as i64)
    }

    /// A player that hangs must not hang Tonearm: every cross-process call gets a deadline.
    fn wait<T: windows::core::RuntimeType + 'static>(
        op: windows::core::Result<IAsyncOperation<T>>,
    ) -> Option<T> {
        let op = op.ok()?;
        let (tx, rx) = mpsc::channel();
        op.SetCompleted(&AsyncOperationCompletedHandler::new(move |_, _| {
            let _ = tx.send(());
            Ok(())
        }))
        .ok()?;
        rx.recv_timeout(WAIT).ok()?;
        op.GetResults().ok()
    }

    fn sessions(manager: &SessionManager) -> Vec<Session> {
        let Ok(list) = manager.GetSessions() else {
            return vec![];
        };
        let size = list.Size().unwrap_or(0);
        (0..size).filter_map(|i| list.GetAt(i).ok()).collect()
    }

    fn app_id(s: &Session) -> String {
        s.SourceAppUserModelId()
            .map(|h| h.to_string())
            .unwrap_or_default()
    }

    fn status_of(s: &Session) -> Option<Status> {
        s.GetPlaybackInfo().and_then(|p| p.PlaybackStatus()).ok()
    }

    fn read_art(props: &Properties) -> Vec<u8> {
        let read = || -> Option<Vec<u8>> {
            let stream = wait(props.Thumbnail().ok()?.OpenReadAsync())?;
            let size = u32::try_from(stream.Size().ok()?).ok()?;
            if size == 0 || size > MAX_ART {
                return None;
            }
            let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0).ok()?).ok()?;
            reader.LoadAsync(size).ok()?.join().ok()?;
            let mut bytes = vec![0u8; size as usize];
            reader.ReadBytes(&mut bytes).ok()?;
            Some(bytes)
        };
        read().unwrap_or_default()
    }

    fn fill_playback(snap: &mut Snapshot, session: &Session) -> Option<Status> {
        let info = session.GetPlaybackInfo().ok()?;
        let status = info.PlaybackStatus().ok();
        snap.status = match status {
            Some(Status::Playing) => "playing",
            Some(Status::Paused) | Some(Status::Changing) | Some(Status::Opened) => "paused",
            _ => "stopped",
        }
        .into();
        snap.rate = info.PlaybackRate().and_then(|r| r.Value()).unwrap_or(1.0);
        if snap.rate <= 0.0 {
            snap.rate = 1.0;
        }
        if let Ok(c) = info.Controls() {
            snap.can_play_pause = c.IsPlayPauseToggleEnabled().unwrap_or(false)
                || c.IsPlayEnabled().unwrap_or(false)
                || c.IsPauseEnabled().unwrap_or(false);
            snap.can_next = c.IsNextEnabled().unwrap_or(false);
            snap.can_previous = c.IsPreviousEnabled().unwrap_or(false);
            snap.can_seek = c.IsPlaybackPositionEnabled().unwrap_or(false);
        }
        status
    }

    fn fill_timeline(snap: &mut Snapshot, session: &Session, now: i64, seen: &mut (i64, i64)) {
        let Ok(t) = session.GetTimelineProperties() else {
            return;
        };
        let ms = |d: windows::Foundation::TimeSpan| d.Duration / 10_000;
        let start = t.StartTime().map(ms).unwrap_or(0);
        let end = t.EndTime().map(ms).unwrap_or(0);
        snap.duration_ms = (end - start).max(0);
        let pos = t.Position().map(ms).unwrap_or(0) - start;
        snap.position_ms = if snap.duration_ms > 0 {
            pos.clamp(0, snap.duration_ms)
        } else {
            pos.max(0)
        };
        let reported = t
            .LastUpdatedTime()
            .map(|d| filetime_to_unix_ms(d.UniversalTime))
            .unwrap_or(0);
        snap.updated_at_ms =
            timeline_stamp(snap.position_ms, snap.duration_ms, reported, now, seen);
    }

    struct Poller {
        manager: Option<SessionManager>,
        chooser: Chooser,
        seen: (i64, i64),
        last_track: String,
        track_changed_at: i64,
        art_hash: u64,
        art_version: u64,
        held: Option<(Snapshot, i64)>,
        failures: u32,
    }

    impl Poller {
        fn session(&self, id: &str) -> Option<Session> {
            sessions(self.manager.as_ref()?)
                .into_iter()
                .find(|s| app_id(s) == id)
        }

        fn poll(&mut self, app: &AppHandle) -> Snapshot {
            let now = now_ms();
            let mut snap = Snapshot {
                rate: 1.0,
                status: "none".into(),
                ..Default::default()
            };
            if self.manager.is_none() {
                self.manager = wait(SessionManager::RequestAsync());
                if self.manager.is_none() {
                    snap.status = "unsupported".into();
                    return snap;
                }
            }
            let manager = self.manager.as_ref().unwrap();
            let all = sessions(manager);
            let listed: Vec<(String, bool)> = all
                .iter()
                .map(|s| (app_id(s), status_of(s) == Some(Status::Playing)))
                .collect();
            snap.sources = listed.iter().map(|(id, _)| id.clone()).collect();
            let current = manager.GetCurrentSession().ok().map(|s| app_id(&s));
            let prefs = app.state::<Media>().prefs.lock().unwrap().clone();
            let Some(id) = self
                .chooser
                .choose(&listed, &prefs, current.as_deref(), now)
            else {
                return snap;
            };
            let Some(session) = all.into_iter().find(|s| app_id(s) == id) else {
                return snap;
            };
            snap.source = Some(id);
            let status = fill_playback(&mut snap, &session);
            fill_timeline(&mut snap, &session, now, &mut self.seen);

            let props = wait(session.TryGetMediaPropertiesAsync());
            if props.is_none() {
                self.failures += 1;
            } else {
                self.failures = 0;
            }
            if let Some(p) = &props {
                snap.title = p.Title().map(|h| h.to_string()).unwrap_or_default();
                snap.artist = p.Artist().map(|h| h.to_string()).unwrap_or_default();
                if snap.artist.is_empty() {
                    snap.artist = p.AlbumArtist().map(|h| h.to_string()).unwrap_or_default();
                }
                snap.album = p.AlbumTitle().map(|h| h.to_string()).unwrap_or_default();
            }

            // During a track change players briefly report nothing; keep the last track on screen.
            let blank = snap.title.is_empty() && snap.artist.is_empty();
            if blank || status == Some(Status::Changing) {
                if let Some((held, at)) = &self.held
                    && held.source == snap.source
                    && now - at < HOLD_MS
                {
                    snap.title = held.title.clone();
                    snap.artist = held.artist.clone();
                    snap.album = held.album.clone();
                    snap.art_version = self.art_version;
                    return snap;
                }
            } else {
                self.held = Some((snap.clone(), now));
            }

            let track = format!(
                "{:?}|{}|{}|{}",
                snap.source, snap.title, snap.artist, snap.album
            );
            if track != self.last_track {
                self.last_track = track;
                self.track_changed_at = now;
            }
            // Covers often arrive after the title, so keep re-reading for a few seconds.
            if now - self.track_changed_at < ART_WINDOW_MS
                && let Some(p) = &props
            {
                let bytes = read_art(p);
                let hash = fnv(&bytes);
                if hash != self.art_hash {
                    self.art_hash = hash;
                    self.art_version = if bytes.is_empty() {
                        0
                    } else {
                        self.art_version.max(1) + 1
                    };
                    *app.state::<Media>().art.lock().unwrap() = bytes;
                }
            }
            snap.art_version = self.art_version;
            snap
        }
    }

    fn fnv(bytes: &[u8]) -> u64 {
        bytes.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, b| {
            (h ^ u64::from(*b)).wrapping_mul(0x0100_0000_01b3)
        })
    }

    fn control(session: &Session, action: &str, position_ms: Option<i64>) -> Result<bool, String> {
        let op = match action {
            "toggle" => session.TryTogglePlayPauseAsync(),
            "play" => session.TryPlayAsync(),
            "pause" => session.TryPauseAsync(),
            "next" => session.TrySkipNextAsync(),
            "previous" => session.TrySkipPreviousAsync(),
            "seek" => {
                session.TryChangePlaybackPositionAsync(position_ms.unwrap_or(0).max(0) * 10_000)
            }
            _ => return Err(format!("Unknown action: {action}")),
        };
        wait(op).ok_or_else(|| "The player did not answer.".to_string())
    }

    fn run(app: AppHandle, rx: Receiver<Command>) {
        // SAFETY: first WinRT call on this thread, which owns every WinRT object below.
        let _ = unsafe { RoInitialize(RO_INIT_MULTITHREADED) };
        let mut poller = Poller {
            manager: None,
            chooser: Chooser::default(),
            seen: (0, 0),
            last_track: String::new(),
            track_changed_at: 0,
            art_hash: 0,
            art_version: 0,
            held: None,
            failures: 0,
        };
        loop {
            let mut snap = poller.poll(&app);
            if poller.failures >= 3 {
                poller.manager = None;
                poller.failures = 0;
            }
            let media = app.state::<Media>();
            let hwnd = *media.widget_hwnd.lock().unwrap();
            snap.fullscreen = hwnd.is_some_and(crate::window::fullscreen_over);
            let changed = {
                let mut prev = media.snapshot.lock().unwrap();
                let changed = *prev != snap;
                if changed {
                    *prev = snap.clone();
                }
                changed
            };
            if changed {
                let _ = app.emit("media", snap.clone());
            }
            let pause = if snap.status == "playing" { FAST } else { SLOW };
            if let Ok(Command::Control {
                action,
                position_ms,
                reply,
            }) = rx.recv_timeout(pause)
            {
                let result = match snap.source.as_deref().and_then(|id| poller.session(id)) {
                    Some(session) => control(&session, &action, position_ms),
                    None => Ok(false),
                };
                let _ = reply.send(result);
            }
        }
    }

    pub fn start(app: AppHandle) {
        let (tx, rx) = mpsc::channel();
        *app.state::<Media>().commands.lock().unwrap() = Some(tx);
        thread::spawn(move || run(app, rx));
    }
}

#[cfg(windows)]
pub use imp::start;

#[cfg(not(windows))]
pub fn start(_app: tauri::AppHandle) {}

#[tauri::command]
pub fn media_now(media: tauri::State<'_, Media>) -> Snapshot {
    media.snapshot.lock().unwrap().clone()
}

#[tauri::command]
pub fn media_art(media: tauri::State<'_, Media>) -> tauri::ipc::Response {
    tauri::ipc::Response::new(media.art.lock().unwrap().clone())
}

#[tauri::command]
pub fn set_media_prefs(media: tauri::State<'_, Media>, prefs: Prefs) {
    *media.prefs.lock().unwrap() = prefs;
}

#[tauri::command]
pub async fn media_control(
    media: tauri::State<'_, Media>,
    action: String,
    position_ms: Option<i64>,
) -> Result<bool, String> {
    let Some(tx) = media.commands.lock().unwrap().clone() else {
        return Ok(false);
    };
    let (reply, rx) = std::sync::mpsc::channel();
    tx.send(Command::Control {
        action,
        position_ms,
        reply,
    })
    .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(std::time::Duration::from_secs(5))
            .unwrap_or_else(|_| Err("The player did not answer.".into()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(list: &[(&str, bool)]) -> Vec<(String, bool)> {
        list.iter().map(|(a, b)| (a.to_string(), *b)).collect()
    }

    fn prefs(pinned: Option<&str>, ignored: &[&str]) -> Prefs {
        Prefs {
            pinned: pinned.map(str::to_string),
            ignored: ignored.iter().map(|i| i.to_string()).collect(),
        }
    }

    #[test]
    fn converts_filetime() {
        assert_eq!(filetime_to_unix_ms(116_444_736_000_000_000), 0);
        assert_eq!(filetime_to_unix_ms(116_444_736_000_000_000 + 10_000), 1);
        assert_eq!(filetime_to_unix_ms(0), 0);
    }

    #[test]
    fn shows_a_pinned_player_while_it_exists() {
        let mut c = Chooser::default();
        let list = s(&[("Spotify.exe", false), ("MSEdge", true)]);
        let p = prefs(Some("Spotify.exe"), &[]);
        assert_eq!(
            c.choose(&list, &p, Some("MSEdge"), 0).as_deref(),
            Some("Spotify.exe")
        );
    }

    #[test]
    fn never_shows_an_ignored_player() {
        let mut c = Chooser::default();
        let list = s(&[("Chrome", true), ("Spotify.exe", false)]);
        let p = prefs(None, &["Chrome"]);
        assert_eq!(
            c.choose(&list, &p, Some("Chrome"), 0).as_deref(),
            Some("Spotify.exe")
        );
    }

    #[test]
    fn stays_on_a_playing_session_when_another_starts() {
        let mut c = Chooser::default();
        let p = Prefs::default();
        c.choose(&s(&[("Spotify.exe", true)]), &p, Some("Spotify.exe"), 0);
        let both = s(&[("Spotify.exe", true), ("Chrome", true)]);
        assert_eq!(
            c.choose(&both, &p, Some("Chrome"), 10_000).as_deref(),
            Some("Spotify.exe")
        );
    }

    #[test]
    fn switches_only_after_the_other_player_keeps_playing() {
        let mut c = Chooser::default();
        let p = Prefs::default();
        c.choose(&s(&[("Spotify.exe", true)]), &p, None, 0);
        let list = s(&[("Spotify.exe", false), ("Chrome", true)]);
        assert_eq!(
            c.choose(&list, &p, Some("Chrome"), 1_000).as_deref(),
            Some("Spotify.exe")
        );
        assert_eq!(
            c.choose(&list, &p, Some("Chrome"), 2_000).as_deref(),
            Some("Spotify.exe")
        );
        assert_eq!(
            c.choose(&list, &p, Some("Chrome"), 3_100).as_deref(),
            Some("Chrome")
        );
    }

    #[test]
    fn a_short_preview_does_not_steal_the_widget() {
        let mut c = Chooser::default();
        let p = Prefs::default();
        c.choose(&s(&[("Spotify.exe", true)]), &p, None, 0);
        let preview = s(&[("Spotify.exe", false), ("Chrome", true)]);
        c.choose(&preview, &p, Some("Chrome"), 1_000);
        let after = s(&[("Spotify.exe", false), ("Chrome", false)]);
        assert_eq!(
            c.choose(&after, &p, Some("Chrome"), 2_500).as_deref(),
            Some("Spotify.exe")
        );
    }

    #[test]
    fn moves_on_when_the_shown_player_closes() {
        let mut c = Chooser::default();
        let p = Prefs::default();
        c.choose(&s(&[("Spotify.exe", true)]), &p, None, 0);
        assert_eq!(
            c.choose(&s(&[("Chrome", false)]), &p, None, 100).as_deref(),
            Some("Chrome")
        );
    }

    #[test]
    fn nothing_to_show_without_sessions() {
        let mut c = Chooser::default();
        assert_eq!(c.choose(&[], &Prefs::default(), Some("x"), 0), None);
    }

    #[test]
    fn trusts_a_plausible_report_time() {
        let mut seen = (0, 0);
        assert_eq!(
            timeline_stamp(30_000, 200_000, 9_000, 10_000, &mut seen),
            9_000
        );
    }

    #[test]
    fn replaces_a_missing_or_future_report_time() {
        let mut seen = (0, 0);
        assert_eq!(
            timeline_stamp(30_000, 200_000, 0, 10_000, &mut seen),
            10_000
        );
        assert_eq!(
            timeline_stamp(30_000, 200_000, 99_000, 11_000, &mut seen),
            10_000
        );
    }

    #[test]
    fn replaces_a_stale_time_that_would_pass_the_end() {
        let mut seen = (0, 0);
        assert_eq!(
            timeline_stamp(190_000, 200_000, 1_000, 500_000, &mut seen),
            500_000
        );
    }

    #[test]
    fn a_new_position_resets_the_first_seen_time() {
        let mut seen = (0, 0);
        timeline_stamp(10_000, 0, 0, 1_000, &mut seen);
        assert_eq!(timeline_stamp(10_000, 0, 0, 5_000, &mut seen), 1_000);
        assert_eq!(timeline_stamp(12_000, 0, 0, 6_000, &mut seen), 6_000);
    }
}
