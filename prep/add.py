"""Read one PDF and split it into passages. The website runs this after check.py: uv run add.py <id>

Prints one JSON object per line, so the website can show how far it is."""

import json
import sys

import split
from common import EXTRACTED, PDFS, datasheet
from extract import extract


def say(**fields) -> None:
    print(json.dumps(fields), flush=True)


def main(id_: str) -> None:
    pages = extract(PDFS / f"{id_}.pdf", lambda done, total: say(page=done, pages=total))
    EXTRACTED.mkdir(parents=True, exist_ok=True)
    (EXTRACTED / f"{id_}.json").write_text(json.dumps({"datasheet": datasheet(id_), "pages": pages}, ensure_ascii=False))
    split.main(id_, quiet=True)
    say(done=True)


if __name__ == "__main__":
    main(sys.argv[1])
