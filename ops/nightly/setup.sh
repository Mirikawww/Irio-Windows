#!/bin/bash
set -euo pipefail
cd /home/mirikawww/irio-windows-nightly
bash install-vps-dependencies.sh
apt-get install -y nsis cmake nasm
if ! id irionightly >/dev/null 2>&1; then useradd -m -s /bin/bash irionightly; fi
home=/home/irionightly
install -d -m700 -o irionightly -g irionightly "$home/.ssh" "$home/.config/irio-windows-nightly"
key="restrict $(cat actions.pub)"
touch "$home/.ssh/authorized_keys"
grep -Fxq "$key" "$home/.ssh/authorized_keys" || echo "$key" >> "$home/.ssh/authorized_keys"
chmod 600 "$home/.ssh/authorized_keys"
chown irionightly:irionightly "$home/.ssh/authorized_keys"
bash /home/mirikawww/irio-model-api/deploy-nightly.sh