use std::{sync::Mutex, time::Duration};
use tauri::{Manager, WebviewWindow, WindowEvent, async_runtime};
use windows::Win32::{
    Foundation::{HWND, RECT},
    System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance},
    UI::{
        Shell::{ITaskbarList3, TaskbarList},
        WindowsAndMessaging::{GetClientRect, IsIconic},
    },
};

pub fn watch(window: &WebviewWindow) {
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    let pending = Mutex::new(None::<async_runtime::JoinHandle<()>>);
    window.on_window_event(move |event| {
        if !matches!(
            event,
            WindowEvent::Resized(_)
                | WindowEvent::ScaleFactorChanged { .. }
                | WindowEvent::Destroyed
        ) {
            return;
        }
        let mut pending = pending.lock().unwrap();
        if let Some(previous) = pending.take() {
            previous.abort();
        }
        if matches!(event, WindowEvent::Destroyed) {
            return;
        }
        let app = app.clone();
        let label = label.clone();
        *pending = Some(async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(120)).await;
            let Some(window) = app.get_webview_window(&label) else {
                return;
            };
            let _ = app.run_on_main_thread(move || {
                if let Ok(hwnd) = window.hwnd() {
                    if let Err(error) = refresh(hwnd) {
                        eprintln!("failed to update window preview: {error}");
                    }
                }
            });
        }));
    });
}

fn refresh(hwnd: HWND) -> windows::core::Result<()> {
    // WebView2 initializes COM on this thread. Read the final physical client
    // bounds here so a queued resize cannot apply an obsolete size after a DPI change.
    unsafe {
        if IsIconic(hwnd).as_bool() {
            return Ok(());
        }
        let mut bounds = RECT::default();
        GetClientRect(hwnd, &mut bounds)?;
        if bounds.right <= 0 || bounds.bottom <= 0 {
            return Ok(());
        }
        let taskbar: ITaskbarList3 = CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)?;
        taskbar.HrInit()?;
        taskbar.SetThumbnailClip(hwnd, &bounds)
    }
}
