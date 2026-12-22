# Irio for Windows nightly builds

The scheduled GitHub workflow runs daily at 14:00 Asia/Shanghai (`0 6 * * *`) and can also be started manually. The workflow calls the VPS API to reserve a local-day sequence, then the VPS fetches the latest `main` commit and performs the Windows-targeted Tauri Release cross-build. GitHub Actions takes the versioned executable and matching local release-versions manifest (`whats-new.json`) to a Windows runner and creates the MSI there. The MSI, generated bilingual Markdown draft, source commit, SHA-256 and result status are returned to the VPS.

Tauri's Windows documentation confirms that MSI generation requires Windows. Linux cross-compilation uses `cargo-xwin` with `x86_64-pc-windows-msvc` and produces NSIS. Windows Actions runs Tauri's bundle-only MSI phase against that exact executable. No update-check implementation in the Tauri client is changed. The public `/windows-update` endpoint only exposes read-only metadata for future client integration.

## Daily version and sequence

The VPS API atomically increments the build counter when a workflow starts. It resets the counter using Asia/Shanghai calendar date. A workflow retry has a new run-attempt identifier and receives a new number. Failed attempts keep their number. The release version has the form `<base>-nightly.YYMMDDNN`, where `NN` has a minimum width of two digits. Existing prerelease text such as `-alpha.1` or `-beta.2` stays before the nightly suffix. MSI's numeric ProductVersion is separately derived for Windows Installer upgrades.

## VPS prerequisites

The VPS account used for cross-compilation needs Git, Node.js 22.12+, npm, stable Rust, rustup, Python 3, `curl`, `flock`, `libayatana-appindicator3-dev`, `cargo-xwin` (installed on first run when absent), the `x86_64-pc-windows-msvc` Rust target, LLVM's `lld` and `llvm-rc` tools, and C/C++ build tools if any dependency build script requires them. The account needs read/write access to its VPS nightly checkout and a shared public MSI/notes/artifact directory. The app is built headlessly. The Windows MSI is not codesigned by this workflow. A privileged VPS setup installs LLVM/LLD and prepares the shared artifact directory. The unprivileged `irionightly` build account installs Rustup and cargo-xwin under its own home.

## Secrets

Set these repository Actions secrets before enabling the schedule:

- `VPS_HOST`, `VPS_PORT` (optional, defaults to `22222`), `VPS_USER`
- `VPS_SSH_KEY` and `VPS_KNOWN_HOSTS` for a dedicated, pinned-host VPS account with access only to the nightly build/artifact paths
- `WINDOWS_BUILD_API_TOKEN`, a random bearer token shared with the VPS model API service

On the VPS, configure `/home/irionightly/.config/irio-windows-nightly/notes.env` mode `0600` with `NIGHTLY_NOTES_API_URL`, `NIGHTLY_NOTES_API_KEY` and `NIGHTLY_NOTES_MODEL`. Use the provider's OpenAI-compatible Responses endpoint. Never commit credentials or echo them in action logs. The API key is not required until the owner chooses a text API. The nightly workflow fails closed when notes cannot be generated, and the MSI step is skipped.

## Generated release notes

Before compilation the VPS reads commit subjects and diff summaries from the previous successful build to the exact source commit, then calls the configured text API for bilingual Markdown and the cloud What's New JSON resource. It checks the response structure and supported feature preview IDs. The generated cloud resource is published at `GET /windows-build/notes/<version>.json`; the local `src/releases/whats-new.json` bundled into the MSI contains only the version record. The Markdown draft accompanies the executable into the Windows packaging job, which packages the local version manifest with the MSI. It does not commit generated notes to `main`, create tags or publish a GitHub Release. The VPS keeps per-build Markdown drafts and cloud resources at its notes endpoint. Review and polish generated copy before treating it as official release notes.

Use `ops/nightly/skills/irio-windows-whats-new/SKILL.md` for the existing What's New structure and `ops/nightly/skills/nightly-release-notes/SKILL.md` for generation and validation rules. Actions transfers both guides into the VPS owner's OpenCode skill directory on each run.

## Progress and public API

`GET /windows-build` serves the concise build-status page. `GET /windows-build/api/status` returns live progress and the latest successful MSI metadata. Authenticated Actions posts a run reservation to `POST /windows-build/api/start` and progress to `POST /windows-build/api/update`. `GET /windows-build/artifacts/<filename>` downloads the MSI, `GET /windows-build/notes/<version>.md` reads its generated Markdown draft, and `GET /windows-build/notes/<version>.json` serves its cloud What's New resource. `GET /windows-update` returns the latest successful nightly version, MSI URL, SHA-256, source commit and published timestamp. It intentionally does not implement or change client-side update checks.

The model API continues to listen on loopback port 9135. Nightly API state remains owner-only on the VPS, and artifacts are served from a separate shared directory. Caddy routes only the specified paths inside the existing `api.relithy.space` site.
