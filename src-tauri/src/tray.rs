use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::Deserialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

pub struct Tray {
    icon: TrayIcon,
    items: Mutex<Vec<MenuItem<Wry>>>,
}

/// Menu ids in display order; the UI sends translated labels in the same order.
const IDS: [&str; 6] = [
    "settings",
    "toggle-widget",
    "play-pause",
    "next",
    "reset-look",
    "quit",
];

/// Lets the UI save first; exits anyway if it does not answer.
pub fn request_quit(app: &AppHandle) {
    let _ = app.emit("quit-requested", ());
    let handle = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(2500));
        handle.exit(0);
    });
}

fn reset_look(app: &AppHandle) {
    let _ = crate::state::reset_look(app);
    for label in ["main", "settings"] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.reload();
        }
    }
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let defaults = [
        "Settings",
        "Hide widget",
        "Play or pause",
        "Next track",
        "Reset appearance",
        "Quit Tonearm",
    ];
    let items: Vec<MenuItem<Wry>> = IDS
        .iter()
        .zip(defaults)
        .map(|(id, label)| MenuItem::with_id(app, *id, label, true, None::<&str>))
        .collect::<tauri::Result<_>>()?;
    let sep = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[
            &items[0], &items[1], &sep, &items[2], &items[3], &sep2, &items[4], &items[5],
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id("tonearm")
        .tooltip("Tonearm")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "settings" => crate::window::open_settings(app),
            "quit" => request_quit(app),
            "reset-look" => reset_look(app),
            other => {
                let _ = app.emit("tray", other.to_string());
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                crate::window::open_settings(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let icon = builder.build(app)?;
    app.manage(Tray {
        icon,
        items: Mutex::new(items),
    });
    Ok(())
}

#[derive(Deserialize)]
pub struct TrayText {
    tooltip: String,
    labels: Vec<String>,
}

#[tauri::command]
pub async fn set_tray(tray: tauri::State<'_, Tray>, text: TrayText) -> Result<(), String> {
    let tooltip: String = text.tooltip.chars().take(120).collect();
    tray.icon
        .set_tooltip(Some(&tooltip))
        .map_err(|e| e.to_string())?;
    let items = tray.items.lock().unwrap();
    for (item, label) in items.iter().zip(text.labels.iter()) {
        item.set_text(label).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}
