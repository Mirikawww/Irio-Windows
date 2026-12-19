#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) == 0 ]] || { echo "Run this dependency setup with sudo." >&2; exit 1; }
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends build-essential clang llvm lld pkg-config libssl-dev libayatana-appindicator3-dev ca-certificates curl git python3
printf '\nRequired Windows cross-build host tools installed. Rustup and cargo-xwin install under the unprivileged nightly user on first build.\n'
