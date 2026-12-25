const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("../node_modules/typescript");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

// Pure channel mapping & persistence contract.
const compiledChannel = ts.transpileModule(read("src/updateChannel.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const channelExports = {};
new Function("exports", "require", "module", compiledChannel)(channelExports, require, { exports: channelExports });
const {
  updateChannels, updateChannelLabels, updateChannelStorageKey,
  parseUpdateChannel, readStoredUpdateChannel, writeStoredUpdateChannel,
} = channelExports;

assert.deepEqual(Array.from(updateChannels), ["release", "prerelease", "nightly"], "Channel values map to release/prerelease/nightly");
assert.deepEqual(updateChannelLabels, { release: "Stable", prerelease: "Beta", nightly: "Nightly" }, "Labels are Stable, Beta, Nightly");
assert.equal(parseUpdateChannel(undefined), "release", "Default channel is Stable (release)");
assert.equal(parseUpdateChannel("beta"), "release", "Unknown strings fall back to release");
assert.equal(parseUpdateChannel("nightly"), "nightly");

const mem = new Map();
const fakeStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
assert.equal(readStoredUpdateChannel(fakeStorage), "release", "Fresh storage defaults to release");
writeStoredUpdateChannel("nightly", fakeStorage);
assert.equal(mem.get(updateChannelStorageKey), "nightly", "Selection persisted to localStorage key");
assert.equal(readStoredUpdateChannel(fakeStorage), "nightly", "Persisted selection restored");
mem.set(updateChannelStorageKey, "corrupted");
assert.equal(readStoredUpdateChannel(fakeStorage), "release", "Corrupted stored value resets to release");
const throwingStorage = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } };
assert.equal(readStoredUpdateChannel(throwingStorage), "release", "Blocked storage does not crash");

// UI wiring and check behavior.
const about = read("src/AboutSettings.tsx");
const alertTsx = read("src/components/Alert.tsx");
const alertCss = read("src/components/Alert.css");
const libRs = read("src-tauri/src/lib.rs");
const releaseNotesRs = read("src-tauri/src/release_notes.rs");
const buildDownloadRs = read("src-tauri/src/build_download.rs");

const actionsIdx = about.indexOf("id=\"about-update-channel\"");
const checkBtnIdx = about.indexOf("onClick={() => void updateCheck.checkForUpdates()}");
assert.ok(actionsIdx > 0 && actionsIdx < checkBtnIdx, "Channel dropdown sits to the left of the Check for updates button in the same row");
assert.ok(about.includes("SettingsDropdown") && about.includes("options={updateChannels}") && about.includes("labelFor={(option) => updateChannelLabels[option]}"), "Uses shared SettingsDropdown with three channels");
assert.ok(about.includes("useState<UpdateChannel>(() => readStoredUpdateChannel())") && about.includes("writeStoredUpdateChannel(next)"), "Channel initialized from storage and persisted on change");
assert.ok(!about.includes("channelUnavailable") && about.includes("{ currentVersion: version || null, channel }"), "All three channels query check_windows_update with selected channel");

assert.ok(about.includes('invoke<WindowsUpdateCheck>("check_windows_update", { currentVersion: version || null, channel })'), "Passes current version and channel to check_windows_update");
assert.ok(about.includes("<Alert notices={updateCheck.alertNotices} closeLabel={copy.close} onDismiss={updateCheck.dismissAlert} />"), "Renders shared Alert outside cards");

const hookSrc = about.slice(about.indexOf("function useWindowsUpdateCheck"), about.indexOf("export function CreditsSettings"));
assert.ok(!hookSrc.includes("download_windows_build") && hookSrc.includes('invoke<string>("download_windows_update"'), "Uses dedicated update download command");
assert.ok(hookSrc.includes('invoke("install_windows_build", { version: targetVersion })'), "Installs downloaded build via install_windows_build");
assert.ok(!hookSrc.includes("windows-build-download") && hookSrc.includes('"windows-update-download"'), "Listens on isolated update download event, not titlebar event");
assert.ok(!about.includes("BuildStatusIndicator"), "Does not mount titlebar BuildStatusIndicator");
assert.ok(!hookSrc.includes("·"), "No decorative separators");

assert.ok(alertTsx.includes("action?: AlertAction") && alertTsx.includes("persistent?: boolean"), "Alert supports optional action and persistent flag");
assert.ok(alertTsx.includes('className="snackbar-action"') && alertTsx.includes("persistent) return;"), "Alert renders action button and skips timer when persistent");
assert.ok(alertCss.includes(".snackbar-action") && alertCss.includes(".snackbar-card[data-has-action]"), "Action button styles exist");

assert.ok(buildDownloadRs.includes('UPDATE_DOWNLOAD_EVENT: &str = "windows-update-download"'), "Separate update download event constant");
assert.ok(libRs.includes("release_notes::check_windows_update") && libRs.includes("build_download::download_windows_update"), "Commands registered");
assert.ok(buildDownloadRs.includes("pub(crate) fn is_installer_downloaded") && buildDownloadRs.includes("if is_installer_downloaded(&app, &version)"), "Disk check detects already-downloaded MSI and skips redundant download");
assert.ok(about.includes("phase: next.downloaded ? \"downloaded\" : \"ready\""), "Already-downloaded update offers Install immediately");

console.log("PASS channel mapping/default/persistence, Alert action and isolated download channel");

assert.ok(releaseNotesRs.includes('matches!(channel, "nightly" | "release" | "prerelease")') && releaseNotesRs.includes("?channel={channel}"), "Rust checks channel-specific status endpoint");
console.log("PASS all channels wired to backend channel query");

assert.ok(alertTsx.includes("detail?: string") && alertTsx.includes("progress?: number | null") && alertTsx.includes('className="snackbar-progress"'), "Alert supports detail line and bottom progress bar");
assert.ok(hookSrc.includes("message: alertState.version") && hookSrc.includes("detail: alertState.phase") && hookSrc.includes('progress: alertState.phase === "downloading" ? alertState.percent : undefined'), "Update alert puts version on first line, status on detail line, bottom bar during download");
assert.ok(!hookSrc.includes('percent + "%"'), "Update alert no longer renders percentage in button");
console.log("PASS update alert version/detail lines and bottom progress bar without percent text");

assert.ok(hookSrc.includes('label: copy.cancel') && !hookSrc.includes('disabled: true,\n          onClick: () => {},') && hookSrc.includes('invoke("cancel_windows_build_download")'), "Downloading shows clickable Cancel button instead of static Downloading label");
console.log("PASS downloading cancel button");

assert.ok(hookSrc.includes('"about-update-" + channel + "-" + alertState.version') && hookSrc.includes('"about-update-up-to-date"'), "Update results key Alert kind by channel+version, sharing kind only for no-update results");
console.log("PASS Alert kind only shared for no-update, distinct for different channel/version");

const buildDownloadSrc = read("src-tauri/src/build_download.rs");
const libSrc = read("src-tauri/src/lib.rs");
assert.ok(buildDownloadSrc.includes("cleanup_stale_installers(&app, None);") && libSrc.includes("build_download::cleanup_installers_after_update(_app.handle());") && buildDownloadSrc.includes("if marked_version != current_version") && buildDownloadSrc.includes("let _ = write_install_marker(&app, &version);"), "Cleans before download, marks before install, and cleans on startup only after matching update");
console.log("PASS installer cleanup before download and on startup");
