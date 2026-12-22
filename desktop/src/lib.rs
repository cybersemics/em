mod menu;
mod quick_add;

#[cfg(target_os = "macos")]
use tauri::Manager;

/// Builds and runs the em desktop application.
///
/// The webview loads the bundled web build (configured via `frontendDist` in
/// `tauri.conf.json`), so the entire em UI runs unchanged inside the native shell.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_opener::init());

    // Global Quick Add's shortcut exists only on macOS for now (see quick_add.rs).
    #[cfg(target_os = "macos")]
    let builder = builder
        .plugin(quick_add::plugin())
        .on_window_event(quick_add::keep_main_window);

    builder
        .manage(quick_add::Captures::default())
        .invoke_handler(tauri::generate_handler![
            menu::update_system_menu,
            quick_add::submit_quick_add,
            quick_add::close_quick_add,
            quick_add::quick_add_captures,
            quick_add::remove_quick_add_captures
        ])
        .menu(menu::build)
        .on_menu_event(menu::on_event)
        .setup(|_app| {
            #[cfg(target_os = "linux")]
            menu::show_accelerators_only(_app)?;
            #[cfg(target_os = "macos")]
            quick_add::setup(_app)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building em")
        .run(|app, event| {
            // The main window hides instead of closing on macOS (see quick_add::keep_main_window), so clicking the Dock
            // icon shows it again, or brings it back from the Dock if it was minimized.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } = event
            {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
