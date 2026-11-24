#[tauri::command]
fn profile_avatar() -> Option<String> {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    use std::{fs::File, io::Read, path::PathBuf};

    const MAX_BYTES: usize = 2 * 1024 * 1024;
    let root = std::env::var("IRIO_HOME")
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            let roaming = std::env::var("APPDATA")
                .ok()
                .map(|value| value.trim().to_owned())
                .filter(|value| !value.is_empty())
                .map(PathBuf::from)
                .or_else(|| std::env::home_dir().map(|home| home.join("AppData/Roaming")))?;
            Some(roaming.join("Irio"))
        })?;
    let file = File::open(root.join("profile/avatar.png")).ok()?;
    let mut bytes = Vec::new();
    file.take((MAX_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() > MAX_BYTES || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return None;
    }
    Some(format!("data:image/png;base64,{}", STANDARD.encode(bytes)))
}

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
        .invoke_handler(tauri::generate_handler![desktop_version, profile_avatar])
        .run(tauri::generate_context!())
        .expect("failed to start Irio Windows");
}
