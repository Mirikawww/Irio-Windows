import json
import re
import sys
from pathlib import Path

version, config_path, cargo_path, cargo_lock_path, package_path, npm_lock_path = sys.argv[1:]

def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))

def save_json(path, value):
    with Path(path).open("w", encoding="utf-8", newline="\n") as target:
        json.dump(value, target, ensure_ascii=False, indent=2)
        target.write("\n")

config = load_json(config_path)
config["version"] = version
save_json(config_path, config)

cargo_path = Path(cargo_path)
cargo = cargo_path.read_text(encoding="utf-8")
cargo, count = re.subn(r'(?m)^version = "[^"]+"$', f'version = "{version}"', cargo, count=1)
if count != 1:
    raise SystemExit("Could not update package version in Cargo.toml")
cargo_path.write_text(cargo, encoding="utf-8", newline="\n")

lock_path = Path(cargo_lock_path)
lock = lock_path.read_text(encoding="utf-8")
sections = lock.split("[[package]]\n")
found = False
for index, section in enumerate(sections):
    if section.startswith('name = "irio-windows-tauri"\n'):
        sections[index], count = re.subn(r'(?m)^version = "[^"]+"$', f'version = "{version}"', section, count=1)
        found = count == 1
        break
if not found:
    raise SystemExit("Could not find root package in Cargo.lock")
lock_path.write_text("[[package]]\n".join(sections), encoding="utf-8", newline="\n")

package = load_json(package_path)
package["version"] = version
save_json(package_path, package)
npm_lock = load_json(npm_lock_path)
npm_lock["version"] = version
npm_lock.setdefault("packages", {}).setdefault("", {})["version"] = version
save_json(npm_lock_path, npm_lock)
