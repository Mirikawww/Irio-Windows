# What's New release notes

Edit `src/releases/whats-new.json` when preparing a Tauri version to add the exact application version record. The bundled manifest only stores version records for upgrade detection and the local first page; it does not contain feature pages, activity ranges, or preview media. The cloud release resource `https://api.relithy.space/windows-build/notes/<version>.json` supplies everything after the first page and is fetched at runtime through `fetch_whats_new_release`, with startup preloading. Nightly builds publish this JSON resource beside the Markdown release notes. If the cloud resource is unavailable, the local first page remains usable and the next page shows a retry prompt. This feature does not change the app version or publish a release.

The first page introduces the installed version. If `activity.fromCommit` and `activity.toCommit` are configured, the statistics page fetches that GitHub compare range at runtime. Commit, closed Issue, and merged PR counts are computed from this range. The commit list and Issues/PRs lists sort newest first. The selected category controls the right-hand list, which is clipped to the space available in the dialog without scrolling. “View all” opens the matching GitHub range. If a category count is zero, its selector is hidden. Do not substitute the repository's total commit count.

In the cloud release resource, each `features` entry becomes one page. Keep one feature per page, with a unique `id`, bilingual `title` and `description`, and a supported `preview`. The current previews are `conversation`, `providers`, and `markdown`. They reuse the app’s message renderer, model options and effort slider with local example data and contain no live credentials, provider requests or user conversations. Additional features can add a preview to `WhatsNewDialog.tsx` and its type in `whatsNew.ts`.

The final tour page shows the complete release notes. They are never stored in the repository or bundled manifest: the Rust command `fetch_release_notes` loads published pages from `https://irio.relithy.space/releases/changelog/windows/`, with the relithy notes endpoint as a fallback. The app starts this request as soon as the installed release is known (or the pending update is detected), before the dialog or final page opens; the dialog consumes that preloaded request. Cross-version updates include every version after `previousVersion` through the installed version, combining bundled release-history versions and successful published nightly builds; versions are shown newest first. Only the section matching the current interface language is rendered.

On its first run with this feature, the app records a version baseline without presenting an update announcement. A later semantic-version upgrade sets a pending tour. Closing or finishing the tour acknowledges it. An unacknowledged tour remains pending across restarts. Downgrades establish a new baseline without showing an update announcement. Build metadata alone does not count as an upgrade. If no manifest entry matches the installed version, the automatic tour and the About-page replay action are hidden. A missing entry keeps the upgrade pending so its notes can be supplied later.

The state lives in localStorage under `irio.whats-new.state.v1`. It stores `version`, `pending` and, after an upgrade, `previousVersion` for replay. Without a known earlier version, only the installed version is shown. Existing installations have no previous baseline until they run a build containing this feature, so the first such run does not announce an update. Acknowledgement cannot persist when localStorage is unavailable. Errors are logged and do not block application startup.

Run `node tests/whats-new.test.cjs`, `node tests/whats-new-resource.test.cjs`, `node tests/release-notes.test.cjs`, `cargo test --locked --manifest-path src-tauri/Cargo.toml release_notes`, and `npm run build` from the repository root. The tests use synthetic versions and counts, without changing real app state. Live UI verification requires the user's explicit authorization.

## Verify the activity range

Run this PowerShell example from the repository root. For a new release, choose the previous release endpoint and the last published commit included in this build. Resolve both with `git rev-parse --verify '<ref>^{commit}'` and store the two full SHAs in `activity`. Keep historical ranges fixed. Omit `activity` to skip the overview.

```powershell
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$cloud = Invoke-RestMethod "https://api.relithy.space/windows-build/notes/$version.json"
$range = $cloud.activity
$base = $range.fromCommit
$tip = $range.toCommit
if (!$base -or !$tip) { throw 'No release range configured' }
git merge-base --is-ancestor $base $tip
if ($LASTEXITCODE) { throw 'Check the release history and fetch missing refs' }
git rev-list --count "$base..$tip"
git log --format='%h %aI %B' "$base..$tip"
$repo = 'Mirikawww/Irio-for-Windows'
$diff = Invoke-RestMethod "https://api.github.com/repos/$repo/compare/$base...$tip"
function Get-ReleaseDay($value) {
  if ($value -is [datetime]) { return $value.ToUniversalTime().ToString('yyyy-MM-dd') }
  return ([string]$value).Substring(0,10)
}
$diff.total_commits
$start = Get-ReleaseDay $diff.base_commit.commit.author.date
$end = ($diff.commits | ForEach-Object { Get-ReleaseDay $_.commit.author.date } | Sort-Object | Select-Object -Last 1)
foreach ($filter in 'is:issue is:closed closed:', 'is:pr is:merged merged:') {
  $query = [uri]::EscapeDataString("repo:$repo $filter$start..$end")
  $result = Invoke-RestMethod "https://api.github.com/search/issues?q=$query&per_page=100&sort=updated&order=desc"
  $result.total_count
  $result.items | Select-Object number,title,html_url
}
```

The Rust command `fetch_release_activity` uses inclusive UTC calendar days from the base author date through the latest returned commit author date. Searches cover the repository across branches. Compare and search responses can contain fewer items than their totals. Use totals for counts and inspect the complete range through View all. A failed request should offer retry. Empty categories disappear, and an all-zero result hides the page. Live activity requires Tauri.

## Build a feature animation

Add a unique feature ID and both translations to the matching release. Reuse an existing preview for the same interaction. For a new one, extend `ReleaseFeature.preview` in `src/whatsNew.ts` and the supported names in `tests/whats-new.test.cjs`. Add a key to `timelines` in `src/WhatsNewDialog.tsx` and an explicit branch in `FeaturePreview` before the Markdown fallback.

For example, `[350, 850]` uses absolute milliseconds from mount. Render the initial state at frame 0, a selection at frame 1 and its result at frame 2. Use the existing timer cleanup and `frames.length` final state for reduced motion. Render real presentation components inside the inert preview using local strings. Avoid account access, network calls, writes and clipboard actions. Scope CSS to the preview and place motion under `[data-motion="full"]`. Check dark and light surfaces in the production build.

For the overview, capture row and child rectangles before reflow. Measure destinations before starting transforms. Subtract each parent offset from the child offset so labels move continuously. Check replay, interrupted navigation, English and Chinese, single and multiple categories, and the reduced-motion final layout. Keep synthetic activity in tests only.

Run `cargo test --locked --manifest-path src-tauri/Cargo.toml release_activity` for backend checks.
