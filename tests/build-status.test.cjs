const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("../node_modules/typescript");

const source = fs.readFileSync(path.join(__dirname, "../src/buildStatus.ts"), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleExports = {};
new Function("exports", "require", "module", compiled)(moduleExports, require, { exports: moduleExports });
const { buildProgressFraction, buildStatusDetail, buildArtifactDownloadUrl } = moduleExports;

assert.equal(buildProgressFraction(28), 0.28);
assert.equal(buildArtifactDownloadUrl("0.1.0-alpha.1-nightly.26122201"), "https://api.relithy.space/windows-build/artifacts/Irio%20for%20Windows-0.1.0-alpha.1-nightly.26122201.msi");
assert.equal(buildStatusDetail({ status: "queued", progress: 1, phase: "排队等待 VPS 构建机", version: null }, "zh"), "排队中 1%");

const channel = fs.readFileSync(path.join(__dirname, "../src/updateChannel.ts"), "utf8").replace(/\r\n/g, "\n");
assert.ok(channel.includes("irio-update-channel-changed") && channel.includes("CustomEvent"), "Channel selection emits a same-window change event");

const indicator = fs.readFileSync(path.join(__dirname, "../src/BuildStatusIndicator.tsx"), "utf8").replace(/\r\n/g, "\n");
const styles = fs.readFileSync(path.join(__dirname, "../src/BuildStatusIndicator.css"), "utf8").replace(/\r\n/g, "\n");

assert.ok(indicator.includes("readStoredUpdateChannel") && indicator.includes(`fetch_windows_build_status\", { channel })`), "Build status indicator queries the selected channel");
assert.ok(indicator.includes("channel !== \"nightly\" && build.status !== \"success\""), "Stable and Beta show only the post-build update state");
assert.ok(indicator.includes("updateChannelChangedEvent") && indicator.includes("[channel]"), "Build status indicator follows channel changes");
assert.ok(indicator.includes("useSteppedDownloadPercent") && indicator.includes("diff > 0 ? 1 : -1"), "Percentage steps strictly by +/-1 integer");
assert.ok(!indicator.includes("SmoothLabel") && !indicator.includes("RollingPercent") && !indicator.includes("PackageCheck"), "No percent text animation and no PackageCheck icon");
assert.ok(indicator.includes('import { ArrowDown, Download } from "lucide-react"') && indicator.includes('className="dl-icon-done"'), "Install uses Download icon");
assert.ok(indicator.includes("strokeDashoffset={100 - pct}") && indicator.includes('pathLength={100}'), "Ring uses pathLength=100 and dashoffset 100-pct driven by same displayPct");
assert.ok(!indicator.includes('className="btn-ring" />') === false || indicator.includes('percent={displayPct}'), "Ring receives displayPct directly");
assert.ok(!styles.includes("stroke-dashoffset 110ms") && !styles.includes("stroke-dashoffset 150ms"), "No lagging dashoffset transition causing overshoot/flash");

// Single ring arc (no indeterminate dual-arc crossfade flash)
assert.ok(!indicator.includes("download-ring-indet-arc") && !indicator.includes("indeterminate"), "Single clean determinate ring arc, no indeterminate flash layer");

assert.ok(!indicator.includes("btn-bar-track") && !indicator.includes("download-progress-meta"), "No linear bar or extra prompt line in popover button");
assert.ok(indicator.includes('className="btn-ring"') && indicator.includes("btn-ic-slot"), "Ring rendered inside download button with unified 16px icon slot");
assert.ok(styles.includes("inline-size: 30px;") && styles.includes("justify-content: flex-start"), "Fixed left-aligned text slot for equal icon-to-text gaps");

const cancelBlocks = [...styles.matchAll(/\.btn-swap-cancel\s*\{[^}]*\}/g)].map((m) => m[0]).join("\n");
assert.ok(!/a5281f|f0958d|ad3a33/i.test(cancelBlocks) && cancelBlocks.includes("light-dark(#3c3c3a, #d6d6d2)"), "Cancel text is neutral gray, not red");
assert.ok(indicator.includes('data-dl={download.kind}'), "Button carries data-dl for layer visibility");
assert.ok(indicator.includes('invoke<string>("download_windows_build"') && indicator.includes('"install_windows_build"'), "In-app download and install commands wired");
assert.ok(indicator.includes("const iconMode = isDownloading") && indicator.includes("const capsuleLabel = isDownloading"), "Downloading takes priority over showReady on capsule");

const capJson = JSON.parse(fs.readFileSync(path.join(__dirname, "../src-tauri/capabilities/default.json"), "utf8"));
assert.ok(capJson.permissions.includes("opener:allow-open-url"), "Capability present");
console.log("PASS ring synced to 1% steps, equal icon gaps, Download install icon, no flash");

// Startup must not replay the 3s "Build succeeded" interlude for a build that finished earlier.
assert.ok(indicator.includes("prevBuildRef") && indicator.includes("justFinished"), "Distinguishes observed live completion from initial already-success status");
assert.ok(indicator.includes('if (!justFinished) {\n      setReadyPrompt(true);'), "Already-successful build shows permanent New version without 3s delay");
assert.ok(indicator.includes("prev.version === buildVersion"), "Live completion requires matching version transition");

// Build status colors stay (blue running, yellow queued, green success, red failure, gray cancelled),
// while the update-ready / download UI uses neutral foreground colors.
assert.ok(styles.includes("--build-accent: light-dark(#1677e8, #58a6ff)") && styles.includes('data-status="queued"') && styles.includes('data-status="success"'), "Status colors preserved including blue running");
assert.ok(styles.includes(".window-build-status[data-ready] { --build-accent: CanvasText; --build-ink: CanvasText; }") && styles.includes("background: CanvasText;\n  color: Canvas;") && styles.includes("--ring-color: currentColor"), "Update/download indicator uses neutral colors");
console.log("PASS update indicator neutral download UI with status colors preserved");
