use std::cmp::Ordering;
use futures_util::future::join_all;
use serde::{Deserialize, Serialize};

const SITE_ORIGIN: &str = "https://irio.relithy.space";
const WINDOWS_NOTES_PATH: &str = "/releases/changelog/windows/";
const STATUS_URL: &str = "https://api.relithy.space/windows-build/api/status";
const RAW_NOTES_ROOT: &str = "https://api.relithy.space/windows-build/notes";
const WHATS_NEW_NOTES_ROOT: &str = "https://api.relithy.space/windows-build/notes";
const MAX_PAGE_BYTES: usize = 2 * 1024 * 1024;
const MAX_NOTES_BYTES: usize = 512 * 1024;
const MAX_WHATS_NEW_BYTES: usize = 512 * 1024;
const SUPPORTED_PREVIEWS: [&str; 3] = ["conversation", "providers", "markdown"];

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReleaseNotesEntry {
    pub version: String,
    pub notes: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LocalizedText {
    pub zh: String,
    pub en: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReleaseFeatureResource {
    pub id: String,
    pub title: LocalizedText,
    pub description: LocalizedText,
    pub preview: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReleaseActivityRange {
    pub from_commit: String,
    pub to_commit: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WhatsNewRelease {
    pub version: String,
    #[serde(default)]
    pub activity: Option<ReleaseActivityRange>,
    #[serde(default)]
    pub features: Vec<ReleaseFeatureResource>,
}

#[derive(Deserialize)]
struct StatusPayload {
    #[serde(default)]
    history: Vec<StatusEntry>,
}

#[derive(Deserialize)]
struct StatusEntry {
    status: Option<String>,
    version: Option<String>,
    notes_url: Option<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WindowsBuildStatus {
    pub status: String,
    pub phase: String,
    pub progress: u8,
    pub version: Option<String>,
}

#[derive(Debug, PartialEq, Eq)]
struct ParsedVersion {
    core: [String; 3],
    prerelease: Option<Vec<String>>,
}

fn valid_sha(value: &str) -> bool {
    value.len() == 40 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn valid_identifier(value: &str) -> bool {
    !value.is_empty() && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
}

fn valid_numeric(value: &str) -> bool {
    !value.is_empty()
        && value.bytes().all(|byte| byte.is_ascii_digit())
        && (value == "0" || !value.starts_with('0'))
}

fn parse_version(value: &str) -> Option<ParsedVersion> {
    let (without_build, build) = match value.split_once('+') {
        Some((main, build)) => (main, Some(build)),
        None => (value, None),
    };
    if let Some(build) = build {
        if build.is_empty() || !build.split('.').all(valid_identifier) {
            return None;
        }
    }
    let (core, prerelease) = match without_build.split_once('-') {
        Some((core, prerelease)) => (core, Some(prerelease)),
        None => (without_build, None),
    };
    let parts = core.split('.').collect::<Vec<_>>();
    if parts.len() != 3 || parts.iter().any(|part| !valid_numeric(part)) {
        return None;
    }
    let prerelease = match prerelease {
        Some(value) => {
            let identifiers = value.split('.').collect::<Vec<_>>();
            if identifiers.is_empty() || identifiers.iter().any(|part| !valid_identifier(part)) {
                return None;
            }
            Some(identifiers.into_iter().map(str::to_owned).collect())
        }
        None => None,
    };
    Some(ParsedVersion {
        core: [parts[0].to_owned(), parts[1].to_owned(), parts[2].to_owned()],
        prerelease,
    })
}

fn compare_numeric(first: &str, second: &str) -> Ordering {
    let first = first.trim_start_matches('0');
    let second = second.trim_start_matches('0');
    first.len().cmp(&second.len()).then_with(|| first.cmp(second))
}

fn compare_identifiers(first: &str, second: &str) -> Ordering {
    let first_numeric = first.bytes().all(|byte| byte.is_ascii_digit());
    let second_numeric = second.bytes().all(|byte| byte.is_ascii_digit());
    match (first_numeric, second_numeric) {
        (true, true) => compare_numeric(first, second),
        (true, false) => Ordering::Less,
        (false, true) => Ordering::Greater,
        (false, false) => first.cmp(second),
    }
}

pub(crate) fn compare_versions(first: &str, second: &str) -> Option<Ordering> {
    let first = parse_version(first)?;
    let second = parse_version(second)?;
    for index in 0..3 {
        let order = compare_numeric(&first.core[index], &second.core[index]);
        if order != Ordering::Equal {
            return Some(order);
        }
    }
    match (&first.prerelease, &second.prerelease) {
        (None, None) => Some(Ordering::Equal),
        (None, Some(_)) => Some(Ordering::Greater),
        (Some(_), None) => Some(Ordering::Less),
        (Some(first), Some(second)) => {
            for (left, right) in first.iter().zip(second) {
                let order = compare_identifiers(left, right);
                if order != Ordering::Equal {
                    return Some(order);
                }
            }
            Some(first.len().cmp(&second.len()))
        }
    }
}

fn release_note_slug(version: &str) -> Option<String> {
    parse_version(version)?;
    let mut stem = String::new();
    let mut separator = false;
    for character in version.to_ascii_lowercase().chars() {
        if character.is_ascii_alphanumeric() {
            if separator && !stem.is_empty() {
                stem.push('-');
            }
            separator = false;
            stem.push(character);
        } else {
            separator = true;
        }
    }
    let slug = format!("irio-for-windows-{stem}");
    (slug.len() <= 90).then_some(slug)
}

fn release_note_page_url(version: &str) -> Option<String> {
    Some(format!("{SITE_ORIGIN}{WINDOWS_NOTES_PATH}{}/", release_note_slug(version)?))
}

fn raw_notes_url(version: &str) -> Option<String> {
    parse_version(version)?;
    if !version.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'+')) {
        return None;
    }
    Some(format!("{RAW_NOTES_ROOT}/{version}.md"))
}

fn trusted_notes_url(value: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(value) else { return false; };
    url.scheme() == "https" && url.host_str() == Some("irio.relithy.space") && url.port().is_none()
        && url.path().starts_with(WINDOWS_NOTES_PATH) && url.path().len() > WINDOWS_NOTES_PATH.len()
}

fn strip_leading_title(text: &str) -> String {
    let normalized = text.trim_start_matches('﻿').replace("\r\n", "\n").replace('\r', "\n");
    let mut lines = normalized.trim().lines();
    let first = lines.next().unwrap_or_default().trim();
    if first.starts_with("# ") {
        lines.collect::<Vec<_>>().join("\n").trim().to_owned()
    } else {
        normalized.trim().to_owned()
    }
}

async fn fetch_text(client: &reqwest::Client, url: &str, accept: &str, limit: usize) -> Option<String> {
    let response = client.get(url).header("Accept", accept).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let bytes = response.bytes().await.ok()?;
    if bytes.len() > limit {
        return None;
    }
    String::from_utf8(bytes.to_vec()).ok()
}

async fn fetch_page_notes(client: &reqwest::Client, url: &str) -> Option<String> {
    let html = fetch_text(client, url, "text/html", MAX_PAGE_BYTES).await?;
    let markdown = extract_article_markdown(&html)?;
    (!markdown.trim().is_empty()).then_some(markdown)
}

async fn fetch_raw_notes(client: &reqwest::Client, version: &str) -> Option<String> {
    let url = raw_notes_url(version)?;
    let markdown = strip_leading_title(&fetch_text(client, &url, "text/markdown", MAX_NOTES_BYTES).await?);
    (!markdown.is_empty() && markdown.len() <= MAX_NOTES_BYTES).then_some(markdown)
}

fn version_in_range(version: &str, previous: &str, current: &str) -> bool {
    compare_versions(version, previous) == Some(Ordering::Greater)
        && compare_versions(version, current) != Some(Ordering::Greater)
        && compare_versions(version, current).is_some()
}

fn whats_new_url(version: &str) -> Option<String> {
    parse_version(version)?;
    if !version.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'+')) {
        return None;
    }
    Some(format!("{WHATS_NEW_NOTES_ROOT}/{version}.json"))
}

fn parse_whats_new_release(body: &str, version: &str) -> Result<WhatsNewRelease, String> {
    let payload: serde_json::Value = serde_json::from_str(body).map_err(|_| "Invalid What's New response".to_owned())?;
    let candidate = match payload {
        serde_json::Value::Array(items) => items.into_iter().find(|item| item.get("version").and_then(serde_json::Value::as_str) == Some(version)).ok_or_else(|| "What's New release is missing".to_owned())?,
        value @ serde_json::Value::Object(_) => value,
        _ => return Err("Invalid What's New response".to_owned()),
    };
    let release: WhatsNewRelease = serde_json::from_value(candidate).map_err(|_| "Invalid What's New release".to_owned())?;
    if release.version != version || release.features.len() > 32 {
        return Err("What's New release does not match the installed version".to_owned());
    }
    let mut ids = std::collections::HashSet::new();
    for feature in &release.features {
        if feature.id.trim().is_empty() || feature.id.chars().count() > 64 || !ids.insert(feature.id.as_str()) {
            return Err("Invalid What's New feature identifier".to_owned());
        }
        if !SUPPORTED_PREVIEWS.contains(&feature.preview.as_str()) {
            return Err("Unsupported What's New preview".to_owned());
        }
        for value in [&feature.title.zh, &feature.title.en, &feature.description.zh, &feature.description.en] {
            if value.trim().is_empty() || value.chars().count() > 4000 {
                return Err("Invalid What's New feature text".to_owned());
            }
        }
    }
    if let Some(activity) = &release.activity {
        if !valid_sha(&activity.from_commit) || !valid_sha(&activity.to_commit) || activity.from_commit == activity.to_commit {
            return Err("Invalid What's New activity range".to_owned());
        }
    }
    Ok(release)
}

#[tauri::command]
pub(crate) async fn fetch_whats_new_release(version: String) -> Result<WhatsNewRelease, String> {
    let url = whats_new_url(&version).ok_or_else(|| "Invalid release version".to_owned())?;
    let client = reqwest::Client::builder()
        .user_agent("Irio-for-Windows")
        .timeout(std::time::Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Unable to initialize What's New service".to_owned())?;
    let body = fetch_text(&client, &url, "application/json", MAX_WHATS_NEW_BYTES).await
        .ok_or_else(|| "Unable to load What's New details from relithy.space".to_owned())?;
    parse_whats_new_release(&body, &version)
}

fn parse_windows_build_status(body: &str) -> Result<Option<WindowsBuildStatus>, String> {
    let payload: serde_json::Value = serde_json::from_str(body).map_err(|_| "Invalid build status response".to_owned())?;
    let build = match payload.get("build") {
        None | Some(serde_json::Value::Null) => return Ok(None),
        Some(serde_json::Value::Object(build)) => build,
        _ => return Err("Invalid build status response".to_owned()),
    };
    let status = build.get("status").and_then(serde_json::Value::as_str).unwrap_or("queued");
    if !matches!(status, "queued" | "running" | "success" | "failure" | "cancelled") {
        return Err("Invalid build status".to_owned());
    }
    let progress = build.get("progress").and_then(serde_json::Value::as_u64).unwrap_or(0).min(100) as u8;
    let phase = build.get("phase").and_then(serde_json::Value::as_str).unwrap_or_default().trim();
    let phase: String = phase.chars().take(240).collect();
    let version = build.get("version").and_then(serde_json::Value::as_str).filter(|value| parse_version(value).is_some()).map(str::to_owned);
    Ok(Some(WindowsBuildStatus { status: status.to_owned(), phase, progress, version }))
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WindowsUpdateCheck {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub building_version: Option<String>,
    pub downloaded: bool,
}

fn valid_update_version(value: &serde_json::Value) -> Option<String> {
    value.as_str().filter(|version| parse_version(version).is_some()).map(str::to_owned)
}

fn parse_windows_update_check(body: &str, current_version: &str) -> Result<WindowsUpdateCheck, String> {
    let payload: serde_json::Value = serde_json::from_str(body).map_err(|_| "Invalid build status response".to_owned())?;
    let latest_version = payload.get("latest")
        .and_then(|latest| latest.get("version"))
        .and_then(valid_update_version)
        .or_else(|| {
            payload.get("history")?.as_array()?.iter()
                .filter(|entry| entry.get("status").and_then(serde_json::Value::as_str) == Some("success"))
                .filter_map(|entry| entry.get("version").and_then(valid_update_version))
                .max_by(|first, second| compare_versions(first, second).unwrap_or(Ordering::Equal))
        })
        ;

    let Some(latest_version) = latest_version else {
        return Ok(WindowsUpdateCheck {
            current_version: current_version.to_owned(),
            latest_version: None,
            update_available: false,
            building_version: None,
            downloaded: false,
        });
    };

    let building_version = payload.get("build").and_then(|build| {
        let status = build.get("status").and_then(serde_json::Value::as_str)?;
        if !matches!(status, "queued" | "running") {
            return None;
        }
        let version = build.get("version").and_then(valid_update_version)?;
        (compare_versions(&version, current_version) == Some(Ordering::Greater)
            && compare_versions(&version, &latest_version) == Some(Ordering::Greater)).then_some(version)
    });

    Ok(WindowsUpdateCheck {
        update_available: compare_versions(&latest_version, current_version) == Some(Ordering::Greater),
        current_version: current_version.to_owned(),
        latest_version: Some(latest_version),
        building_version,
        downloaded: false,
    })
}

#[tauri::command]
pub(crate) async fn check_windows_update(app: tauri::AppHandle, current_version: Option<String>, channel: Option<String>) -> Result<WindowsUpdateCheck, String> {
    let channel = channel.as_deref().unwrap_or("nightly");
    if !matches!(channel, "nightly" | "release" | "prerelease") {
        return Err("Unknown update channel".to_owned());
    }
    let current_version = current_version
        .filter(|value| parse_version(value).is_some())
        .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_owned());
    let client = reqwest::Client::builder()
        .user_agent("Irio-for-Windows")
        .timeout(std::time::Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Unable to initialize build status service".to_owned())?;
    let status_url = format!("{STATUS_URL}?channel={channel}");
    let body = fetch_text(&client, &status_url, "application/json", MAX_PAGE_BYTES).await
        .ok_or_else(|| "Unable to check for updates from relithy.space".to_owned())?;
    let mut check = parse_windows_update_check(&body, &current_version)?;
    check.downloaded = check.update_available
        && check.latest_version.as_deref().is_some_and(|version| crate::build_download::is_installer_downloaded(&app, version));
    Ok(check)
}

#[tauri::command]
pub(crate) async fn fetch_windows_build_status(channel: Option<String>) -> Result<Option<WindowsBuildStatus>, String> {
    let channel = channel.as_deref().unwrap_or("nightly");
    if !matches!(channel, "nightly" | "release" | "prerelease") {
        return Err("Unknown update channel".to_owned());
    }
    let client = reqwest::Client::builder()
        .user_agent("Irio-for-Windows")
        .timeout(std::time::Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Unable to initialize build status service".to_owned())?;
    let status_url = format!("{STATUS_URL}?channel={channel}");
    let body = fetch_text(&client, &status_url, "application/json", MAX_PAGE_BYTES).await
        .ok_or_else(|| "Unable to load build status from relithy.space".to_owned())?;
    parse_windows_build_status(&body)
}

async fn fetch_current_status(client: &reqwest::Client) -> Vec<StatusEntry> {
    let Some(body) = fetch_text(client, STATUS_URL, "application/json", MAX_PAGE_BYTES).await else {
        return Vec::new();
    };
    serde_json::from_str::<StatusPayload>(&body).map(|payload| payload.history).unwrap_or_default()
}

fn collect_versions(
    previous: Option<&str>,
    current: &str,
    manifest_versions: &[String],
    status: &[StatusEntry],
) -> Vec<(String, Option<String>)> {
    let mut targets: std::collections::BTreeMap<String, Option<String>> = std::collections::BTreeMap::new();
    targets.insert(current.to_owned(), None);
    if let Some(previous) = previous {
        if compare_versions(current, previous) == Some(Ordering::Greater) {
            for version in manifest_versions {
                if version_in_range(version, previous, current) {
                    targets.entry(version.clone()).or_insert(None);
                }
            }
            for entry in status {
                if entry.status.as_deref() != Some("success") {
                    continue;
                }
                let Some(version) = entry.version.as_deref() else { continue; };
                if !version_in_range(version, previous, current) {
                    continue;
                }
                let note = targets.entry(version.to_owned()).or_insert(None);
                if note.is_none() {
                    if let Some(url) = entry.notes_url.as_deref().filter(|url| trusted_notes_url(url)) {
                        *note = Some(url.to_owned());
                    }
                }
            }
        }
    }
    let mut versions = targets.into_iter().collect::<Vec<_>>();
    versions.sort_by(|(first, _), (second, _)| {
        compare_versions(second, first).unwrap_or(Ordering::Equal)
    });
    versions
}

#[tauri::command]
pub(crate) async fn fetch_release_notes(
    previous_version: Option<String>,
    current_version: String,
    manifest_versions: Vec<String>,
) -> Result<Vec<ReleaseNotesEntry>, String> {
    parse_version(&current_version).ok_or_else(|| "Invalid release version".to_owned())?;
    let client = reqwest::Client::builder()
        .user_agent("Irio-for-Windows")
        .timeout(std::time::Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Unable to initialize release notes service".to_owned())?;
    let status = if previous_version.as_deref().is_some() {
        fetch_current_status(&client).await
    } else {
        Vec::new()
    };
    let targets = collect_versions(previous_version.as_deref(), &current_version, &manifest_versions, &status);
    let entries = join_all(targets.into_iter().map(|(version, notes_url)| {
        let client = client.clone();
        async move {
            let page_url = notes_url
                .filter(|url| trusted_notes_url(url))
                .or_else(|| release_note_page_url(&version));
            let notes = match page_url.as_deref() {
                Some(url) => fetch_page_notes(&client, url).await,
                None => None,
            };
            let notes = match notes {
                Some(notes) => Some(notes),
                None => fetch_raw_notes(&client, &version).await,
            };
            ReleaseNotesEntry { version, notes }
        }
    }))
    .await;
    if entries.iter().find(|entry| entry.version == current_version).map_or(true, |entry| entry.notes.is_none()) {
        return Err("Unable to load release notes from relithy.space".into());
    }
    Ok(entries)
}

fn extract_article_markdown(html: &str) -> Option<String> {
    let marker = html.find("sl-markdown-content")?;
    let content_start = html[marker..].find('>')? + marker + 1;
    let mut position = content_start;
    let mut depth = 1usize;
    let bytes = html.as_bytes();
    while position < html.len() {
        let Some(offset) = html[position..].find('<') else { break; };
        let index = position + offset;
        if html[index..].starts_with("<div") {
            let next = bytes.get(index + 4).copied().unwrap_or(0);
            if next.is_ascii_whitespace() || next == b'>' {
                depth += 1;
            }
        } else if html[index..].starts_with("</div") {
            depth = depth.saturating_sub(1);
            if depth == 0 {
                let fragment = &html[content_start..index];
                let markdown = fragment_to_markdown(fragment);
                return (!markdown.is_empty()).then_some(markdown);
            }
        }
        let tag_end = html[index..].find('>')? + index + 1;
        position = tag_end;
    }
    None
}

#[derive(Debug)]
enum HtmlNode {
    Text(String),
    Element { tag: String, attributes: Vec<(String, String)>, children: Vec<HtmlNode> },
}

struct HtmlCursor<'a> {
    input: &'a str,
    position: usize,
}

impl<'a> HtmlCursor<'a> {
    fn new(input: &'a str) -> Self { Self { input, position: 0 } }

    fn remaining(&self) -> &'a str { &self.input[self.position..] }

    fn find_tag_end(&self, start: usize) -> Option<usize> {
        let bytes = self.input.as_bytes();
        let mut quote: Option<u8> = None;
        let mut index = start;
        while index < bytes.len() {
            let byte = bytes[index];
            match quote {
                Some(current) if byte == current => quote = None,
                Some(_) => {}
                None if byte == b'"' || byte == b'\'' => quote = Some(byte),
                None if byte == b'>' => return Some(index),
                _ => {}
            }
            index += 1;
        }
        None
    }

    fn skip_raw_element(&mut self, tag: &str) {
        let close = format!("</{tag}");
        let lowered = self.input[self.position..].to_ascii_lowercase();
        if let Some(offset) = lowered.find(&close) {
            let close_start = self.position + offset;
            if let Some(end) = self.input[close_start..].find('>') {
                self.position = close_start + end + 1;
                return;
            }
        }
        self.position = self.input.len();
    }

    fn parse_nodes(&mut self, parent: Option<&str>) -> Vec<HtmlNode> {
        let mut nodes = Vec::new();
        while self.position < self.input.len() {
            let rest = self.remaining();
            if rest.starts_with("</") {
                let Some(end) = rest.find('>') else { self.position = self.input.len(); break; };
                let name = rest[2..end].trim().split_whitespace().next().unwrap_or_default().to_ascii_lowercase();
                self.position += end + 1;
                if parent == Some(name.as_str()) {
                    return nodes;
                }
                continue;
            }
            if rest.starts_with("<!--") {
                if let Some(end) = rest.find("-->") {
                    self.position += end + 3;
                } else {
                    self.position = self.input.len();
                }
                continue;
            }
            if rest.starts_with("<!") || rest.starts_with("<?") {
                if let Some(end) = rest.find('>') {
                    self.position += end + 1;
                } else {
                    self.position = self.input.len();
                }
                continue;
            }
            if rest.starts_with('<') {
                let start = self.position;
                let Some(end) = self.find_tag_end(start + 1) else {
                    self.position = self.input.len();
                    break;
                };
                let raw = &self.input[start + 1..end];
                self.position = end + 1;
                let trimmed = raw.trim();
                if trimmed.is_empty() || trimmed.starts_with('!') {
                    continue;
                }
                let self_closing = trimmed.ends_with('/');
                let without_slash = trimmed.strip_suffix('/').unwrap_or(trimmed).trim();
                let mut parts = without_slash.splitn(2, char::is_whitespace);
                let tag = parts.next().unwrap_or_default().to_ascii_lowercase();
                if tag.is_empty() {
                    continue;
                }
                let attributes = parse_attributes(parts.next().unwrap_or_default());
                let void = matches!(tag.as_str(), "br" | "hr" | "img" | "input" | "meta" | "link" | "source" | "wbr" | "area" | "base" | "col" | "embed" | "param" | "track");
                if matches!(tag.as_str(), "script" | "style" | "svg") {
                    if !self_closing {
                        self.skip_raw_element(&tag);
                    }
                    continue;
                }
                if void || self_closing {
                    nodes.push(HtmlNode::Element { tag, attributes, children: Vec::new() });
                    continue;
                }
                let children = self.parse_nodes(Some(&tag));
                nodes.push(HtmlNode::Element { tag, attributes, children });
                continue;
            }
            let end = rest.find('<').map(|offset| self.position + offset).unwrap_or(self.input.len());
            let text = decode_entities(&self.input[self.position..end]);
            if !text.is_empty() {
                nodes.push(HtmlNode::Text(text));
            }
            self.position = end;
        }
        nodes
    }
}

fn parse_attributes(raw: &str) -> Vec<(String, String)> {
    let mut attributes = Vec::new();
    let bytes = raw.as_bytes();
    let mut index = 0usize;
    while index < bytes.len() {
        while index < bytes.len() && bytes[index].is_ascii_whitespace() {
            index += 1;
        }
        if index >= bytes.len() {
            break;
        }
        let name_start = index;
        while index < bytes.len() && !bytes[index].is_ascii_whitespace() && bytes[index] != b'=' {
            index += 1;
        }
        let name = raw[name_start..index].to_ascii_lowercase();
        while index < bytes.len() && bytes[index].is_ascii_whitespace() {
            index += 1;
        }
        let mut value = String::new();
        if index < bytes.len() && bytes[index] == b'=' {
            index += 1;
            while index < bytes.len() && bytes[index].is_ascii_whitespace() {
                index += 1;
            }
            if index < bytes.len() && (bytes[index] == b'"' || bytes[index] == b'\'') {
                let quote = bytes[index];
                index += 1;
                let value_start = index;
                while index < bytes.len() && bytes[index] != quote {
                    index += 1;
                }
                value = decode_entities(&raw[value_start..index.min(raw.len())]);
                if index < bytes.len() {
                    index += 1;
                }
            } else {
                let value_start = index;
                while index < bytes.len() && !bytes[index].is_ascii_whitespace() {
                    index += 1;
                }
                value = decode_entities(&raw[value_start..index]);
            }
        }
        if !name.is_empty() {
            attributes.push((name, value));
        }
    }
    attributes
}

fn decode_entities(value: &str) -> String {
    let mut output = String::with_capacity(value.len());
    let bytes = value.as_bytes();
    let mut index = 0usize;
    while index < bytes.len() {
        if bytes[index] != b'&' {
            let next = value[index..].chars().next().unwrap();
            output.push(next);
            index += next.len_utf8();
            continue;
        }
        let Some(relative_end) = value[index..].find(';') else {
            output.push('&');
            index += 1;
            continue;
        };
        if relative_end > 12 {
            output.push('&');
            index += 1;
            continue;
        }
        let entity = &value[index + 1..index + relative_end];
        let decoded = match entity {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            "hellip" => Some('…'),
            "mdash" => Some('—'),
            "ndash" => Some('–'),
            _ if entity.starts_with("#x") || entity.starts_with("#X") => u32::from_str_radix(&entity[2..], 16).ok().and_then(char::from_u32),
            _ if entity.starts_with('#') => entity[1..].parse::<u32>().ok().and_then(char::from_u32),
            _ => None,
        };
        if let Some(character) = decoded {
            output.push(character);
            index += relative_end + 1;
        } else {
            output.push('&');
            index += 1;
        }
    }
    output
}

fn fragment_to_markdown(fragment: &str) -> String {
    let mut cursor = HtmlCursor::new(fragment);
    let nodes = cursor.parse_nodes(None);
    let rendered = render_nodes(&nodes, &RenderContext::default());
    normalize_markdown(&rendered)
}

#[derive(Default)]
struct RenderContext {
    ordered: bool,
    list_index: Option<usize>,
}

fn normalize_inline(value: &str) -> String {
    let mut output = String::new();
    let mut pending_space = false;
    for character in value.chars() {
        if character.is_whitespace() {
            pending_space = !output.is_empty();
        } else {
            if pending_space {
                output.push(' ');
                pending_space = false;
            }
            output.push(character);
        }
    }
    if pending_space {
        output.push(' ');
    }
    output
}

fn element_classes(attributes: &[(String, String)]) -> &str {
    attributes.iter().find(|(name, _)| name == "class").map(|(_, value)| value.as_str()).unwrap_or_default()
}

fn attribute_value<'a>(attributes: &'a [(String, String)], name: &str) -> &'a str {
    attributes.iter().find(|(key, _)| key == name).map(|(_, value)| value.as_str()).unwrap_or_default()
}

fn plain_text(nodes: &[HtmlNode]) -> String {
    let mut output = String::new();
    for node in nodes {
        match node {
            HtmlNode::Text(text) => output.push_str(text),
            HtmlNode::Element { tag, attributes, children } => {
                if matches!(tag.as_str(), "script" | "style" | "svg") || element_classes(attributes).split_whitespace().any(|class| class == "sl-anchor-link") {
                    continue;
                }
                if tag == "br" {
                    output.push('\n');
                } else {
                    output.push_str(&plain_text(children));
                }
            }
        }
    }
    output
}

fn render_nodes(nodes: &[HtmlNode], context: &RenderContext) -> String {
    nodes.iter().map(|node| render_node(node, context)).collect::<String>()
}

fn render_node(node: &HtmlNode, context: &RenderContext) -> String {
    match node {
        HtmlNode::Text(text) => normalize_inline(text),
        HtmlNode::Element { tag, attributes, children } => {
            let classes = element_classes(attributes);
            if tag == "script" || tag == "style" || tag == "svg" || tag == "button" || tag == "nav" || tag == "footer"
                || classes.split_whitespace().any(|class| matches!(class, "sl-anchor-link" | "sr-only"))
            {
                return String::new();
            }
            if let Some(level) = match tag.as_str() {
                "h1" => Some(1),
                "h2" => Some(2),
                "h3" => Some(3),
                "h4" => Some(4),
                "h5" => Some(5),
                "h6" => Some(6),
                _ => None,
            } {
                let content = render_nodes(children, context).trim().to_owned();
                return format!("\n\n{} {}\n\n", "#".repeat(level), content);
            }
            match tag.as_str() {
                "p" => return format!("\n\n{}\n\n", render_nodes(children, context).trim()),
                "br" => return "\n".to_owned(),
                "hr" => return "\n\n---\n\n".to_owned(),
                "strong" | "b" => return format!("**{}**", render_nodes(children, context)),
                "em" | "i" => return format!("*{}*", render_nodes(children, context)),
                "del" | "s" => return format!("~~{}~~", render_nodes(children, context)),
                "code" => {
                    let text = plain_text(children);
                    let fence = "`".repeat(1 + text.matches('`').map(|value| value.len()).max().unwrap_or(0));
                    let padding = if text.starts_with('`') || text.ends_with('`') || text.starts_with(' ') || text.ends_with(' ') { " " } else { "" };
                    return format!("{fence}{padding}{text}{padding}{fence}");
                }
                "pre" => {
                    let raw_text = plain_text(children);
                    let text = raw_text.trim_end_matches('\n');
                    let fence = "`".repeat(3usize.max(text.split('\n').map(|line| line.matches("```").count()).max().unwrap_or(0) + 2));
                    let language = children.iter().find_map(|child| match child {
                        HtmlNode::Element { tag, attributes, .. } if tag == "code" => attribute_value(attributes, "class").split_whitespace()
                            .find_map(|class| class.strip_prefix("language-")),
                        _ => None,
                    }).unwrap_or_default();
                    return format!("\n\n{fence}{language}\n{text}\n{fence}\n\n");
                }
                "a" => {
                    let label = render_nodes(children, context).trim().to_owned();
                    let href = attribute_value(attributes, "href");
                    if href.starts_with("https://") || href.starts_with("http://") {
                        let safe_href = href.replace('(', "%28").replace(')', "%29");
                        return format!("[{label}]({safe_href})");
                    }
                    return label;
                }
                "img" => {
                    let alt = attribute_value(attributes, "alt");
                    let src = attribute_value(attributes, "src");
                    if src.starts_with("https://") || src.starts_with("http://") {
                        return format!("![{alt}]({src})");
                    }
                    return alt.to_owned();
                }
                "ul" | "ol" => {
                    let ordered = tag == "ol";
                    let mut output = String::from("\n\n");
                    let mut index = 1usize;
                    for child in children {
                        let HtmlNode::Element { tag, attributes: _, children: item_children } = child else { continue; };
                        if tag != "li" {
                            continue;
                        }
                        let body = render_nodes(item_children, &RenderContext { ordered, list_index: Some(index) }).trim().to_owned();
                        let prefix = if ordered { format!("{index}. ") } else { "- ".to_owned() };
                        let mut lines = body.lines();
                        if let Some(first) = lines.next() {
                            output.push_str(&prefix);
                            output.push_str(first.trim());
                            output.push('\n');
                        }
                        for line in lines {
                            output.push_str("  ");
                            output.push_str(line.trim());
                            output.push('\n');
                        }
                        index += 1;
                    }
                    output.push('\n');
                    return output;
                }
                "li" => {
                    let body = render_nodes(children, context).trim().to_owned();
                    if let Some(index) = context.list_index {
                        let prefix = if context.ordered { format!("{index}. ") } else { "- ".to_owned() };
                        return format!("{prefix}{body}");
                    }
                    return format!("- {body}");
                }
                "blockquote" => {
                    let body = render_nodes(children, context);
                    let quoted = body.trim().lines().map(|line| format!("> {line}")).collect::<Vec<_>>().join("\n");
                    return format!("\n\n{quoted}\n\n");
                }
                "div" | "section" | "article" | "main" | "span" | "figure" | "figcaption" | "details" | "summary" | "table" | "thead" | "tbody" | "tr" | "td" | "th" => {
                    return render_nodes(children, context);
                }
                _ => return render_nodes(children, context),
            }
        }
    }
}

fn normalize_markdown(value: &str) -> String {
    let normalized = value.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines: Vec<String> = Vec::new();
    let mut blank = 0usize;
    for line in normalized.lines() {
        let trimmed = line.trim_end();
        if trimmed.trim().is_empty() {
            blank += 1;
            if blank <= 2 {
                lines.push(String::new());
            }
        } else {
            blank = 0;
            lines.push(trimmed.to_owned());
        }
    }
    while lines.last().is_some_and(|line| line.is_empty()) {
        lines.pop();
    }
    lines.join("\n").trim().to_owned() + if lines.is_empty() { "" } else { "\n" }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions_including_nightly_sequences() {
        assert_eq!(compare_versions("0.1.0-alpha.1-nightly.26122003", "0.1.0-alpha.1-nightly.26122004"), Some(Ordering::Less));
        assert_eq!(compare_versions("0.1.0-alpha.10", "0.1.0-alpha.2"), Some(Ordering::Greater));
        assert_eq!(compare_versions("1.0.0", "1.0.0-rc.1"), Some(Ordering::Greater));
        assert_eq!(compare_versions("1.0.0+build.1", "1.0.0+build.2"), Some(Ordering::Equal));
        assert_eq!(compare_versions("invalid", "1.0.0"), None);
    }

    #[test]
    fn collects_all_intermediate_versions_newest_first() {
        let status = vec![
            StatusEntry { status: Some("success".into()), version: Some("0.1.0-alpha.1-nightly.26122002".into()), notes_url: None },
            StatusEntry { status: Some("failure".into()), version: Some("0.1.0-alpha.1-nightly.26122003".into()), notes_url: None },
            StatusEntry { status: Some("success".into()), version: Some("0.1.0-alpha.1-nightly.26122004".into()), notes_url: Some("https://irio.relithy.space/releases/changelog/windows/irio-for-windows-0-1-0-alpha-1-nightly-26122004/".into()) },
            StatusEntry { status: Some("success".into()), version: Some("0.1.0-alpha.1-nightly.26122005".into()), notes_url: None },
        ];
        let targets = collect_versions(
            Some("0.1.0-alpha.1-nightly.26122001"),
            "0.1.0-alpha.1-nightly.26122004",
            &["0.1.0-alpha.1-nightly.26122003".into()],
            &status,
        );
        let versions = targets.iter().map(|(version, _)| version.as_str()).collect::<Vec<_>>();
        assert_eq!(versions, ["0.1.0-alpha.1-nightly.26122004", "0.1.0-alpha.1-nightly.26122003", "0.1.0-alpha.1-nightly.26122002"]);
        assert!(targets[0].1.is_some());
    }

    #[test]
    fn builds_trusted_page_urls() {
        let url = release_note_page_url("0.1.0-alpha.1-nightly.26122004").unwrap();
        assert_eq!(url, "https://irio.relithy.space/releases/changelog/windows/irio-for-windows-0-1-0-alpha-1-nightly-26122004/");
        assert!(trusted_notes_url(&url));
        assert!(!trusted_notes_url("https://evil.test/releases/changelog/windows/x/"));
    }

    #[test]
    fn converts_published_article_html_to_markdown() {
        let html = r##"<html><body><div class="sl-markdown-content"><div class="sl-heading-wrapper level-h2"><h2 id="zh">简体中文</h2><a class="sl-anchor-link" href="#zh"><span aria-hidden="true" class="sl-anchor-icon"><svg><path d="x"></path></svg></span><span class="sr-only">Section titled “简体中文”</span></a></div><ul><li><strong>新增了</strong>设置与 <code>A &amp; B</code>。</li></ul><p>链接：<a href="https://example.test/a">示例</a></p></div><footer>Not content</footer></body></html>"##;
        let markdown = extract_article_markdown(html).unwrap();
        assert!(markdown.contains("## 简体中文"));
        assert!(markdown.contains("- **新增了**设置与 `A & B`。"));
        assert!(markdown.contains("[示例](https://example.test/a)"));
        assert!(!markdown.contains("Not content"));
        assert!(!markdown.contains("Section titled"));
    }

    #[test]
    fn parses_cloud_whats_new_releases_and_rejects_invalid_entries() {
        let entry = r#"{"version":"1.0.0","activity":{"fromCommit":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","toCommit":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},"features":[{"id":"chat","title":{"zh":"标题","en":"Title"},"description":{"zh":"说明","en":"Description"},"preview":"conversation"}]}"#;
        let release = parse_whats_new_release(entry, "1.0.0").unwrap();
        assert_eq!(release.features.len(), 1);
        assert_eq!(release.features[0].preview, "conversation");
        let wrapped = format!("[{entry}]");
        assert_eq!(parse_whats_new_release(&wrapped, "1.0.0").unwrap(), release);
        assert!(parse_whats_new_release(entry, "2.0.0").is_err());
        assert!(parse_whats_new_release(r#"{"version":"1.0.0","features":[{"id":"x","title":{"zh":"a","en":"b"},"description":{"zh":"a","en":"b"},"preview":"unknown"}]}"#, "1.0.0").is_err());
        assert!(parse_whats_new_release(r#"{"version":"1.0.0","features":[]}"#, "1.0.0").is_ok());
    }

    #[test]
    fn builds_whats_new_resource_urls() {
        assert_eq!(whats_new_url("0.1.0-alpha.1-nightly.26122001").unwrap(), "https://api.relithy.space/windows-build/notes/0.1.0-alpha.1-nightly.26122001.json");
        assert!(whats_new_url("bad/version").is_none());
    }

    #[test]
    fn parses_windows_build_status_and_ignores_missing_or_invalid_data() {
        let body = r#"{"ok":true,"build":{"status":"running","phase":"  正在构建 Windows Release 二进制  ","progress":28,"version":"0.1.0-alpha.1-nightly.26122201"},"history":[]}"#;
        let status = parse_windows_build_status(body).unwrap().unwrap();
        assert_eq!(status.status, "running");
        assert_eq!(status.phase, "正在构建 Windows Release 二进制");
        assert_eq!(status.progress, 28);
        assert_eq!(status.version.as_deref(), Some("0.1.0-alpha.1-nightly.26122201"));
        assert_eq!(parse_windows_build_status(r#"{"build":null}"#).unwrap(), None);
        assert_eq!(parse_windows_build_status(r#"{}"#).unwrap(), None);
        assert!(parse_windows_build_status(r#"{"build":{"status":"weird"}}"#).is_err());
        assert!(parse_windows_build_status("not json").is_err());
        let clamped = parse_windows_build_status(r#"{"build":{"status":"queued","progress":140,"version":"bad version"}}"#).unwrap().unwrap();
        assert_eq!(clamped.progress, 100);
        assert_eq!(clamped.phase, "");
        assert_eq!(clamped.version, None);
    }

    #[test]
    fn checks_published_updates_and_reports_building_nightlies() {
        let body = r#"{"ok":true,"build":{"status":"running","version":"0.1.0-alpha.1-nightly.26122401"},"latest":{"version":"0.1.0-alpha.1-nightly.26122301"},"history":[]}"#;
        let available = parse_windows_update_check(body, "0.1.0-alpha.1-nightly.26122201").unwrap();
        assert_eq!(available.latest_version.as_deref(), Some("0.1.0-alpha.1-nightly.26122301"));
        assert!(available.update_available);
        assert_eq!(available.building_version.as_deref(), Some("0.1.0-alpha.1-nightly.26122401"));

        let current = parse_windows_update_check(body, "0.1.0-alpha.1-nightly.26122301").unwrap();
        assert!(!current.update_available);
        assert_eq!(current.building_version.as_deref(), Some("0.1.0-alpha.1-nightly.26122401"));

        let ahead = parse_windows_update_check(body, "0.1.0-alpha.1-nightly.26122401").unwrap();
        assert!(!ahead.update_available);
        assert_eq!(ahead.building_version, None);

        let succeeded = parse_windows_update_check(body.replace("\"running\"", "\"success\"").as_str(), "0.1.0-alpha.1-nightly.26122201").unwrap();
        assert_eq!(succeeded.building_version, None);
    }

    #[test]
    fn update_check_falls_back_to_newest_successful_history_entry() {
        let body = r#"{"build":{"status":"failure","version":"0.1.0-alpha.1-nightly.26122402"},"history":[{"status":"success","version":"0.1.0-alpha.1-nightly.26122201"},{"status":"failure","version":"0.1.0-alpha.1-nightly.26122301"},{"status":"success","version":"0.1.0-alpha.1-nightly.26122001"}]}"#;
        let check = parse_windows_update_check(body, "0.1.0-alpha.1-nightly.26122005").unwrap();
        assert_eq!(check.latest_version.as_deref(), Some("0.1.0-alpha.1-nightly.26122201"));
        assert!(check.update_available);
        assert_eq!(check.building_version, None);
        let empty = parse_windows_update_check(r#"{"build":null,"history":[]}"#, "1.0.0").unwrap();
        assert_eq!(empty.latest_version, None);
        assert!(!empty.update_available);
        assert!(parse_windows_update_check("not json", "1.0.0").is_err());
    }

    #[test]
    fn strips_leading_title_from_raw_notes() {
        assert_eq!(strip_leading_title("# Irio for Windows 1.0.0\r\n\r\n## 简体中文\r\n\r\n- 新增了功能\r\n"), "## 简体中文\n\n- 新增了功能");
    }
}
