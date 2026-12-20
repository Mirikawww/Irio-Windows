const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("../node_modules/typescript");
const modelSource = fs.readFileSync(path.join(__dirname, "../src/whatsNew.ts"), "utf8");
const ast = ts.createSourceFile("whatsNew.ts", modelSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const functions = ast.statements.filter(ts.isFunctionDeclaration).map((node) => node.getText(ast).replace(/^export /, "")).join("\n");
const compiled = ts.transpileModule(functions, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const { compareVersions, nextReleaseState, visibleReleaseStats, releasePages } = new Function(compiled + "\nreturn {compareVersions,nextReleaseState,visibleReleaseStats,releasePages}")();
const version = "0.1.0-alpha.1";
assert.deepEqual(nextReleaseState(null, version), { version, pending: false });
for (const bad of [{}, [], "invalid", { version: "bad", pending: true }, { version, pending: "yes" }]) {
  assert.deepEqual(nextReleaseState(bad, version), { version, pending: false });
}
let state = nextReleaseState({ version: "0.1.0-alpha.0", pending: false }, version);
assert.deepEqual(state, { version, pending: true, previousVersion: "0.1.0-alpha.0" });
assert.equal(nextReleaseState(state, "0.2.0").previousVersion, version);
assert.deepEqual(nextReleaseState(state, version), state, "An interrupted tour remains pending");
state = { ...state, pending: false };
assert.deepEqual(nextReleaseState(state, version), state, "Dismissed updates do not repeat");
assert.equal(nextReleaseState({ version: "1.0.0", pending: true }, version).pending, false, "Downgrades do not announce an update");
assert.equal(compareVersions("1.0.0-alpha.10", "1.0.0-alpha.2"), 1);
assert.equal(compareVersions("1.0.0", "1.0.0-rc.1"), 1);
assert.equal(compareVersions("1.0.0+a", "1.0.0+b"), 0);
assert.equal(compareVersions("1.0.0", "1.1.0"), -1);
assert.equal(compareVersions("invalid", "1.0.0"), null);
const ordered = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0"];
ordered.slice(1).forEach((item, index) => assert.equal(compareVersions(ordered[index], item), -1));
assert.deepEqual(visibleReleaseStats({ commits: null, issues: 0, pullRequests: undefined }), []);
for (const invalid of [-1, NaN, Infinity, 1.5, "7"]) assert.deepEqual(visibleReleaseStats({ commits: invalid }), []);
assert.deepEqual(visibleReleaseStats({ commits: 12, issues: 3 }), [{ key: "commits", count: 12 }, { key: "issues", count: 3 }]);
const feature = { id: "example", title: { zh: "示例", en: "Example" }, description: { zh: "说明", en: "Description" }, preview: "conversation" };
assert.deepEqual(releasePages({ version, features: [feature] }).map((page) => page.kind), ["updated", "feature", "notes"]);
const rangedRelease = { version, activity: { fromCommit: "a".repeat(40), toCommit: "b".repeat(40) }, features: [feature] };
assert.deepEqual(releasePages(rangedRelease, { commits: 1 }).map(page => page.kind), ["updated", "stats", "feature", "notes"]);
assert.deepEqual(releasePages(rangedRelease).map((page) => page.kind), ["updated", "stats", "feature", "notes"], "Configured live statistics reserve their page while loading or on error");
assert.deepEqual(releasePages(rangedRelease, { commits: 0, issues: 0, pullRequests: 0 }).map((page) => page.kind), ["updated", "feature", "notes"], "An all-empty live result omits its statistics page");
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "../src/releases/whats-new.json"), "utf8"));
const versions = new Set();
for (const release of manifest) {
  assert.equal(compareVersions(release.version, release.version), 0);
  assert.ok(!versions.has(release.version));
  versions.add(release.version);
  if (release.activity) {
    assert.match(release.activity.fromCommit, /^[a-f0-9]{40}$/i);
    assert.match(release.activity.toCommit, /^[a-f0-9]{40}$/i);
    assert.notEqual(release.activity.fromCommit, release.activity.toCommit);
  }
  const ids = new Set();
  for (const feature of release.features) {
    assert.ok(!ids.has(feature.id)); ids.add(feature.id);
    assert.ok(["conversation", "providers", "markdown"].includes(feature.preview));
    for (const language of ["zh", "en"]) {
      assert.ok(feature.title[language].trim()); assert.ok(feature.description[language].trim());
    }
  }
}
const current = require("../package.json").version;
assert.ok(versions.has(current), "Current package version has bundled release notes");
console.log("PASS upgrade detection, first run, downgrade, dismissal, prerelease ordering, optional statistics, page ordering and bilingual release manifest");
const dialogSource = fs.readFileSync(path.join(__dirname, "../src/WhatsNewDialog.tsx"), "utf8");
const dialogStyles = fs.readFileSync(path.join(__dirname, "../src/WhatsNewDialog.css"), "utf8");
const activityBackend = fs.readFileSync(path.join(__dirname, "../src-tauri/src/release_activity.rs"), "utf8");
assert.ok(dialogSource.includes("availableStats.map"), "Only populated statistic categories are rendered");
assert.ok(dialogSource.includes("setActivityKind(key)"), "Selecting a statistic category switches the list");
assert.ok(dialogSource.includes("openAllActivity"), "View all opens the selected GitHub range");
assert.ok(dialogSource.includes("Math.min(3, cards.length)"), "The preview keeps at least three activity cards visible");
assert.ok(dialogSource.includes("card.toggleAttribute(\"data-partial\", visible && partial)"), "An overflowing final card receives partial-state styling");
assert.match(dialogStyles, /\.whats-new-activity-list\s*\{[^}]*overflow: clip/);
assert.ok(!dialogSource.includes("<time") && !dialogStyles.includes("line-clamp"));
assert.match(dialogStyles, /data-stage="intro"[^{}]*stat-switcher[^{}]*\{[^}]*justify-content: center/);
assert.match(dialogStyles, /data-stage="intro"[^{}]*stat-row[^{}]*\{[^}]*display: flex;[^}]*flex-direction: row;[^}]*justify-content: center/);
assert.match(dialogStyles, /data-stage="intro"[^{}]*stat-row:is\(:hover, \[aria-pressed=\"true\"\]\)[^{}]*\{[^}]*background: transparent/);
assert.doesNotMatch(dialogStyles, /\.whats-new-activity-item::before/);
assert.ok(dialogSource.includes("card.style.setProperty(\"--activity-fade-tail\""));
assert.match(dialogStyles, /data-partial[^{}]*\{[^}]*var\(--activity-fade-tail\)/);
assert.match(dialogStyles, /whats-new-activity-footer \.personal-button > svg[^{}]*\{[^}]*display: block;[^}]*align-self: center/);
assert.match(dialogStyles, /\.whats-new-activity-item\[data-partial\][^{}]*\{[^}]*mask-image: linear-gradient/);
assert.ok(dialogStyles.includes(".whats-new-stats-layout[data-stage=\"intro\"] .whats-new-stat-row:is(:hover, [aria-pressed=\"true\"])"), "Horizontal intro shows no selected background");
assert.ok(dialogStyles.includes("justify-content: center;"), "Horizontal intro centers all statistics");
assert.ok(dialogSource.includes("index < minimumVisible"), "At least three cards are visible when available");
assert.ok(activityBackend.includes("title: commit.commit.message,"));
assert.ok(activityBackend.includes("fn sort_newest_first(entries: &mut [ReleaseActivityEntry])"), "Activity ordering is factored into the verified date sort helper");
assert.ok(activityBackend.includes("timeout(std::time::Duration::from_secs(8))"), "Live GitHub requests are bounded");
assert.ok(dialogSource.includes("requestReleaseNotes"), "The final tour page uses preloaded release notes");
assert.ok(fs.readFileSync(path.join(__dirname, "../src/releaseNotes.ts"), "utf8").includes("fetch_release_notes"), "Release notes are fetched from the native command");
assert.ok(fs.readFileSync(path.join(__dirname, "../src/App.tsx"), "utf8").includes("preloadReleaseNotes"), "Release notes preload as soon as an update or release is known");
assert.ok(dialogSource.includes("localizedReleaseNotes"), "Full release notes follow the current interface language");
assert.ok(dialogSource.includes("releaseHistory.map"), "Local release history supplies intermediate versions");
assert.ok(!dialogSource.includes("https://irio.relithy.space/releases/changelog/windows/"), "The frontend does not carry bundled release note URLs");
console.log("PASS activity categories switch lists, hide empty rows, open the matching full range and show newest entries first without scrolling");
