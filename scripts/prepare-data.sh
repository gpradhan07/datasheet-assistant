#!/usr/bin/env bash
# Download, read and split every datasheet, then load the database.
set -euo pipefail
cd "$(dirname "$0")/../prep"
for id in $(uv run python -c "import json; print(*(d['id'] for d in json.load(open('../datasheets.json'))))"); do
  [ -f "../data/pdfs/$id.pdf" ] || uv run download.py "$id"
  [ -f "../data/extracted/$id.json" ] || uv run extract.py "$id"
  uv run split.py "$id"
done
cd .. && npm run --silent load
