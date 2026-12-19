use reqwest::Client;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

const OWNER: &str = "Mirikawww";
const REPOSITORY: &str = "Irio-for-Windows";
const API_ROOT: &str = "https://api.github.com/repos/Mirikawww/Irio-for-Windows";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReleaseActivityEntry {
    pub id: String,
    pub title: String,
    pub detail: Option<String>,
    pub date: String,
    pub url: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReleaseActivityStats {
    pub commits: Option<u32>,
    pub issues: Option<u32>,
    pub pull_requests: Option<u32>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReleaseActivity {
    pub stats: ReleaseActivityStats,
    pub entries: ReleaseActivityEntries,
    pub from_date: String,
    pub to_date: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReleaseActivityEntries {
    pub commits: Vec<ReleaseActivityEntry>,
    pub issues: Vec<ReleaseActivityEntry>,
    pub pull_requests: Vec<ReleaseActivityEntry>,
}

#[derive(Deserialize)]
struct CompareResponse {
    ahead_by: u32,
    base_commit: CompareCommit,
    commits: Vec<CompareCommit>,
}

#[derive(Deserialize)]
struct CompareCommit {
    sha: String,
    html_url: String,
    commit: CommitData,
}

#[derive(Deserialize)]
struct CommitData {
    message: String,
    author: Option<CommitAuthor>,
}

#[derive(Deserialize)]
struct CommitAuthor {
    name: Option<String>,
    date: Option<String>,
}

#[derive(Deserialize)]
struct SearchResponse {
    total_count: u32,
    items: Vec<SearchItem>,
}

#[derive(Deserialize)]
struct SearchItem {
    number: u64,
    title: String,
    html_url: String,
    closed_at: Option<String>,
    merged_at: Option<String>,
    user: Option<SearchUser>,
}

#[derive(Deserialize)]
struct SearchUser {
    login: String,
}

fn valid_sha(value: &str) -> bool {
    value.len() == 40 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

async fn search_items(client: &Client, query: String) -> Result<SearchResponse, String> {
    client
        .get("https://api.github.com/search/issues")
        .query(&[("q", query.as_str()), ("per_page", "100"), ("sort", "updated"), ("order", "desc")])
        .send()
        .await
        .map_err(|error| error.to_string())?
        .error_for_status()
        .map_err(|error| error.to_string())?
        .json::<SearchResponse>()
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) async fn fetch_release_activity(from_commit: String, to_commit: String) -> Result<ReleaseActivity, String> {
    if !valid_sha(&from_commit) || !valid_sha(&to_commit) || from_commit == to_commit {
        return Err("Invalid release comparison range".into());
    }
    let client = Client::builder()
        .user_agent("Irio-for-Windows")
        .timeout(std::time::Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Unable to initialize release activity service")?;
    let comparison = client
        .get(format!("{API_ROOT}/compare/{from_commit}...{to_commit}"))
        .send().await.map_err(|error| error.to_string())?
        .error_for_status().map_err(|error| error.to_string())?
        .json::<CompareResponse>().await.map_err(|error| error.to_string())?;
    let from_date = comparison.base_commit.commit.author.as_ref()
        .and_then(|author| author.date.as_deref()).unwrap_or_default().to_owned();
    let to_date = comparison.commits.iter()
        .filter_map(|commit| commit.commit.author.as_ref()?.date.as_deref())
        .max().unwrap_or_default().to_owned();
    if from_date.is_empty() || to_date.is_empty() {
        return Err("Release comparison did not include commit dates".into());
    }
    let from_day = from_date.get(..10).ok_or("Invalid release start date")?;
    let to_day = to_date.get(..10).ok_or("Invalid release end date")?;
    let range = format!("{from_day}..{to_day}");
    let issue_query = format!("repo:{OWNER}/{REPOSITORY} is:issue is:closed closed:{range}");
    let pull_query = format!("repo:{OWNER}/{REPOSITORY} is:pr is:merged merged:{range}");
    let issues = search_items(&client, issue_query).await?;
    let pull_requests = search_items(&client, pull_query).await?;

    let mut commits = comparison.commits.into_iter().map(|commit| {
        let author = commit.commit.author;
        ReleaseActivityEntry {
            id: commit.sha[..7].to_owned(),
            title: commit.commit.message,
            detail: author.as_ref().and_then(|author| author.name.clone()),
            date: author.and_then(|author| author.date).unwrap_or_default(),
            url: commit.html_url,
        }
    }).collect::<Vec<_>>();
    sort_newest_first(&mut commits);
    let map_search = |item: SearchItem| ReleaseActivityEntry {
        id: format!("#{}", item.number),
        title: item.title,
        detail: item.user.map(|user| format!("@{}", user.login)),
        date: item.merged_at.or(item.closed_at).unwrap_or_default(),
        url: item.html_url,
    };
    let mut issue_entries = issues.items.into_iter().map(map_search).collect::<Vec<_>>();
    let mut pull_request_entries = pull_requests.items.into_iter().map(map_search).collect::<Vec<_>>();
    sort_newest_first(&mut issue_entries);
    sort_newest_first(&mut pull_request_entries);

    Ok(ReleaseActivity {
        stats: ReleaseActivityStats {
            commits: Some(comparison.ahead_by),
            issues: Some(issues.total_count),
            pull_requests: Some(pull_requests.total_count),
        },
        entries: ReleaseActivityEntries {
            commits,
            issues: issue_entries,
            pull_requests: pull_request_entries,
        },
        from_date,
        to_date,
    })
}

#[tauri::command]
pub(crate) fn open_release_activity(
    app: AppHandle,
    kind: String,
    from_commit: String,
    to_commit: String,
    from_date: String,
    to_date: String,
) -> Result<(), String> {
    if !valid_sha(&from_commit) || !valid_sha(&to_commit)
        || !valid_date(&from_date) || !valid_date(&to_date) {
        return Err("Invalid release comparison range".into());
    }
    let url = match kind.as_str() {
        "commits" => format!("https://github.com/{OWNER}/{REPOSITORY}/compare/{from_commit}...{to_commit}"),
        "issues" => format!("https://github.com/{OWNER}/{REPOSITORY}/issues?q=is%3Aissue+is%3Aclosed+closed%3A{from_date}..{to_date}"),
        "pullRequests" => format!("https://github.com/{OWNER}/{REPOSITORY}/pulls?q=is%3Apr+is%3Amerged+merged%3A{from_date}..{to_date}"),
        _ => return Err("Unknown release activity kind".into()),
    };
    app.opener().open_url(url, None::<&str>).map_err(|error| error.to_string())
}

fn sort_newest_first(entries: &mut [ReleaseActivityEntry]) {
    entries.sort_by(|first, second| second.date.cmp(&first.date));
}

fn valid_date(value: &str) -> bool {
    value.len() == 10 && value.as_bytes()[4] == b'-' && value.as_bytes()[7] == b'-'
        && value.bytes().enumerate().all(|(index, byte)| matches!(index, 4 | 7) || byte.is_ascii_digit())
}

#[cfg(test)]
mod tests {
    use super::{ReleaseActivityEntry, sort_newest_first, valid_date, valid_sha};

    #[test]
    fn activity_entries_sort_by_date_newest_first() {
        let entry = |id: &str, date: &str| ReleaseActivityEntry {
            id: id.into(), title: id.into(), detail: None, date: date.into(), url: String::new(),
        };
        let mut entries = vec![entry("old", "2026-11-24"), entry("new", "2026-12-19"), entry("middle", "2026-12-01")];
        sort_newest_first(&mut entries);
        assert_eq!(entries.iter().map(|item| item.id.as_str()).collect::<Vec<_>>(), ["new", "middle", "old"]);
    }

    #[test]
    fn release_ranges_require_hex_commits_and_iso_dates() {
        assert!(valid_sha("6d0a12d6b07508c0db2f2337eff0f20f6b3631e5"));
        assert!(!valid_sha("not-a-commit"));
        assert!(valid_date("2026-11-24"));
        assert!(!valid_date("2026-1-24"));
        assert!(!valid_date("2026-11-aa"));
    }
}

#[tauri::command]
pub(crate) fn open_release_activity_item(app: AppHandle, url: String) -> Result<(), String> {
    let parsed = reqwest::Url::parse(&url).map_err(|_| "Invalid GitHub activity URL")?;
    if parsed.scheme() != "https" || parsed.host_str() != Some("github.com")
        || !parsed.path().starts_with("/Mirikawww/Irio-for-Windows/")
    {
        return Err("Untrusted GitHub activity URL".into());
    }
    app.opener().open_url(parsed, None::<&str>).map_err(|error| error.to_string())
}
