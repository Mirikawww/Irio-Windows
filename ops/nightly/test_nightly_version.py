import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

class NightlyVersionTests(unittest.TestCase):
    def test_suffix_order_and_padding(self):
        cases = [("0.1.0", "0.1.0-nightly.26121901"), ("0.1.0-alpha.1", "0.1.0-alpha.1-nightly.26121901"), ("1.2.3-beta.4", "1.2.3-beta.4-nightly.26121912")]
        for base, expected in cases:
            sequence = "12" if expected.endswith("12") else "1"
            result = subprocess.check_output([sys.executable, str(ROOT / "ops/nightly/nightly_version.py"), base, "261219", sequence], text=True).strip()
            self.assertEqual(result, expected)

    def test_all_runtime_version_files_are_kept_in_sync(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            files = {
                "config.json": ROOT / "src-tauri/tauri.conf.json",
                "Cargo.toml": ROOT / "src-tauri/Cargo.toml",
                "Cargo.lock": ROOT / "src-tauri/Cargo.lock",
                "package.json": ROOT / "package.json",
                "package-lock.json": ROOT / "package-lock.json",
            }
            for name, source in files.items(): (root / name).write_bytes(source.read_bytes())
            version = "0.1.0-alpha.1-nightly.26121912"
            subprocess.run([sys.executable, str(ROOT / "ops/nightly/set-nightly-version.py"), version, str(root / "config.json"), str(root / "Cargo.toml"), str(root / "Cargo.lock"), str(root / "package.json"), str(root / "package-lock.json")], check=True)
            self.assertEqual(json.loads((root / "config.json").read_text())["version"], version)
            self.assertEqual(json.loads((root / "package.json").read_text())["version"], version)
            package_lock = json.loads((root / "package-lock.json").read_text())
            self.assertEqual(package_lock["version"], version)
            self.assertEqual(package_lock["packages"][""]["version"], version)
            self.assertIn(f'version = "{version}"', (root / "Cargo.toml").read_text())
            self.assertIn(f'name = "irio-windows-tauri"\nversion = "{version}"', (root / "Cargo.lock").read_text())

if __name__ == "__main__": unittest.main()
