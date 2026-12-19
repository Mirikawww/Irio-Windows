const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const config = JSON.parse(read("src-tauri/tauri.conf.json"));
assert.equal(config.productName, "Irio for Windows");
assert.equal(config.app.windows[0].title, "Irio for Windows");
assert.equal(config.identifier, "com.irio.tauri");
assert.equal(config.mainBinaryName, "irio-windows-tauri");
for (const file of ["src/AboutSettings.tsx", "src-tauri/src/lib.rs", "src-tauri/src/release_activity.rs"]) {
  const source = read(file);
  assert(source.includes("Mirikawww/Irio-for-Windows"), file);
  assert(!source.includes("Mirikawww/Irio-Windows"), file);
}
assert(read("index.html").includes("<title>Irio for Windows</title>"));
assert(read("src-tauri/src/app_tray.rs").includes("打开 Irio for Windows"));
console.log("PASS product branding and repository URLs preserve application identity");
