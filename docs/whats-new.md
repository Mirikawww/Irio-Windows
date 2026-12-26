# What's New release notes

The desktop entry point is `src/TourWelcome.tsx`. Keep only the welcome page, version detection, loading and retry UI in the app. The version record in `src/releases/whats-new.json` selects `https://api.relithy.space/windows-tours/<version>.html`. Opening the welcome dialog preloads that document in a sandboxed iframe. It starts on the second page when the user continues. The welcome page works without a connection. After 15 seconds without a response, offer Retry and Back.

## Build the cloud document

Run `node ops/tour/build.mjs` from the repository root. This creates `work/tour/<version>.html` separately from `dist`. The version, bilingual titles and ordering come from `ops/tour/release.json`. `activity.json` contains the verified release snapshot, and `notes.md` has separate `## 简体中文` and `## English` sections. The document includes all demonstrations, pointer movements and styles. It reuses `src/WhatsNewDialog.tsx` at cloud build time through `ops/tour/tour-adapter.mjs`. The demo controls use sample data and must never start real downloads or read user data.

The Beta snapshot contains one statistics page, nine previews and the full notes. A new version needs its own snapshot and HTML file. The legacy Nightly JSON and Markdown publishing scripts do not create this file. Historical entries and cross-version notes must be prepared explicitly; this snapshot covers only the current Beta. No upload runs during either build. With separate deployment approval, serve only the generated HTML from `/srv/irio-tours/` using `ops/tour/route.caddy`. This does not update the installer channels or publish a website article.

The iframe uses `allow-scripts` without same-origin access. Its response CSP independently enforces the sandbox. Only the exact frame, opaque origin and matching release can send the small set of messages in `src/cloudTour.ts`. Opening a GitHub activity link requires user activation and a recognized repository URL. The host never forwards arbitrary commands. Verify first-page access offline, retry, back, dismiss, both languages, reduced motion, and the final list in a test host. Run `node --test tests/*.test.cjs` and `npm run build` separately.

On its first run with this feature, the app records a version baseline without presenting an update announcement. A later semantic-version upgrade sets a pending tour. Closing or finishing the tour acknowledges it. An unacknowledged tour remains pending across restarts. Downgrades establish a new baseline without showing an update announcement. Build metadata alone does not count as an upgrade. If no manifest entry matches the installed version, the automatic tour and the About-page replay action are hidden. A missing entry keeps the upgrade pending so its notes can be supplied later.

The state lives in localStorage under `irio.whats-new.state.v1`. It stores `version`, `pending` and, after an upgrade, `previousVersion` for replay. Without a known earlier version, only the installed version is shown. Existing installations have no previous baseline until they run a build containing this feature, so the first such run does not announce an update. Acknowledgement cannot persist when localStorage is unavailable. Errors are logged and do not block application startup.

Run `node tests/whats-new.test.cjs`, `node tests/whats-new-resource.test.cjs`, `node tests/release-notes.test.cjs`, `cargo test --locked --manifest-path src-tauri/Cargo.toml release_notes`, and `npm run build` from the repository root. The tests use synthetic versions and counts, without changing real app state. Live UI verification requires the user's explicit authorization.

## Verify the activity range

Run this PowerShell example from the repository root. For a new release, choose the previous release endpoint and the last published commit included in this build. Resolve both with `git rev-parse --verify '<ref>^{commit}'` and store the two full SHAs in `activity`. Keep historical ranges fixed. Omit `activity` to skip the overview.

```powershell
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$cloud = Get-Content ops/tour/release.json -Raw | ConvertFrom-Json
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

Add a unique feature ID and both translations to `ops/tour/release.json`. Reuse a supported preview or add its timeline and explicit render branch in `ops/tour/tour-adapter.mjs`. Use `ExtraPreview.tsx` and `DemoPointer.tsx` for custom views and simulated pointer targets. Missing renderers must fail the cloud build.

For example, `[350, 850]` uses absolute milliseconds from mount. Render the initial state at frame 0, a selection at frame 1 and its result at frame 2. Use the existing timer cleanup and `frames.length` final state for reduced motion. Render real presentation components inside the inert preview using local strings. Avoid account access, network calls, writes and clipboard actions. Scope CSS to the preview and place motion under `[data-motion="full"]`. Check dark and light surfaces in the production build.

For the overview, capture row and child rectangles before reflow. Measure destinations before starting transforms. Subtract each parent offset from the child offset so labels move continuously. Check replay, interrupted navigation, English and Chinese, single and multiple categories, and the reduced-motion final layout. Keep synthetic activity in tests only.

Run `cargo test --locked --manifest-path src-tauri/Cargo.toml release_activity` for backend checks.
