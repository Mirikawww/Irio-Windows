mod app_tray;
mod build_download;
mod provider_settings;
mod release_activity;
mod release_notes;
#[cfg(windows)]
mod window_preview;

use std::path::PathBuf;

const MAX_AVATAR_BYTES: usize = 2 * 1024 * 1024;
const PNG_HEADER: &[u8] = b"\x89PNG\r\n\x1a\n";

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
fn profile_email() -> Option<String> {
    read_optional_profile_text("email.txt")
}

#[tauri::command]
fn profile_occupation() -> Option<String> {
    read_optional_profile_text("occupation.txt")
}

#[tauri::command]
fn save_profile_occupation(occupation: String) -> Result<Option<String>, String> {
    let occupation: String = occupation.trim().chars().take(64).collect();
    write_profile_file(
        &profile_save_dir()?.join("occupation.txt"),
        occupation.as_bytes(),
    )?;
    Ok((!occupation.is_empty()).then_some(occupation))
}

#[tauri::command]
fn profile_gender() -> Option<String> {
    read_optional_profile_text("gender.txt")
}

fn read_optional_profile_text(file: &str) -> Option<String> {
    let value = std::fs::read_to_string(profile_dir()?.join(file)).ok()?;
    let value = value.trim();
    (!value.is_empty()).then(|| value.to_owned())
}

#[tauri::command]
fn save_profile_gender(gender: String) -> Result<Option<String>, String> {
    if !matches!(gender.as_str(), "male" | "female" | "") {
        return Err("Invalid gender option".into());
    }
    let path = profile_save_dir()?.join("gender.txt");
    write_profile_file(&path, gender.as_bytes())?;
    Ok((!gender.is_empty()).then_some(gender))
}

#[tauri::command]
fn save_profile_email(email: String) -> Result<Option<String>, String> {
    update_profile_email(&profile_save_dir()?.join("email.txt"), &email)
}

fn update_profile_email(path: &std::path::Path, email: &str) -> Result<Option<String>, String> {
    let email = email.trim();
    if email.is_empty() {
        write_profile_file(path, b"")?;
        return Ok(None);
    }
    let valid = email.split_once('@').is_some_and(|(local, domain)| {
        !local.is_empty()
            && local.bytes().all(|byte| {
                byte.is_ascii_alphanumeric() || b".!#$%&'*+/=?^_`{|}~-".contains(&byte)
            })
            && domain.split('.').all(|label| {
                !label.is_empty()
                    && label.len() <= 63
                    && !label.starts_with('-')
                    && !label.ends_with('-')
                    && label.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
            })
    });
    if email.len() > 254 || !valid {
        return Err("Invalid email address".into());
    }
    write_profile_file(path, email.as_bytes())?;
    Ok(Some(email.to_owned()))
}

fn profile_save_dir() -> Result<PathBuf, String> {
    let dir = profile_dir().ok_or("Profile directory unavailable")?;
    std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    Ok(dir)
}

fn write_profile_file(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    // Serialize writes from this process and replace only after the new file is complete.
    static WRITING: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = WRITING.lock().map_err(|error| error.to_string())?;
    let pending = path.with_extension(format!("{}.tmp", std::process::id()));
    let result = std::fs::write(&pending, bytes).and_then(|()| std::fs::rename(&pending, path));
    if result.is_err() {
        let _ = std::fs::remove_file(&pending);
    }
    result.map_err(|error| error.to_string())
}

#[tauri::command]
fn save_profile_name(name: String) -> Result<Option<String>, String> {
    update_profile_name(&profile_save_dir()?.join("settings.json"), &name)
}

fn update_profile_name(path: &std::path::Path, name: &str) -> Result<Option<String>, String> {
    let mut settings = match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice::<serde_json::Map<String, serde_json::Value>>(&bytes)
            .map_err(|error| error.to_string())?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => serde_json::Map::new(),
        Err(error) => return Err(error.to_string()),
    };
    let name: String = name
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(32)
        .collect();
    settings.insert("display_name".into(), serde_json::json!(name));
    settings.insert(
        "display_name_explicit".into(),
        serde_json::json!(!name.is_empty()),
    );
    let bytes = serde_json::to_vec(&settings).map_err(|error| error.to_string())?;
    write_profile_file(path, &bytes)?;
    Ok((!name.is_empty()).then_some(name))
}

#[tauri::command]
fn save_profile_avatar(image: String) -> Result<(), String> {
    let bytes = decode_profile_avatar(&image)?;
    write_profile_file(&profile_save_dir()?.join("avatar.png"), &bytes)
}

fn decode_profile_avatar(image: &str) -> Result<Vec<u8>, String> {
    use base64::{Engine as _, engine::general_purpose::STANDARD};

    let encoded = image
        .strip_prefix("data:image/png;base64,")
        .ok_or("Expected a PNG image")?;
    if encoded.len() > MAX_AVATAR_BYTES.div_ceil(3) * 4 {
        return Err("Avatar too large".into());
    }
    let bytes = STANDARD
        .decode(encoded)
        .map_err(|error| error.to_string())?;
    if bytes.len() > MAX_AVATAR_BYTES || !bytes.starts_with(PNG_HEADER) {
        return Err("Invalid avatar".into());
    }
    Ok(bytes)
}

#[cfg(test)]
mod profile_tests {
    use super::*;

    #[test]
    fn saves_and_clears_display_name_without_overwriting_other_settings() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path =
            std::env::temp_dir().join(format!("irio-profile-{}-{nonce}.json", std::process::id()));
        std::fs::write(&path, br#"{"other":true}"#).unwrap();
        let saved = update_profile_name(&path, "  Irio   User  ").unwrap();
        let cleared = update_profile_name(&path, "  ").unwrap();
        let json: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        std::fs::remove_file(&path).unwrap();
        assert_eq!(saved.as_deref(), Some("Irio User"));
        assert_eq!(cleared, None);
        assert_eq!(
            json,
            serde_json::json!({"other": true, "display_name": "", "display_name_explicit": false})
        );
    }

    #[test]
    fn saves_and_clears_optional_email_and_preserves_it_after_invalid_input() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path =
            std::env::temp_dir().join(format!("irio-email-{}-{nonce}.txt", std::process::id()));
        let email = "person+test@example.com";
        assert_eq!(
            update_profile_email(&path, &format!("  {email}  ")).unwrap().as_deref(),
            Some(email)
        );
        for invalid in ["person", "person@@example.com", "person@-example.com", "person @example.com"] {
            assert!(update_profile_email(&path, invalid).is_err());
        }
        assert_eq!(std::fs::read_to_string(&path).unwrap(), email);
        assert_eq!(update_profile_email(&path, "  ").unwrap(), None);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "");
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn rejects_invalid_or_oversized_avatar_payloads() {
        assert!(decode_profile_avatar("data:image/jpeg;base64,AAAA").is_err());
        assert!(decode_profile_avatar("data:image/png;base64,AAAA").is_err());
        let oversized = "A".repeat(MAX_AVATAR_BYTES.div_ceil(3) * 4 + 4);
        assert!(decode_profile_avatar(&format!("data:image/png;base64,{oversized}")).is_err());
    }
}

#[tauri::command]
fn remove_profile_avatar() -> Result<(), String> {
    let dir = profile_dir().ok_or("Profile directory unavailable")?;
    match std::fs::remove_file(dir.join("avatar.png")) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn profile_avatar() -> Option<String> {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    use std::{fs::File, io::Read};

    let file = File::open(profile_dir()?.join("avatar.png")).ok()?;
    let mut bytes = Vec::new();
    file.take((MAX_AVATAR_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() > MAX_AVATAR_BYTES || !bytes.starts_with(PNG_HEADER) {
        return None;
    }
    Some(format!("data:image/png;base64,{}", STANDARD.encode(bytes)))
}

#[tauri::command]
fn desktop_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[tauri::command]
fn system_display_locale() -> Option<String> {
    #[cfg(windows)]
    {
        use windows::Win32::Globalization::{GetUserPreferredUILanguages, MUI_LANGUAGE_NAME};
        use windows::core::PWSTR;

        let mut count = 0;
        let mut length = 0;
        // Windows reports the size of the ordered, null-delimited list first.
        unsafe { GetUserPreferredUILanguages(MUI_LANGUAGE_NAME, &mut count, None, &mut length) }
            .ok()?;
        let mut buffer = vec![0u16; length as usize];
        unsafe {
            GetUserPreferredUILanguages(
                MUI_LANGUAGE_NAME,
                &mut count,
                Some(PWSTR(buffer.as_mut_ptr())),
                &mut length,
            )
        }
        .ok()?;
        let first = buffer.split(|unit| *unit == 0).next()?;
        if first.is_empty() {
            return None;
        }
        String::from_utf16(first).ok()
    }
    #[cfg(not(windows))]
    None
}

#[cfg(windows)]
fn block_webview_shortcuts(
    controller: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
) -> windows::core::Result<()> {
    use webview2_com::{
        AcceleratorKeyPressedEventHandler,
        Microsoft::Web::WebView2::Win32::COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_CONTROL, VK_F, VK_MENU, VK_P, VK_R};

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
            if [VK_R, VK_P, VK_F]
                .iter()
                .any(|shortcut| key == u32::from(shortcut.0))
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

#[tauri::command]
fn open_about_resource(app: tauri::AppHandle, resource: &str) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;

    let url = match resource {
        "changeNotes" => "https://irio.relithy.space/releases",
        "repository" => "https://github.com/Mirikawww/Irio-for-Windows",
        _ => return Err("Unknown About resource".into()),
    };
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| error.to_string())
}

pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = {
        use tauri_plugin_window_state::{Builder, StateFlags};

        builder.plugin(
            Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .build(),
        )
    };

    builder
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .manage(build_download::DownloadController::default())
        .setup(|_app| {
            build_download::cleanup_installers_after_update(_app.handle());
            app_tray::initialize(_app.handle());
            #[cfg(windows)]
            {
                use tauri::Manager;
                use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings4;
                use windows::core::Interface;

                let window = _app
                    .get_webview_window("main")
                    .ok_or("main webview window is missing")?;
                window_preview::watch(&window);
                app_tray::watch_main_window(&window);

                // Keep startup failures visible even if the frontend never mounts.
                let startup_window = window.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(8)).await;
                    if matches!(startup_window.is_visible(), Ok(false)) {
                        let _ = startup_window.show();
                    }
                });

                // Older saved sizes may predate the configured minimum or use a different DPI.
                if let Some(config) = _app.config().app.windows.iter().find(|w| w.label == window.label()) {
                    if !window.is_maximized()? && !window.is_minimized()? {
                        let size = window.inner_size()?;
                        let minimum = tauri::LogicalSize::new(
                            config.min_width.unwrap_or_default(),
                            config.min_height.unwrap_or_default(),
                        ).to_physical::<u32>(window.scale_factor()?);
                        let adjusted = tauri::PhysicalSize::new(
                            size.width.max(minimum.width),
                            size.height.max(minimum.height),
                        );
                        if size != adjusted {
                            window.set_size(adjusted)?;
                        }
                    }
                }

                window.with_webview(|webview| {
                    // Tauri provides the controller on the WebView2 UI thread.
                    if let Err(error) = block_webview_shortcuts(&webview.controller()) {
                        eprintln!("failed to block WebView2 shortcuts: {error}");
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

                    // Suppress WebView2's saved form suggestions in the app's own inputs.
                    let result = unsafe {
                        webview.controller().CoreWebView2().and_then(|view| {
                            let settings: ICoreWebView2Settings4 = view.Settings()?.cast()?;
                            settings.SetIsGeneralAutofillEnabled(false)?;
                            #[cfg(debug_assertions)]
                            {
                                let mut enabled = Default::default();
                                settings.IsGeneralAutofillEnabled(&mut enabled)?;
                                debug_assert!(!enabled.as_bool());
                            }
                            Ok(())
                        })
                    };
                    if let Err(error) = result {
                        eprintln!("failed to disable WebView2 form autofill: {error}");
                    }
                })?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            desktop_version,
            system_display_locale,
            app_tray::tray_visibility,
            app_tray::set_tray_visibility,
            app_tray::set_tray_conversations,
            open_about_resource,
            release_activity::fetch_release_activity,
            release_activity::open_release_activity,
            release_activity::open_release_activity_item,
            release_notes::fetch_release_notes,
            release_notes::fetch_whats_new_release,
            release_notes::fetch_windows_build_status,
            release_notes::check_windows_update,
            build_download::download_windows_build,
            build_download::download_windows_update,
            build_download::cancel_windows_build_download,
            build_download::install_windows_build,
            build_download::reveal_windows_build,
            profile_avatar,
            profile_name,
            profile_email,
            profile_occupation,
            profile_gender,
            save_profile_name,
            save_profile_email,
            save_profile_occupation,
            save_profile_gender,
            save_profile_avatar,
            remove_profile_avatar,
            provider_settings::load_provider_settings,
            provider_settings::save_provider_settings,
            provider_settings::fetch_provider_models,
            provider_settings::generation::generate_response,
            provider_settings::generation::cancel_generation
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Irio for Windows");
}
