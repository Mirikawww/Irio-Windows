---
name: irio-windows-whats-new
description: Maintain Irio for Windows Tauri What's New (更新一览), verify GitHub commits, closed issues and merged PRs, and author bilingual animated feature previews.
---

Work from the Irio for Windows Tauri checkout. Read docs/whats-new.md, src/releases/whats-new.json and src-tauri/src/release_activity.rs first. The local manifest stores only version records; the complete tour resource is the cloud JSON at https://api.relithy.space/windows-build/notes/<version>.json (nightly publishes it automatically). Match the installed version exactly. Run the following commands from the repository root. Use the existing providers preview as a working example. Confirm that the copy describes shipped behavior. Keep version changes, tags and publication separate unless requested.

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

Add a unique feature ID and both translations to the cloud release resource for the matching version (the local manifest carries only its version record). Reuse an existing preview for the same interaction. For a new one, extend `ReleaseFeature.preview` in `src/whatsNew.ts` and the supported names in `tests/whats-new.test.cjs`. Add a key to `timelines` in `src/WhatsNewDialog.tsx` and an explicit branch in `FeaturePreview` before the Markdown fallback.

For example, `[350, 850]` uses absolute milliseconds from mount. Render the initial state at frame 0, a selection at frame 1 and its result at frame 2. Use the existing timer cleanup and `frames.length` final state for reduced motion. Render real presentation components inside the inert preview using local strings. Avoid account access, network calls, writes and clipboard actions. Scope CSS to the preview and place motion under `[data-motion="full"]`. Check dark and light surfaces in the production build.

For the overview, capture row and child rectangles before reflow. Measure destinations before starting transforms. Subtract each parent offset from the child offset so labels move continuously. Check replay, interrupted navigation, English and Chinese, single and multiple categories, and the reduced-motion final layout. Keep synthetic activity in tests only.

Run `cargo test --locked --manifest-path src-tauri/Cargo.toml release_activity` for backend checks.

Run node tests/whats-new.test.cjs and npm run build. Report verified counts, any API limitations and which animation states were checked. Only drive a live UI with authorization.
