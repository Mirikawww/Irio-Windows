#[tauri::command]
fn desktop_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![desktop_version])
        .run(tauri::generate_context!())
        .expect("failed to start Irio Windows");
}
