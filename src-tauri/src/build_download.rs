use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

const ARTIFACT_BASE: &str = "https://api.relithy.space/windows-build/artifacts";
const MAX_ARTIFACT_BYTES: u64 = 256 * 1024 * 1024;
const DOWNLOAD_EVENT: &str = "windows-build-download";
const UPDATE_DOWNLOAD_EVENT: &str = "windows-update-download";
const DOWNLOAD_TIMEOUT_SECS: u64 = 180;
const CANCELLED_MESSAGE: &str = "已取消下载";

#[derive(Default)]
pub(crate) struct DownloadController {
    running: AtomicBool,
    cancel: AtomicBool,
}

struct RunningGuard<'a>(&'a AtomicBool);

impl Drop for RunningGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadEvent {
    kind: &'static str,
    version: String,
    received: u64,
    total: Option<u64>,
    path: Option<String>,
    message: Option<String>,
}

fn emit_event(app: &AppHandle, event_name: &str, event: DownloadEvent) {
    let _ = app.emit(event_name, event);
}

fn valid_artifact_version(version: &str) -> bool {
    let bytes = version.as_bytes();
    if !(4..=64).contains(&bytes.len()) {
        return false;
    }
    if !bytes[0].is_ascii_digit() || !bytes[bytes.len() - 1].is_ascii_alphanumeric() {
        return false;
    }
    if version.contains("..") {
        return false;
    }
    bytes.iter().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-'))
}

fn artifact_file_name(version: &str) -> String {
    format!("Irio for Windows-{version}.msi")
}

fn artifact_url(version: &str) -> Option<reqwest::Url> {
    if !valid_artifact_version(version) {
        return None;
    }
    let mut url = reqwest::Url::parse(ARTIFACT_BASE).ok()?;
    url.path_segments_mut().ok()?.push(&artifact_file_name(version));
    if url.scheme() != "https" || url.host_str() != Some("api.relithy.space") {
        return None;
    }
    Some(url)
}

fn target_paths(app: &AppHandle, version: &str) -> Result<(PathBuf, PathBuf), String> {
    if !valid_artifact_version(version) {
        return Err("无效的版本号".to_owned());
    }
    let dir = app.path().download_dir().map_err(|_| "无法定位系统下载目录".to_owned())?;
    std::fs::create_dir_all(&dir).map_err(|error| format!("无法创建下载目录：{error}"))?;
    let final_path = dir.join(artifact_file_name(version));
    let part_path = dir.join(format!(".{}.part", artifact_file_name(version)));
    if final_path.parent() != Some(dir.as_path()) || part_path.parent() != Some(dir.as_path()) {
        return Err("下载路径校验失败".to_owned());
    }
    Ok((final_path, part_path))
}

pub(crate) fn is_installer_downloaded(app: &AppHandle, version: &str) -> bool {
    target_paths(app, version)
        .ok()
        .and_then(|(final_path, _)| std::fs::metadata(final_path).ok())
        .is_some_and(|meta| meta.is_file() && meta.len() > 0)
}

fn is_managed_installer_file(name: &str) -> bool {
    let Some(stem) = name.strip_prefix("Irio for Windows-").and_then(|s| s.strip_suffix(".msi")) else {
        return false;
    };
    stem.as_bytes().first().is_some_and(u8::is_ascii_digit)
        && stem.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'+'))
}

fn is_managed_part_file(name: &str) -> bool {
    let Some(stem) = name.strip_prefix(".Irio for Windows-").and_then(|s| s.strip_suffix(".part")) else {
        return false;
    };
    stem.as_bytes().first().is_some_and(u8::is_ascii_digit)
}

fn should_remove_installer(name: &str, keep_name: Option<&str>) -> bool {
    if keep_name == Some(name) {
        return false;
    }
    is_managed_installer_file(name) || is_managed_part_file(name)
}

pub(crate) fn cleanup_stale_installers(app: &AppHandle, keep_version: Option<&str>) {
    let Ok(dir) = app.path().download_dir() else { return };
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let keep_name = keep_version.map(artifact_file_name);
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else { continue };
        if !file_type.is_file() {
            continue;
        }
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if should_remove_installer(&name, keep_name.as_deref()) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

fn remove_quietly(path: &Path) {
    if path.exists() {
        let _ = std::fs::remove_file(path);
    }
}

async fn perform_download(
    app: &AppHandle,
    controller: &DownloadController,
    version: &str,
    event_name: &str,
) -> Result<String, String> {
    let url = artifact_url(version).ok_or_else(|| "无效的下载地址".to_owned())?;
    let (final_path, part_path) = target_paths(app, version)?;
    remove_quietly(&part_path);

    let client = reqwest::Client::builder()
        .user_agent("Irio-for-Windows")
        .timeout(Duration::from_secs(DOWNLOAD_TIMEOUT_SECS))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|error| format!("无法初始化下载：{error}"))?;

    let mut response = client
        .get(url)
        .header("Accept", "application/octet-stream")
        .send()
        .await
        .map_err(|error| format!("连接下载服务失败：{error}"))?;

    if !response.status().is_success() {
        return Err(format!("下载请求失败（HTTP {}）", response.status().as_u16()));
    }

    let total = response.content_length().filter(|value| *value > 0);
    if let Some(size) = total {
        if size > MAX_ARTIFACT_BYTES {
            return Err("安装包体积超出限制".to_owned());
        }
    }

    let mut file = std::fs::File::create(&part_path).map_err(|error| format!("无法写入下载目录：{error}"))?;
    let mut received: u64 = 0;
    let mut last_emit = Instant::now() - Duration::from_millis(500);

    loop {
        if controller.cancel.load(Ordering::SeqCst) {
            drop(file);
            remove_quietly(&part_path);
            emit_event(app, event_name, DownloadEvent {
                kind: "cancelled",
                version: version.to_owned(),
                received: 0,
                total,
                path: None,
                message: None,
            });
            return Err(CANCELLED_MESSAGE.to_owned());
        }

        let chunk = match response.chunk().await {
            Ok(chunk) => chunk,
            Err(error) => {
                drop(file);
                remove_quietly(&part_path);
                return Err(format!("下载中断：{error}"));
            }
        };
        let Some(bytes) = chunk else { break };
        received = received.saturating_add(bytes.len() as u64);
        if received > MAX_ARTIFACT_BYTES {
            drop(file);
            remove_quietly(&part_path);
            return Err("安装包体积超出限制".to_owned());
        }
        if let Err(error) = file.write_all(&bytes) {
            drop(file);
            remove_quietly(&part_path);
            return Err(format!("保存安装包失败：{error}"));
        }

        if last_emit.elapsed() >= Duration::from_millis(80) {
            last_emit = Instant::now();
            emit_event(app, event_name, DownloadEvent {
                kind: "progress",
                version: version.to_owned(),
                received,
                total,
                path: None,
                message: None,
            });
        }
    }

    if received == 0 {
        drop(file);
        remove_quietly(&part_path);
        return Err("下载文件为空".to_owned());
    }

    if let Err(error) = file.sync_all() {
        drop(file);
        remove_quietly(&part_path);
        return Err(format!("写入安装包失败：{error}"));
    }
    drop(file);

    if let Err(error) = std::fs::rename(&part_path, &final_path) {
        remove_quietly(&final_path);
        if let Err(retry_error) = std::fs::rename(&part_path, &final_path) {
            let _ = error;
            remove_quietly(&part_path);
            return Err(format!("完成安装包保存失败：{retry_error}"));
        }
    }

    let saved = final_path.to_string_lossy().into_owned();
    emit_event(app, event_name, DownloadEvent {
        kind: "done",
        version: version.to_owned(),
        received,
        total: total.or(Some(received)),
        path: Some(saved.clone()),
        message: None,
    });
    Ok(saved)
}

async fn run_download_command(
    app: AppHandle,
    controller: &DownloadController,
    version: String,
    event_name: &str,
) -> Result<String, String> {
    if !valid_artifact_version(&version) {
        return Err("无效的版本号".to_owned());
    }
    if is_installer_downloaded(&app, &version) {
        if let Ok((final_path, _)) = target_paths(&app, &version) {
            return Ok(final_path.to_string_lossy().into_owned());
        }
    }
    if controller.running.swap(true, Ordering::SeqCst) {
        return Err("已有下载任务正在进行".to_owned());
    }
    let _guard = RunningGuard(&controller.running);
    controller.cancel.store(false, Ordering::SeqCst);
    cleanup_stale_installers(&app, None);

    let result = perform_download(&app, controller, &version, event_name).await;
    if let Err(message) = &result {
        if message == CANCELLED_MESSAGE {
            return Err(message.clone());
        }
        emit_event(&app, event_name, DownloadEvent {
            kind: "error",
            version: version.clone(),
            received: 0,
            total: None,
            path: None,
            message: Some(message.clone()),
        });
    }
    result
}

#[tauri::command]
pub(crate) async fn download_windows_build(
    app: AppHandle,
    controller: tauri::State<'_, DownloadController>,
    version: String,
) -> Result<String, String> {
    run_download_command(app, &controller, version, DOWNLOAD_EVENT).await
}

#[tauri::command]
pub(crate) async fn download_windows_update(
    app: AppHandle,
    controller: tauri::State<'_, DownloadController>,
    version: String,
) -> Result<String, String> {
    run_download_command(app, &controller, version, UPDATE_DOWNLOAD_EVENT).await
}

#[tauri::command]
pub(crate) fn cancel_windows_build_download(controller: tauri::State<'_, DownloadController>) {
    controller.cancel.store(true, Ordering::SeqCst);
}

fn install_marker_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok().map(|dir| dir.join("pending-install-cleanup.json"))
}

fn write_install_marker(app: &AppHandle, version: &str) -> Result<(), String> {
    if !valid_artifact_version(version) {
        return Err("无效的版本号".to_owned());
    }
    let path = install_marker_path(app).ok_or_else(|| "无法定位应用数据目录".to_owned())?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let data = serde_json::json!({ "version": version }).to_string();
    std::fs::write(&path, data).map_err(|error| error.to_string())
}

fn install_marker_version(content: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(content).ok()?;
    let version = value.get("version")?.as_str()?;
    valid_artifact_version(version).then(|| version.to_owned())
}

pub(crate) fn cleanup_installers_after_update(app: &AppHandle) {
    let Some(path) = install_marker_path(app) else { return };
    let Ok(content) = std::fs::read_to_string(&path) else { return };
    let Some(marked_version) = install_marker_version(&content) else {
        let _ = std::fs::remove_file(&path);
        return;
    };
    let current_version = env!("CARGO_PKG_VERSION");
    if marked_version != current_version {
        return;
    }
    cleanup_stale_installers(app, Some(current_version));
    let _ = std::fs::remove_file(&path);
}

#[tauri::command]
pub(crate) fn install_windows_build(app: AppHandle, version: String) -> Result<(), String> {
    let (final_path, _) = target_paths(&app, &version)?;
    if !final_path.exists() {
        return Err("安装包尚未下载完成".to_owned());
    }
    let _ = write_install_marker(&app, &version);
    app.opener()
        .open_path(final_path.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|error| format!("无法启动安装程序：{error}"))
}

#[tauri::command]
pub(crate) fn reveal_windows_build(app: AppHandle, version: String) -> Result<(), String> {
    let (final_path, _) = target_paths(&app, &version)?;
    let dir = final_path.parent().ok_or_else(|| "无法定位下载目录".to_owned())?;
    app.opener()
        .open_path(dir.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|error| format!("无法打开下载目录：{error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_validation_blocks_traversal_and_invalid_chars() {
        assert!(valid_artifact_version("0.1.0-alpha.1-nightly.26122201"));
        assert!(valid_artifact_version("0.2.0"));
        assert!(!valid_artifact_version(""));
        assert!(!valid_artifact_version("../evil"));
        assert!(!valid_artifact_version("1.0..0"));
        assert!(!valid_artifact_version("1.0/evil"));
        assert!(!valid_artifact_version("1.0\\evil"));
        assert!(!valid_artifact_version("1.0?x=1"));
        assert!(!valid_artifact_version("1.0#frag"));
        assert!(!valid_artifact_version("-1.0"));
    }

    #[test]
    fn cleanup_only_removes_old_managed_installers_and_parts() {
        let keep = artifact_file_name("0.1.0");
        assert!(!should_remove_installer(&keep, Some(&keep)));
        assert!(should_remove_installer("Irio for Windows-0.1.0-beta.1.msi", Some(&keep)));
        assert!(should_remove_installer("Irio for Windows-0.1.0-alpha.1-nightly.26122301.msi", None));
        assert!(should_remove_installer(".Irio for Windows-0.1.0.msi.part", Some(&keep)));
        assert!(!should_remove_installer("other.msi", None));
        assert!(!should_remove_installer("Irio for Windows-notes.txt", None));
        assert!(!should_remove_installer("Irio for Windows-.msi", None));
        assert!(!should_remove_installer("Irio for Windows-evil/path.msi", None));
        assert!(!should_remove_installer(".other.part", None));
    }

    #[test]
    fn install_marker_version_parses_only_valid_semver_strings() {
        assert_eq!(install_marker_version(r#"{"version":"0.1.0-beta.1"}"#).as_deref(), Some("0.1.0-beta.1"));
        assert_eq!(install_marker_version(r#"{"version":"../evil"}"#), None);
        assert_eq!(install_marker_version(r#"{"other":1}"#), None);
        assert_eq!(install_marker_version("not json"), None);
    }

    #[test]
    fn artifact_url_matches_public_api_route() {
        let url = artifact_url("0.1.0-alpha.1-nightly.26122201").unwrap();
        assert_eq!(
            url.as_str(),
            "https://api.relithy.space/windows-build/artifacts/Irio%20for%20Windows-0.1.0-alpha.1-nightly.26122201.msi"
        );
        assert_eq!(url.host_str(), Some("api.relithy.space"));
        assert!(artifact_url("../x").is_none());
    }
}
