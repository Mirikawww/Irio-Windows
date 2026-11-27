use std::path::PathBuf;

fn profile_dir() -> Option<PathBuf> {
    std::env::var("IRIO_HOME")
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
        })
        .map(|root| root.join("profile"))
}

#[tauri::command]
fn profile_name() -> Option<String> {
    let file = std::fs::File::open(profile_dir()?.join("settings.json")).ok()?;
    let settings: serde_json::Value = serde_json::from_reader(file).ok()?;
    let name = settings.get("display_name")?.as_str()?.trim();
    (!name.is_empty()).then(|| name.to_owned())
}

#[tauri::command]
fn profile_avatar() -> Option<String> {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    use std::{fs::File, io::Read};

    const MAX_BYTES: usize = 2 * 1024 * 1024;
    let file = File::open(profile_dir()?.join("avatar.png")).ok()?;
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

#[cfg(windows)]
fn block_webview_reload(
    controller: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
) -> windows::core::Result<()> {
    use webview2_com::{
        AcceleratorKeyPressedEventHandler,
        Microsoft::Web::WebView2::Win32::COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_CONTROL, VK_MENU, VK_R};

    let handler = AcceleratorKeyPressedEventHandler::create(Box::new(|_, args| {
        let Some(args) = args else { return Ok(()) };
        // The callback runs on the WebView2 UI thread. Avoid reentering WebView2.
        unsafe {
            let mut kind = Default::default();
            args.KeyEventKind(&mut kind)?;
            if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN {
                return Ok(());
            }
            let mut key = 0;
            args.VirtualKey(&mut key)?;
            if key == u32::from(VK_R.0)
                && GetKeyState(i32::from(VK_CONTROL.0)) < 0
                && GetKeyState(i32::from(VK_MENU.0)) >= 0
            {
                args.SetHandled(true)?;
            }
        }
        Ok(())
    }));

    // The controller owns the handler for the lifetime of this WebView.
    unsafe { controller.add_AcceleratorKeyPressed(&handler, &mut 0) }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|_app| {
            #[cfg(windows)]
            {
                use tauri::Manager;

                let window = _app
                    .get_webview_window("main")
                    .ok_or("main webview window is missing")?;

                use windows::Win32::Graphics::Dwm::{
                    DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE, DwmSetWindowAttribute,
                };

                // Suppress the native outline around the transparent Mica surface.
                let hwnd = window.hwnd()?;
                let border_color = DWMWA_COLOR_NONE;
                // SAFETY: hwnd belongs to the live main window and the attribute takes a COLORREF.
                if let Err(error) = unsafe {
                    DwmSetWindowAttribute(
                        hwnd,
                        DWMWA_BORDER_COLOR,
                        std::ptr::from_ref(&border_color).cast(),
                        size_of::<u32>() as u32,
                    )
                } {
                    eprintln!("failed to hide the native window border: {error}");
                }

                window.with_webview(|webview| {
                    // Tauri provides the controller on the WebView2 UI thread.
                    if let Err(error) = block_webview_reload(&webview.controller()) {
                        eprintln!("failed to block WebView2 reload shortcut: {error}");
                    }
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
        .invoke_handler(tauri::generate_handler![
            desktop_version,
            profile_avatar,
            profile_name
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Irio Windows");
}
