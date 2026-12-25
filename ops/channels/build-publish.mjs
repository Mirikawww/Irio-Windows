#!/usr/bin/env node
// Build a Stable (release) or Beta (prerelease) MSI locally on Windows and publish it
// to relithy.space. Nightly stays on the VPS / GitHub Actions pipeline.
// Usage:
//   set WINDOWS_BUILD_TOKEN=...
//   node ops/channels/build-publish.mjs release [--version 0.1.0] [--notes-zh "..."] [--notes-en "..."]
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const API = "https://api.relithy.space";
const token = (process.env.WINDOWS_BUILD_TOKEN || "").trim();
if (!token) {
  console.error("WINDOWS_BUILD_TOKEN environment variable is required.");
  process.exit(2);
}

const args = process.argv.slice(2);
const channel = args[0];
if (channel !== "release" && channel !== "prerelease") {
  console.error("Usage: node ops/channels/build-publish.mjs <release|prerelease> [--version v] [--notes-zh text] [--notes-en text]");
  process.exit(2);
}
function flag(name) {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
}

function compareSemver(a, b) {
  const pa = String(a).split("+")[0].split("-");
  const pb = String(b).split("+")[0].split("-");
  const ca = pa[0].split(".").map(Number), cb = pb[0].split(".").map(Number);
  for (let i = 0; i < 3; i++) if (ca[i] !== cb[i]) return ca[i] > cb[i] ? 1 : -1;
  if (pa.length === 1 && pb.length === 1) return 0;
  if (pa.length === 1) return 1;
  if (pb.length === 1) return -1;
  const sa = pa.slice(1).join(".").split("."), sb = pb.slice(1).join(".").split(".");
  for (let i = 0; i < Math.max(sa.length, sb.length); i++) {
    if (sa[i] === undefined) return -1;
    if (sb[i] === undefined) return 1;
    if (sa[i] === sb[i]) continue;
    const na = /^\d+$/.test(sa[i]), nb = /^\d+$/.test(sb[i]);
    if (na && nb) return Number(sa[i]) > Number(sb[i]) ? 1 : -1;
    if (na) return -1;
    if (nb) return 1;
    return sa[i] > sb[i] ? 1 : -1;
  }
  return 0;
}

function validVersionForChannel(value) {
  if (channel === "release") return /^\d+\.\d+\.\d+$/.test(value);
  return /^\d+\.\d+\.\d+-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*$/.test(value) && !value.split("-")[1].startsWith("nightly.");
}

function readHeadCommit() {
  try {
    const head = fs.readFileSync(path.join(rootDir, ".git", "HEAD"), "utf8").trim();
    if (head.startsWith("ref:")) {
      const ref = head.slice(4).trim();
      const refPath = path.join(rootDir, ".git", ref);
      if (fs.existsSync(refPath)) return fs.readFileSync(refPath, "utf8").trim();
      const packed = fs.readFileSync(path.join(rootDir, ".git", "packed-refs"), "utf8");
      for (const line of packed.split(/\r?\n/)) {
        if (line.endsWith(" " + ref)) return line.split(" ")[0];
      }
    }
    if (/^[0-9a-f]{40}$/i.test(head)) return head.toLowerCase();
  } catch { /* fall back below */ }
  return "0".repeat(40);
}

async function apiRequest(method, route, body, extraHeaders = {}, rawBody = false) {
  const headers = { Authorization: "Bearer " + token, ...extraHeaders };
  let payload = body;
  if (body !== undefined && body !== null && !rawBody) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const response = await fetch(API + route, {
    method, headers, body: payload, signal: AbortSignal.timeout(15 * 60 * 1000),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${route} failed with HTTP ${response.status}: ${text.slice(0, 300)}`);
  }
  return text ? JSON.parse(text) : {};
}

const tauriConfPath = path.join(rootDir, "src-tauri", "tauri.conf.json");
const baseVersion = JSON.parse(fs.readFileSync(tauriConfPath, "utf8")).version;
const core = baseVersion.split("-")[0];

let version = flag("--version");
if (!version) {
  const status = await fetch(`${API}/windows-build/api/status?channel=${channel}`).then((r) => r.json());
  const latestVersion = status?.latest?.version;
  if (channel === "release") {
    version = core;
    if (latestVersion && compareSemver(latestVersion, version) >= 0) {
      const parts = latestVersion.split(".").map(Number);
      version = `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
    }
  } else {
    const escCore = core.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = typeof latestVersion === "string" ? new RegExp("^" + escCore + "-beta\\.(\\d+)$").exec(latestVersion) : null;
    const nextSeq = match ? Number(match[1]) + 1 : 1;
    version = `${core}-beta.${nextSeq}`;
  }
}
if (!validVersionForChannel(version)) {
  console.error(`Invalid ${channel} version: ${version}`);
  process.exit(2);
}

const sourceCommit = readHeadCommit();
const runId = "local-" + Date.now().toString(36) + "-" + crypto.randomBytes(4).toString("hex");
console.log(`[${channel}] Preparing version ${version} (run_id=${runId}, commit=${sourceCommit})`);

const reserved = await apiRequest("POST", "/windows-build/api/start", {
  run_id: runId, run_number: 0, channel, version,
});
const installerBuild = Math.max(Number(reserved.build.installer_build) || 1, Number(core.split(".")[2]) || 0);
if (installerBuild > 65535) throw new Error("WiX build version number exhausted");
const wixVersion = `${core.split(".")[0]}.${core.split(".")[1]}.${installerBuild}`;

const versionFiles = [
  "src-tauri/tauri.conf.json",
  "src-tauri/Cargo.toml",
  "src-tauri/Cargo.lock",
  "package.json",
  "package-lock.json",
];
const originals = new Map(versionFiles.map((rel) => [rel, fs.readFileSync(path.join(rootDir, rel))]));
const backupDir = path.join(rootDir, "work", "channel-version-backup-" + runId);
fs.mkdirSync(backupDir, { recursive: true });
for (const [rel, buf] of originals) fs.writeFileSync(path.join(backupDir, rel.replace(/[\\/]/g, "__")), buf);

function restoreOriginals() {
  for (const [rel, buf] of originals) fs.writeFileSync(path.join(rootDir, rel), buf);
  for (const [rel, buf] of originals) {
    const after = fs.readFileSync(path.join(rootDir, rel));
    if (!after.equals(buf)) throw new Error("Failed to restore original content of " + rel);
  }
}

async function postProgress(status, phase, progress, error = null) {
  try {
    await apiRequest("POST", "/windows-build/api/update", { run_id: runId, status, phase, progress, version, source_commit: sourceCommit, error });
  } catch (e) {
    console.warn("Progress report skipped:", e.message);
  }
}

try {
  const conf = JSON.parse(originals.get("src-tauri/tauri.conf.json").toString("utf8"));
  conf.version = version;
  conf.bundle.windows.wix.version = wixVersion;
  fs.writeFileSync(tauriConfPath, JSON.stringify(conf, null, 2) + "\n");

  const cargoPath = path.join(rootDir, "src-tauri", "Cargo.toml");
  let cargo = originals.get("src-tauri/Cargo.toml").toString("utf8").replace(/^version = "[^"]+"/m, `version = "${version}"`);
  fs.writeFileSync(cargoPath, cargo);

  const lockPath = path.join(rootDir, "src-tauri", "Cargo.lock");
  let lock = originals.get("src-tauri/Cargo.lock").toString("utf8");
  const sections = lock.split("[[package]]");
  const idx = sections.findIndex((sec) => /name = "irio-windows-tauri"\r?\n/.test(sec));
  if (idx < 0) throw new Error("Root package not found in Cargo.lock");
  sections[idx] = sections[idx].replace(/version = "[^"]+"/, `version = "${version}"`);
  fs.writeFileSync(lockPath, sections.join("[[package]]"));

  const pkgPath = path.join(rootDir, "package.json");
  const pkg = JSON.parse(originals.get("package.json").toString("utf8"));
  pkg.version = version;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");

  const pkgLockPath = path.join(rootDir, "package-lock.json");
  const pkgLock = JSON.parse(originals.get("package-lock.json").toString("utf8"));
  pkgLock.version = version;
  if (pkgLock.packages && pkgLock.packages[""]) pkgLock.packages[""].version = version;
  fs.writeFileSync(pkgLockPath, JSON.stringify(pkgLock, null, 2) + "\n");

  const buildStartedAt = Date.now();
  await postProgress("running", "本机正在构建 " + (channel === "release" ? "Stable" : "Beta") + " 安装包", 30);
  await new Promise((resolve, reject) => {
    const child = spawn("npm run tauri -- build --bundles msi", {
      cwd: rootDir, shell: true, stdio: "inherit", env: process.env,
    });
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error("tauri build exited with code " + code)));
    child.on("error", reject);
  });

  const msiDir = path.join(rootDir, "src-tauri", "target", "release", "bundle", "msi");
  const candidates = fs.readdirSync(msiDir).filter((name) => {
    const full = path.join(msiDir, name);
    return name.toLowerCase().endsWith(".msi") && name.includes(version) && fs.statSync(full).mtimeMs >= buildStartedAt - 60000;
  });
  if (candidates.length !== 1) {
    throw new Error(`Expected exactly one MSI for ${version} in ${msiDir}, found: ${candidates.join(", ")}`);
  }
  const artifactName = `Irio for Windows-${version}.msi`;
  const outDir = path.join(rootDir, "work", "channel-releases");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, artifactName);
  fs.copyFileSync(path.join(msiDir, candidates[0]), outPath);
  const bytes = fs.readFileSync(outPath);
  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");

  await postProgress("running", "正在上传 MSI 到 relithy.space", 92);
  await apiRequest("PUT", "/windows-build/api/upload/" + encodeURIComponent(artifactName), bytes, {
    "Content-Type": "application/octet-stream",
    "X-Build-Id": runId,
    "X-Artifact-SHA256": sha256,
    "X-Version": version,
    "X-Source-Commit": sourceCommit,
  }, true);

  const label = channel === "release" ? "Stable" : "Beta";
  const notesZh = flag("--notes-zh") || `- 发布 Irio for Windows ${label} 渠道版本 ${version}`;
  const notesEn = flag("--notes-en") || `- Irio for Windows ${label} channel release ${version}.`;
  const markdown = `# Irio for Windows ${version}\n\n## 简体中文\n\n${notesZh.trim()}\n\n## English\n\n${notesEn.trim()}\n`;
  await apiRequest("PUT", "/windows-build/api/notes/" + encodeURIComponent(version), {
    markdown, whatsNew: { version, features: [] },
  });

  const published = await fetch(`${API}/windows-update?channel=${channel}`).then((r) => r.json());
  if (published?.release?.version !== version) {
    throw new Error("Published metadata verification failed: " + JSON.stringify(published));
  }
  console.log("[OK] Published", JSON.stringify(published.release, null, 2));
  console.log("[OK] Local MSI copy:", outPath);
} catch (error) {
  await postProgress("failure", "本机打包或上传失败", 100, String(error?.message || error).slice(0, 500));
  throw error;
} finally {
  restoreOriginals();
  fs.rmSync(backupDir, { recursive: true, force: true });
  console.log("[OK] Restored original version files in working tree");
}