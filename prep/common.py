"""Paths and the datasheet list, shared by the preparation scripts."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PDFS = ROOT / "data" / "pdfs"
EXTRACTED = ROOT / "data" / "extracted"
CHUNKS = ROOT / "data" / "chunks"
REVIEW = ROOT / "data" / "review"
ADDED = ROOT / "data" / "added"  # one file for each datasheet added on the website


def datasheet(id_: str) -> dict:
    for sheet in json.loads((ROOT / "datasheets.json").read_text()):
        if sheet["id"] == id_:
            return sheet
    if (ADDED / f"{id_}.json").exists():
        return json.loads((ADDED / f"{id_}.json").read_text())
    raise SystemExit(f"No datasheet called '{id_}' in datasheets.json")
