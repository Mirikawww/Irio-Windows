#[tauri::command]
fn desktop_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

pub fn run() {
    tauri::Builder::default()
        .setup(|_app| {
            #[cfg(windows)]
            {
                use tauri::Manager;

                let window = _app
                    .get_webview_window("main")
                    .ok_or("main webview window is missing")?;
                window.with_webview(|webview| {
                    // Tauri provides the controller on the WebView2 UI thread.
                    let result = unsafe {
                        webview.controller().CoreWebView2().and_then(|view| {
                            let settings = view.Settings()?;
                            settings.SetAreDefaultContextMenusEnabled(false)?;
                            #[cfg(debug_assertions)]
                            {
                                let mut enabled = Default::default();
                                settings.AreDefaultContextMenusEnabled(&mut enabled)?;
                                debug_assert!(!enabled.as_bool());
                            }
                            Ok(())
                        })
                    };
                    if let Err(error) = result {
                        eprintln!("failed to disable WebView2 context menus: {error}");
                    }
                })?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![desktop_version])
        .run(tauri::generate_context!())
        .expect("failed to start Irio Windows");
}
