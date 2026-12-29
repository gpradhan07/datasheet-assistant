"""Download a datasheet from its maker: uv run download.py bme280"""

import hashlib
import sys
import urllib.request

from common import PDFS, datasheet


def main(id_: str) -> None:
    sheet = datasheet(id_)
    request = urllib.request.Request(sheet["url"], headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=90) as response:
        data = response.read()
    if not data.startswith(b"%PDF"):
        raise SystemExit("The link did not return a PDF. The maker may have moved it.")
    # A new revision can move answers to other pages, which would break the test questions.
    if hashlib.sha256(data).hexdigest() != sheet["sha256"]:
        raise SystemExit("The maker's PDF has changed. Check the new revision, then update datasheets.json.")
    PDFS.mkdir(parents=True, exist_ok=True)
    (PDFS / f"{id_}.pdf").write_bytes(data)
    print(f"Saved {id_}.pdf ({len(data) / 1e6:.1f} MB)")


if __name__ == "__main__":
    main(sys.argv[1])
