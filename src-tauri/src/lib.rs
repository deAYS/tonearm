mod library;
mod media;
mod state;
mod tray;
mod window;

use tauri::{Emitter, Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            window::open_settings(app)
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(media::Media::default())
        .setup(|app| {
            if let Some(w) = app.get_webview_window("main")
                && let Some(hwnd) = window::widget_hwnd(app.handle())
            {
                window::make_tool_window(hwnd);
                *app.state::<media::Media>().widget_hwnd.lock().unwrap() = Some(hwnd);
                let _ = w.set_skip_taskbar(true);
            }
            tray::create(app.handle())?;
            media::start(app.handle().clone());
            // The widget shows itself after its first paint; if that fails, show it anyway.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(4));
                if let Some(w) = handle.get_webview_window("main")
                    && !w.is_visible().unwrap_or(true)
                {
                    let _ = w.show();
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "settings" && matches!(event, WindowEvent::Destroyed) {
                let _ = window.app_handle().emit("settings-visible", false);
            }
            // The widget has no close button; Alt+F4 on it would quit, so it is ignored.
            if window.label() == "main"
                && let WindowEvent::CloseRequested { api, .. } = event
            {
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![
            state::load_state,
            state::save_state,
            library::list_library,
            library::read_library_text,
            library::save_library_text,
            library::remove_library_file,
            library::open_library_folder,
            library::export_skin,
            library::open_external,
            media::media_now,
            media::media_art,
            media::media_control,
            media::set_media_prefs,
            window::open_settings_window,
            window::show_notification,
            window::log_line,
            window::screens,
            tray::set_tray,
            tray::quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("Tonearm failed to start")
        .run(|_app, event| {
            // Closing Settings must not quit: the widget and tray keep running.
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event
                && code.is_none()
            {
                api.prevent_exit();
            }
        });
}
