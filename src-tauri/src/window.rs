use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

pub fn open_settings(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let built = WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("settings.html".into()))
        .title("Tonearm")
        .inner_size(920.0, 640.0)
        .min_inner_size(720.0, 520.0)
        .decorations(false)
        .visible(false)
        .center()
        .background_color(tauri::window::Color(20, 18, 24, 255))
        .build();
    if let Ok(w) = built {
        // The page shows itself after the first paint; this covers a failed load.
        let handle = w.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(3));
            if !handle.is_visible().unwrap_or(true) {
                let _ = handle.show();
                let _ = handle.set_focus();
            }
        });
    }
}

#[tauri::command]
pub async fn open_settings_window(app: AppHandle) {
    open_settings(&app);
}

#[cfg(windows)]
mod native {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow,
    };
    use windows::Win32::UI::Shell::{
        QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN,
        SHQueryUserNotificationState,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GWL_EXSTYLE, GetClassNameW, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
        SetWindowLongPtrW, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    };

    /// No taskbar button, no Alt+Tab entry, and clicks never take focus from the app in front.
    pub fn make_tool_window(hwnd: isize) {
        let hwnd = HWND(hwnd as *mut _);
        // SAFETY: hwnd belongs to our own live window.
        unsafe {
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let next = (ex | WS_EX_TOOLWINDOW.0 as isize | WS_EX_NOACTIVATE.0 as isize)
                & !(WS_EX_APPWINDOW.0 as isize);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next);
        }
    }

    fn class_name(hwnd: HWND) -> String {
        let mut buf = [0u16; 64];
        // SAFETY: buffer is valid for its length.
        let n = unsafe { GetClassNameW(hwnd, &mut buf) };
        String::from_utf16_lossy(&buf[..n.max(0) as usize])
    }

    /// True while a game, video or slideshow fills the screen the widget is on.
    pub fn fullscreen_over(own: isize) -> bool {
        let own = HWND(own as *mut _);
        // SAFETY: plain queries on window handles; failures fall through to false.
        unsafe {
            if let Ok(state) = SHQueryUserNotificationState()
                && (state == QUNS_RUNNING_D3D_FULL_SCREEN
                    || state == QUNS_BUSY
                    || state == QUNS_PRESENTATION_MODE)
            {
                return true;
            }
            let fg = GetForegroundWindow();
            if fg.is_invalid() || fg == own {
                return false;
            }
            if matches!(
                class_name(fg).as_str(),
                "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
            ) {
                return false;
            }
            let monitor = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
            if monitor != MonitorFromWindow(own, MONITOR_DEFAULTTONEAREST) {
                return false;
            }
            let mut info = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            let mut rect = RECT::default();
            if !GetMonitorInfoW(monitor, &mut info).as_bool()
                || GetWindowRect(fg, &mut rect).is_err()
            {
                return false;
            }
            let m = info.rcMonitor;
            rect.left <= m.left
                && rect.top <= m.top
                && rect.right >= m.right
                && rect.bottom >= m.bottom
        }
    }
}

#[cfg(windows)]
pub use native::{fullscreen_over, make_tool_window};

#[cfg(not(windows))]
pub fn make_tool_window(_hwnd: isize) {}

#[cfg(not(windows))]
pub fn fullscreen_over(_own: isize) -> bool {
    false
}

pub fn widget_hwnd(app: &AppHandle) -> Option<isize> {
    #[cfg(windows)]
    {
        app.get_webview_window("main")
            .and_then(|w| w.hwnd().ok())
            .map(|h| h.0 as isize)
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        None
    }
}

#[tauri::command]
pub fn show_notification(app: AppHandle, title: String, body: String) {
    use tauri_plugin_notification::NotificationExt;
    let title: String = title.chars().take(80).collect();
    let body: String = body.chars().take(200).collect();
    let _ = app.notification().builder().title(title).body(body).show();
}

/// Lets the UI write to the terminal during `tauri dev`; release builds drop the text.
#[tauri::command]
pub fn log_line(line: String) {
    #[cfg(debug_assertions)]
    println!("[ui] {}", line.chars().take(2000).collect::<String>());
    #[cfg(not(debug_assertions))]
    let _ = line;
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Screen {
    name: String,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    work_x: i32,
    work_y: i32,
    work_width: u32,
    work_height: u32,
    scale: f64,
    /// The screen the widget is on now.
    current: bool,
}

/// Monitor queries from the page can stall on the main thread; an async command runs elsewhere.
#[tauri::command]
pub async fn screens(app: AppHandle) -> Result<Vec<Screen>, String> {
    let w = app.get_webview_window("main").ok_or("No widget window.")?;
    let current = w.current_monitor().ok().flatten().map(|m| *m.position());
    let primary = w.primary_monitor().ok().flatten().map(|m| *m.position());
    let mut list: Vec<Screen> = w
        .available_monitors()
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|m| {
            let wa = m.work_area();
            Screen {
                name: m.name().cloned().unwrap_or_else(|| "screen".into()),
                x: m.position().x,
                y: m.position().y,
                width: m.size().width,
                height: m.size().height,
                work_x: wa.position.x,
                work_y: wa.position.y,
                work_width: wa.size.width,
                work_height: wa.size.height,
                scale: m.scale_factor(),
                current: Some(*m.position()) == current,
            }
        })
        .collect();
    // The primary screen first, so callers can fall back to `list[0]`.
    list.sort_by_key(|s| Some(tauri::PhysicalPosition::new(s.x, s.y)) != primary);
    Ok(list)
}
