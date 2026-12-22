"""Write the one settings password into public/validation_settings.json.

The password is read from the SETTINGS_PASSWORD environment variable and only a salted
SHA-256 check value is stored, the same one the website verifies (src/lib/settings-lock.ts).

    SETTINGS_PASSWORD=... python scripts/set_settings_password.py
"""
import hashlib
import json
import os
import secrets
import sys
from pathlib import Path

FILE = Path(__file__).resolve().parent.parent / "public" / "validation_settings.json"


def main() -> int:
    password = os.environ.get("SETTINGS_PASSWORD", "")
    if len(password) < 6:
        print("Set SETTINGS_PASSWORD to a password of at least 6 characters.")
        return 1
    data = json.loads(FILE.read_text(encoding="utf-8"))
    salt = secrets.token_hex(16)
    digest = hashlib.sha256(f"{salt}:{password}".encode("utf-8")).hexdigest()
    data["lock"] = {"salt": salt, "digest": digest}
    FILE.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Password check value written to {FILE}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
