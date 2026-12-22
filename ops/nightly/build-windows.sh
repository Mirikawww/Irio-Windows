#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export PATH="$HOME/.cargo/bin:$PATH"
APP="$HOME/irio-windows-nightly"
REPO="$APP/repo"
OUTPUT_ROOT=/srv/irio-windows-nightly/runs
NOTES_ROOT=/srv/irio-windows-nightly/notes
NOTES_CONFIG="$HOME/.config/irio-windows-nightly/notes.env"
API="https://api.relithy.space/windows-build/api/update"
RUN_ID=${1:?run id required}
RUN_NUMBER=${2:?run number required}
SEQUENCE_DATE=${3:?sequence date required}
SEQUENCE=${4:?sequence required}
INSTALLER_BUILD=${5:?installer build required}
GITHUB_TOKEN_FILE=${6:?GitHub token file required}
API_TOKEN_FILE=${7:?API token file required}
RUN_URL="https://github.com/Mirikawww/Irio-for-Windows/actions/runs/$RUN_ID"
API_TOKEN="$(cat "$API_TOKEN_FILE")"
export RUN_ID RUN_NUMBER CARGO_BUILD_JOBS=2
mkdir -p "$APP" "$OUTPUT_ROOT" "$NOTES_ROOT" "$HOME/.agents/skills/irio-windows-nightly" "$HOME/.agents/skills/irio-nightly-release-notes"
install -m 0644 "$APP/skills/irio-windows-whats-new/SKILL.md" "$HOME/.agents/skills/irio-windows-nightly/SKILL.md"
install -m 0644 "$APP/skills/nightly-release-notes/SKILL.md" "$HOME/.agents/skills/irio-nightly-release-notes/SKILL.md"
OUT="$OUTPUT_ROOT/$RUN_ID"
mkdir -p "$OUT"
chmod 755 "$OUT"
CREDENTIALS="$APP/.git-credentials-$RUN_ID"
cleanup() { rm -f "$CREDENTIALS" "$GITHUB_TOKEN_FILE" "$API_TOKEN_FILE"; }
trap cleanup EXIT
printf 'https://x-access-token:%s@github.com\n' "$(cat "$GITHUB_TOKEN_FILE")" > "$CREDENTIALS"
chmod 600 "$CREDENTIALS"
GIT_CREDENTIAL_ARGS=(-c "credential.helper=store --file=$CREDENTIALS")
update() {
  local status="$1" phase="$2" progress="$3" error="${4:-}"
  VERSION_VALUE="${VERSION:-}" SOURCE_COMMIT_VALUE="${SOURCE_COMMIT:-}" python3 - "$RUN_ID" "$RUN_NUMBER" "$RUN_URL" "$status" "$phase" "$progress" "$error" <<'PY' | curl --fail --silent --show-error --max-time 12 -H "Authorization: Bearer $API_TOKEN" -H 'Content-Type: application/json' --data-binary @- "$API"
import json,sys,os
run_id,number,url,status,phase,progress,error=sys.argv[1:]
print(json.dumps({"version":os.getenv("VERSION_VALUE") or None,"source_commit":os.getenv("SOURCE_COMMIT_VALUE") or None,"run_id":run_id,"run_number":int(number),"run_url":url,"status":status,"phase":phase,"progress":int(progress),"error":error or None},ensure_ascii=False))
PY
  printf '::notice title=Irio nightly::%s (%s%%)\n' "$phase" "$progress"
}
failed() { local code=$?; trap - ERR; update failure "Linux 交叉编译或更新日志失败" 100 "exit code $code" || true; exit "$code"; }
trap failed ERR
update running "VPS 正在拉取 main 最新代码" 5
if [[ ! -d "$REPO/.git" ]]; then
  git "${GIT_CREDENTIAL_ARGS[@]}" clone --branch main --single-branch https://github.com/Mirikawww/Irio-for-Windows.git "$REPO"
fi
git "${GIT_CREDENTIAL_ARGS[@]}" -C "$REPO" fetch --prune origin main
git -C "$REPO" reset --hard origin/main
rm -f "$CREDENTIALS" "$GITHUB_TOKEN_FILE" "$API_TOKEN_FILE"
SOURCE_COMMIT="$(git -C "$REPO" rev-parse HEAD)"
BASE_VERSION="$(python3 - "$REPO/src-tauri/tauri.conf.json" <<'PY'
import json,sys
print(json.load(open(sys.argv[1],encoding="utf-8"))["version"])
PY
)"
VERSION="$(python3 "$REPO/ops/nightly/nightly_version.py" "$BASE_VERSION" "$SEQUENCE_DATE" "$SEQUENCE")"
python3 "$REPO/ops/nightly/set-nightly-version.py" "$VERSION" "$REPO/src-tauri/tauri.conf.json" "$REPO/src-tauri/Cargo.toml" "$REPO/src-tauri/Cargo.lock" "$REPO/package.json" "$REPO/package-lock.json"
update running "正在生成中英文更新日志与 What's New" 12
if [[ ! -f "$NOTES_CONFIG" ]]; then echo "Missing $NOTES_CONFIG with NIGHTLY_NOTES_API_URL, NIGHTLY_NOTES_API_KEY and NIGHTLY_NOTES_MODEL" >&2; exit 78; fi
chmod 600 "$NOTES_CONFIG"
set -a
source "$NOTES_CONFIG"
set +a
python3 "$REPO/ops/nightly/generate-nightly-notes.py" "$REPO" "$VERSION" "$SOURCE_COMMIT" "$OUT/notes"
unset NIGHTLY_NOTES_API_KEY
install -m 0644 "$OUT/notes/releases.json" "$REPO/src/releases/whats-new.json"
install -m 0644 "$OUT/notes/whats-new.json" "$NOTES_ROOT/$VERSION.json"
install -m 0644 "$OUT/notes/release-notes.md" "$OUT/$VERSION.md"
install -m 0644 "$OUT/notes/release-notes.md" "$NOTES_ROOT/$VERSION.md"
update running "正在安装前端依赖与 Rust 交叉编译工具" 18
cd "$REPO"
if ! command -v rustup >/dev/null 2>&1; then curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal; fi
source "$HOME/.cargo/env"
npm ci
rm -rf src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis
if ! command -v cargo-xwin >/dev/null 2>&1; then cargo install --locked cargo-xwin; fi
export PATH="$HOME/.cargo/bin:$PATH"
rustup target add x86_64-pc-windows-msvc
update running "正在构建 Windows Release 二进制" 28
npm run tauri -- build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis
EXE="$REPO/src-tauri/target/x86_64-pc-windows-msvc/release/irio-windows-tauri.exe"
test -s "$EXE"
setup=("$(dirname "$EXE")"/bundle/nsis/*-setup.exe)
[[ ${#setup[@]} == 1 ]]
install -m 0644 "${setup[0]}" "$OUT/Irio for Windows-$VERSION.exe"
install -m 0644 "$EXE" "$OUT/irio-windows-tauri.exe"
install -m 0644 "$REPO/src/releases/whats-new.json" "$OUT/whats-new.json"
python3 - "$OUT/build.json" "$VERSION" "$SOURCE_COMMIT" "$RUN_ID" "$RUN_NUMBER" "$SEQUENCE_DATE" "$SEQUENCE" "$INSTALLER_BUILD" <<'PY'
import json,sys
path,version,commit,run_id,run_number,date,sequence,installer_build=sys.argv[1:]
with open(path,"w",encoding="utf-8") as f: json.dump({"version":version,"source_commit":commit,"run_id":run_id,"run_number":int(run_number),"sequence_date":date,"sequence":int(sequence),"installer_build":int(installer_build)},f); f.write("\n")
PY
chmod 644 "$OUT/build.json"
update running "Linux 交叉编译完成，等待 Actions 制作 MSI" 55
