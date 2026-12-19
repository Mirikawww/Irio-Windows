import re
import sys

VERSION_PATTERN = re.compile(r"^(?P<base>\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$")
DATE_PATTERN = re.compile(r"^\d{6}$")


def nightly_version(base_version: str, date_code: str, sequence: int) -> str:
    if not DATE_PATTERN.fullmatch(date_code) or sequence < 1:
        raise ValueError("date must be YYMMDD and sequence must be positive")
    clean = re.sub(r"-nightly\.\d{8}$", "", base_version)
    if not VERSION_PATTERN.fullmatch(clean):
        raise ValueError(f"unsupported base version: {base_version}")
    return f"{clean}-nightly.{date_code}{sequence:02d}"


if __name__ == "__main__":
    print(nightly_version(sys.argv[1], sys.argv[2], int(sys.argv[3])))
