use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{
    AppHandle, Emitter, Manager, State,
    menu::MenuBuilder,
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const TRAY_ID: &str = "irio-app-tray";

pub(crate) struct TrayVisibility(AtomicBool);

fn visibility_path(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(app.path().app_config_dir()?.join("tray-visible.json"))
}

pub(crate) fn initialize(app: &AppHandle) {
    let enabled = visibility_path(app)
        .ok()
        .and_then(|path| fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice::<bool>(&bytes).ok())
        .unwrap_or(true);
    let visible = match apply_visibility(app, enabled) {
        Ok(()) => enabled,
        Err(error) => {
            eprintln!("Failed to initialize the app tray: {error}");
            false
        }
    };
    app.manage(TrayVisibility(AtomicBool::new(visible)));
}

#[tauri::command]
pub(crate) fn tray_visibility(state: State<'_, TrayVisibility>) -> bool {
    state.0.load(Ordering::Relaxed)
}

#[tauri::command]
pub(crate) fn set_tray_visibility(
    app: AppHandle,
    state: State<'_, TrayVisibility>,
    visible: bool,
) -> Result<(), String> {
    let previous = state.0.load(Ordering::Relaxed);
    if previous == visible {
        return Ok(());
    }

    let path = visibility_path(&app).map_err(|error| error.to_string())?;
    let directory = path.parent().ok_or("Tray settings directory unavailable")?;
    fs::create_dir_all(directory).map_err(|error| error.to_string())?;

    apply_visibility(&app, visible)?;
    let bytes: &[u8] = if visible { b"true" } else { b"false" };
    if let Err(error) = super::write_profile_file(&path, bytes) {
        if let Err(rollback_error) = apply_visibility(&app, previous) {
            state.0.store(visible, Ordering::Relaxed);
            eprintln!("Failed to restore app tray visibility: {rollback_error}");
        }
        return Err(error);
    }

    state.0.store(visible, Ordering::Relaxed);
    Ok(())
}

fn apply_visibility(app: &AppHandle, visible: bool) -> Result<(), String> {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        return tray.set_visible(visible).map_err(|error| error.to_string());
    }
    if !visible {
        return Ok(());
    }

    let icon = tray_icon(app)?;
    let menu = MenuBuilder::new(app)
        .text("tray-open", "打开 Irio for Windows")
        .separator()
        .text("tray-new-chat", "新建对话")
        .separator()
        .text("tray-settings", "设置")
        .separator()
        .text("tray-quit", "退出")
        .build()
        .map_err(|error| error.to_string())?;
    #[cfg(windows)]
    if let Err(error) = compact_menu(&menu) {
        eprintln!("Failed to compact the app tray menu: {error}");
    }
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .tooltip(&app.package_info().name)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray-open" => show_main_window(app),
            "tray-new-chat" => {
                show_main_window(app);
                if let Err(error) = app.emit_to("main", "tray-new-chat", ()) {
                    eprintln!("Failed to start a new chat from the tray: {error}");
                }
            }
            "tray-settings" => {
                show_main_window(app);
                if let Err(error) = app.emit_to("main", "tray-open-settings", ()) {
                    eprintln!("Failed to open settings from the tray: {error}");
                }
            }
            "tray-quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)
        .map_err(|error| error.to_string())?;
    Ok(())
}

fn tray_icon(app: &AppHandle) -> Result<tauri::image::Image<'_>, String> {
    #[cfg(windows)]
    {
        use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSMICON};

        // Use the notification area's small icon size to avoid rescaling the window icon.
        let size = unsafe { GetSystemMetrics(SM_CXSMICON) };
        if size > 0 {
            match tauri::image::Image::from_app_icon_resource(size as u32) {
                Ok(icon) => return Ok(icon),
                Err(error) => eprintln!("Failed to load the small tray icon: {error}"),
            }
        }
    }

    app.default_window_icon()
        .cloned()
        .ok_or_else(|| "App icon unavailable".into())
}

#[cfg(windows)]
fn compact_menu(menu: &tauri::menu::Menu<tauri::Wry>) -> Result<(), String> {
    use tauri::menu::ContextMenu;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetMenuInfo, HMENU, MENUINFO, MIM_STYLE, MNS_NOCHECK, SetMenuInfo,
    };

    let handle = HMENU(menu.hpopupmenu().map_err(|error| error.to_string())? as _);
    let mut info = MENUINFO {
        cbSize: std::mem::size_of::<MENUINFO>() as u32,
        fMask: MIM_STYLE,
        ..Default::default()
    };
    // The menu is owned by Tauri and stays alive while we update its style.
    unsafe {
        GetMenuInfo(handle, &mut info).map_err(|error| error.to_string())?;
        info.dwStyle |= MNS_NOCHECK;
        SetMenuInfo(handle, &info).map_err(|error| error.to_string())?;
    }
    Ok(())
}

pub(crate) fn watch_main_window(window: &tauri::WebviewWindow) {
    let app = window.app_handle().clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            let background = app
                .try_state::<TrayVisibility>()
                .map(|state| state.0.load(Ordering::Relaxed))
                .unwrap_or(false);
            if background {
                api.prevent_close();
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
            }
        }
    });
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_minimized().unwrap_or(false) {
            let _ = window.unminimize();
        }
        let _ = window.show();
        let _ = window.set_focus();
    }
}
