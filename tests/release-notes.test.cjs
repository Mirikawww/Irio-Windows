const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("../node_modules/typescript");
const source = fs.readFileSync(path.join(__dirname, "../src/releaseNotes.ts"), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleExports = {};
new Function("exports", "require", compiled)(moduleExports, (id) => id === "@tauri-apps/api/core" ? { invoke: async () => [], isTauri: () => false } : require(id));
const { localizedReleaseNotes, preloadReleaseNotes, requestReleaseNotes } = moduleExports;
const notes = "# Irio for Windows 0.1.0-alpha.1-nightly.26122004\r\n\r\n## 简体中文\r\n\r\n- 新增了完整更新说明。\r\n- 修复了跨版本展示。\r\n\r\n## English\r\n\r\n- Added full release notes.\r\n- Fixed cross-version display.\r\n";
assert.equal(localizedReleaseNotes(notes, "zh"), "- 新增了完整更新说明。\n- 修复了跨版本展示。");
assert.equal(localizedReleaseNotes(notes, "en"), "- Added full release notes.\n- Fixed cross-version display.");
assert.equal(localizedReleaseNotes("## English\n\n### Changes\n\n- Only English\n\n## 简体中文\n\n- 只有中文", "en"), "### Changes\n\n- Only English");
assert.equal(localizedReleaseNotes("# Title\n\n- No language heading", "zh"), "- No language heading");
preloadReleaseNotes({ previousVersion: null, currentVersion: "1.0.0", manifestVersions: [] });
requestReleaseNotes({ previousVersion: null, currentVersion: "1.0.0", manifestVersions: [] }).then(
  () => { throw new Error("Expected non-desktop request to be rejected"); },
  (error) => { assert.equal(error.message, "Release notes require the desktop app"); console.log("PASS full release notes select the section matching the current interface language and reject non-desktop loading"); },
);
