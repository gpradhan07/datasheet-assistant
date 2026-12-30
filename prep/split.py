"""Split extracted pages into passages for search: uv run split.py bme280

Every passage belongs to one page. Table rows keep their column names, so a
number can be understood without seeing the rest of the table."""

import json
import re
import sys

from common import CHUNKS, EXTRACTED
from extract import CAPTION, HEADING, marks_in

TARGET = 1300  # characters in one passage
OVERLAP = 2  # lines repeated from the passage before
DOTS = re.compile(r"\s*(?:\.{5,}|(?:\. ?){5,})\s*")
# Dots to a page number. A list of ratings has the same dots, but to a value: 'Output current ..... 25 mA'.
CONTENTS = re.compile(r"(?:\.{5,}|(?:\. ){5,})[\s.]*(?:\d{1,4}|\d+-\d+|[ivx]+)?\s*$")


def row_text(columns: list[str], row: list[str]) -> str:
    """'Parameter: Supply voltage; Min: 1.71; Max: 3.6'. Neighbouring columns with
    the same value come from one wide cell, so they are written once."""
    if len(row) == 2 and all(row) and not any(columns):
        return f"{row[0]}: {row[1]}"
    parts: list[tuple[list[str], str]] = []
    before = ""
    for name, value in zip(columns, row):
        neighbour, before = before, value
        if not value or value == "-":
            continue
        if parts and neighbour == value:
            if name and name not in parts[-1][0]:
                parts[-1][0].append(name)
            continue
        parts.append(([name] if name else [], value))
    return "; ".join(f"{n}: {v}" if n and n != v else v for n, v in ((span_name(names), v) for names, v in parts))


def span_name(names: list[str]) -> str:
    """'Min to Max', and 'Input / VI to tr' for two columns under one heading."""
    if len(names) < 2:
        return "".join(names)
    first, last = names[0], names[-1]
    above, slash, _ = first.rpartition(" / ")
    return f"{first} to {last[len(above) + 3:] if slash and last.startswith(above + ' / ') else last}"


def notes_for(table: dict, title: str, rows: list[list[str]]) -> list[str]:
    """The notes that these rows point to. A value without its note can be read wrong."""
    notes = table.get("notes") or {}
    used = marks_in("\n".join([title, table.get("conditions", ""), *table["columns"], *(v for r in rows for v in r)])) if notes else set()
    return [f"Note below the table: {text}" for mark, text in notes.items() if mark in used]


def table_chunks(table: dict, section: str) -> list[dict]:
    title = table["caption"] or section
    names, general = table["columns"], table.get("conditions", "")
    if len(names) == 2 and (len(names[1]) > 60 or ". " in names[1]):
        # A sentence is not a heading. The list has none, and this was its first row.
        first = [] if table["continued"] else [names]
        table = {**table, "columns": ["", ""], "rows": first + table["rows"]}
    out, rows, size, group = [], [], 0, ""

    def flush():
        nonlocal rows, size
        if rows:
            lines = [*([f"For the whole table: {general}"] if general else []), *(t for t, _ in rows), *notes_for(table, title, [r for _, r in rows if r])]
            out.append({"kind": "table", "title": title, "section": section, "text": "\n".join(lines),
                        "table": {"columns": table["columns"], "rows": [r for _, r in rows if r]}})
        rows, size = [], 0

    for row in table["rows"]:
        filled = {v for v in row if v}
        if len(filled) == 1 and len(row) > 2 and len(next(iter(filled))) < 80:
            group = next(iter(filled))  # a heading row such as SUPPLY
            rows.append((f"[{group}]", row))
            continue
        text = row_text(table["columns"], row)
        if size and size + len(text) > TARGET:
            flush()
            if group:
                rows.append((f"[{group}]", None))
        rows.append((text, row))
        size += len(text)
    flush()
    return out


def is_item(lines: list[str], i: int) -> bool:
    """'1. Of measured value' with '2. ...' right above or below it is a list or a footnote, not a heading."""
    number = re.match(r"(\d{1,2})\.\s", lines[i])
    return bool(number) and any(0 <= j < len(lines) and re.match(rf"{int(number[1]) + step}\.\s", lines[j]) for j, step in ((i - 1, -1), (i + 1, 1)))


def text_chunks(lines: list[str], section: str, notes: tuple[str, ...] = ()) -> tuple[list[dict], str]:
    out: list[dict] = []
    current: list[str] = []
    start_section = section

    def flush(keep: int):
        nonlocal current
        text = "\n".join(current).strip()
        # A heading or caption alone matches searches but answers nothing.
        useful = [l for l in current if not HEADING.match(l) and not CAPTION.match(l)]
        if len("".join(useful)) > 40:
            out.append({"kind": "text", "title": start_section, "section": start_section, "text": text, "table": None})
        current = current[-keep:] if keep else []

    for i, line in enumerate(lines):
        heading = bool(HEADING.match(line)) and len(line) < 100 and not line.endswith(",") and not is_item(lines, i) \
            and not any(note.startswith(line) for note in notes)
        if heading and sum(map(len, current)) > 350:
            flush(0)
        if heading:
            section = re.sub(r"\s*\(continued\)$", "", line)
            if not "".join(current).strip() or sum(map(len, current)) < 60:
                start_section = section
        if sum(map(len, current)) + len(line) > TARGET:
            flush(OVERLAP)
            start_section = section
        if not current:
            start_section = section
        current.append(line)
    flush(0)
    return out, section


def passages(id_: str, pages: list[dict]) -> list[dict]:
    chunks, section, number = [], "", 0
    for page in pages:
        if page["page"] != number + 1:
            section = ""  # some pages in between are not read yet, so the section is not known
        number = page["page"]
        lines = page["text"].split("\n")
        if sum(bool(CONTENTS.search(l)) for l in lines) > 5:
            continue  # contents pages match every search but answer nothing
        lines = [DOTS.sub(" … ", l) for l in lines]
        text, section_after = text_chunks(lines, section, tuple(n for t in page["tables"] for n in t.get("notes", {}).values()))
        tables = [c for t in page["tables"] for c in table_chunks(t, section_after)]
        for n, chunk in enumerate(text + tables, 1):
            chunks.append({"id": f"{id_}-p{page['page']}-{n}", "page": page["page"], **chunk})
        section = section_after
    return chunks


def main(id_: str, quiet: bool = False) -> None:
    data = json.loads((EXTRACTED / f"{id_}.json").read_text())
    chunks = passages(id_, data["pages"])
    CHUNKS.mkdir(parents=True, exist_ok=True)
    out = {"datasheet": {**data["datasheet"], "pages": len(data["pages"])}, "chunks": chunks}
    (CHUNKS / f"{id_}.json").write_text(json.dumps(out, ensure_ascii=False))
    if quiet:
        return
    sizes = sorted(len(c["text"]) for c in chunks)
    print(f"{id_}: {len(chunks)} passages, middle size {sizes[len(sizes) // 2]}, largest {sizes[-1]} characters")


if __name__ == "__main__":
    main(sys.argv[1])
