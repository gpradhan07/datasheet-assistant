"""Read a datasheet PDF into page-numbered text and tables: uv run extract.py bme280

Tables are drawn in two ways, and each needs its own method:
- ruled: cells are separated by lines. pdfplumber finds these.
- shaded: cells are coloured boxes separated by white gaps. Every connected
  coloured area is one cell, so cells are rebuilt from the colouring.
"""

import io
import json
import pickle
import re
import sys
import unicodedata
import zlib
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pdfplumber
from pdfplumber.utils.exceptions import PdfminerException

from common import EXTRACTED, PDFS, datasheet

WORKERS = 3  # leaves one core free for the rest of the Mac

SYMBOLS = {
    # Symbol-font characters that have no meaning outside their font.
    "\uf0e0": "→", "\uf084": "•", "\uf0b7": "•",
    # Lookalikes that would stop a search from matching: ohm, micro, delta.
    "\u2126": "\u03a9", "\u03bc": "\u00b5", "\u2206": "\u0394",
}
# The Symbol font has no Latin letters. Older PDFs only give the key of a sign, so "100 µA" would read "100 mA".
GREEK = dict(zip("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz", "ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖαβχδεφγηιϕκλµνοπθρστυϖωξψζ"))
SIGNS = {0x2D: "−", 0xA3: "≤", 0xA5: "∞", 0xAC: "←", 0xAE: "→", 0xB0: "°", 0xB1: "±", 0xB3: "≥", 0xB4: "×", 0xB7: "•", 0xB8: "÷", 0xB9: "≠", 0xBB: "≈", 0xBC: "…", 0xD6: "√"}
SYMBOL_FONT = re.compile(r"^(?:[A-Z]{6}\+)?Symbol(?:MT|Std|PS|Neu)?(?:[,-].*)?$")
SUPERSCRIPT = str.maketrans("0123456789+-−", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻")
NUMBER = re.compile(r"^[±+\-−–~<>≤≥]?\s*\d[\d\s.,]*$")
CAPTION = re.compile(r"^Table\s+\d+\s*[:.]?\s*\S")
HEADING = re.compile(r"^(\d{1,2}|[A-Z])(\.\d{1,3}){0,5}\.?\s+(?![A-Z]\s|[kKMG]?(?:Hz|[ABVW])\b)[A-Z][^.]{2,90}$|\(continued\)$")
KIND_OF_TABLE = re.compile(r"\b(?:ratings?|characteristics|operating conditions|specifications?)\b", re.I)
VALUE_COLUMN = re.compile(r"^(min|typ|nom|max|value|unit)s?\b|^(minimum|typical|nominal|maximum)\b", re.I)


# ---------- characters and lines ----------

def from_symbol_font(text: str) -> str:
    """What a character of the Symbol font looks like on the page."""
    cid = re.fullmatch(r"\(cid:(\d+)\)", text)
    if not cid and len(text) != 1:
        return text
    code = int(cid[1]) if cid else ord(text) - 0xF000 if 0xF000 <= ord(text) <= 0xF0FF else ord(text)
    if text == "‡":
        return "≥"  # the same key in the standard set of letters
    return GREEK.get(chr(code)) or SIGNS.get(code) or (chr(code) if 0x20 <= code < 0x7F else text)


def clean_chars(chars: list[dict]) -> list[dict]:
    """Fix symbol fonts and doubled maths letters, and tie subscripts and
    superscripts to the line of the letter they belong to."""
    out = []
    for c in chars:
        text = from_symbol_font(c["text"]) if SYMBOL_FONT.match(c["fontname"]) else c["text"]
        text = "□" if text.startswith("(cid:") else SYMBOLS.get(text, text)  # a letter the PDF does not name
        # Some maths fonts report each letter twice, as one two-letter character.
        if len(text) == 2 and text[0] == text[1] and ord(text[0]) > 0xFFFF:
            text = unicodedata.normalize("NFKC", text[0])
        out.append({"text": text, "x0": c["x0"], "x1": c["x1"], "top": c["top"], "bottom": c["bottom"],
                    "size": c["size"], "font": c["fontname"], "upright": c["upright"], "line": c["bottom"], "small": False})
    level = [c for c in out if c["upright"] and c["text"].strip()]
    buckets: dict[int, list[dict]] = {}
    for c in level:
        for b in range(int(c["top"] // 10), int(c["bottom"] // 10) + 1):
            buckets.setdefault(b, []).append(c)
    runs: list[list[dict]] = []
    for c in sorted(level, key=lambda c: (round(c["bottom"], 1), c["x0"])):
        last = runs[-1][-1] if runs else None
        if last and abs(last["bottom"] - c["bottom"]) < 0.6 and abs(last["size"] - c["size"]) < 0.6 \
                and -1 < c["x0"] - last["x1"] < 0.25 * c["size"]:
            runs[-1].append(c)
        else:
            runs.append([c])
    for run in runs:
        size, x0, x1 = run[0]["size"], run[0]["x0"], run[-1]["x1"]
        middle = (run[0]["top"] + run[0]["bottom"]) / 2
        host, best = None, 99.0
        for h in buckets.get(int(middle // 10), []):
            if size >= 0.85 * h["size"] or not h["top"] - 0.3 * size <= middle <= h["bottom"] + 0.35 * size:
                continue
            after, before = x0 - h["x1"], h["x0"] - x1
            gap = after if -1.5 <= after < 0.35 * h["size"] else before + 1 if -1 <= before < 0.35 * h["size"] else 99
            if gap < best:
                host, best = h, gap
        if host:
            raised = host["bottom"] - run[0]["bottom"] > 0.15 * host["size"] and "Math" not in host["font"]
            for c in run:
                c["line"], c["small"] = host["bottom"], True
                if raised:
                    c["text"] = c["text"].translate(SUPERSCRIPT)
    return out


def lines_of(chars: list[dict]) -> list[dict]:
    """Upright characters as lines of text, top to bottom."""
    rows: list[list[dict]] = []
    for c in sorted((c for c in chars if c["upright"] and c["text"].strip()), key=lambda c: c["line"]):
        if rows and c["line"] - rows[-1][0]["line"] < 3:
            rows[-1].append(c)
        else:
            rows.append([c])
    spaces = [c for c in chars if c["upright"] and not c["text"].strip()]
    lines = []
    for row in rows:
        row.sort(key=lambda c: c["x0"])
        top, bottom = min(c["top"] for c in row), max(c["bottom"] for c in row)
        gaps = [(s["x0"] + s["x1"]) / 2 for s in spaces if top - 1 <= (s["top"] + s["bottom"]) / 2 <= bottom + 1]
        text, words, start = row[0]["text"], [], row[0]
        word = row[0]["text"]
        for a, b in zip(row, row[1:]):
            wide = b["x0"] - a["x1"] > (0.2 if not b["small"] else 0.35) * max(a["size"], b["size"])
            typed = b["x0"] - a["x1"] > 0.05 * a["size"] and any(a["x1"] - 0.5 <= g <= b["x0"] + 0.5 for g in gaps)
            if wide or typed:
                words.append({"text": word, "x0": start["x0"], "x1": a["x1"]})
                word, start = "", b
                text += " "
            text += b["text"]
            word += b["text"]
        words.append({"text": word, "x0": start["x0"], "x1": row[-1]["x1"]})
        lines.append({"text": text, "top": top, "bottom": bottom, "words": words,
                      "small_start": row[0]["small"] or len(row) == 1 and row[0]["size"] < 8, "small_end": row[-1]["small"]})
    return lines


def straight(side: list[list[dict]]) -> bool:
    """Do most of these lines start at the same place?"""
    starts = [words[0]["x0"] for words in side]
    return max(sum(abs(a - b) < 3 for b in starts) for a in starts) >= 0.6 * len(starts)


def side_by_side(lines: list[dict], width: float) -> tuple[float, float, float] | None:
    """Two columns of running text: where they part, and the height they cover.
    A list of names and descriptions, or of parameters and values, has a gap in the
    middle too, but must stay together. So the parting has to be near the middle of the
    page, the left side has to hold sentences, the right side must not be mostly
    values, and neither may have further gaps.
    Short lines are columns too when their heights differ: then many lines stand on one side
    only, on both sides, and each side has a straight edge. In a list the two sides share a line."""
    best, found = 7, None
    for x in range(int(0.4 * width), int(0.65 * width), 4):
        run: list[tuple[dict, list[dict], list[dict]]] = []
        for line in [*lines, None]:
            left = [w for w in line["words"] if w["x1"] <= x - 3] if line else []
            right = [w for w in line["words"] if w["x0"] >= x + 3] if line else []
            if line and len(left) + len(right) == len(line["words"]):
                run.append((line, left, right))
                continue
            both = [(a, b) for _, a, b in run if a and b]
            if len(both) > best:
                sizes = [sorted(len(side[k]) for side in both)[len(both) // 2] for k in (0, 1)]
                torn = sum(any(b["x0"] - a["x1"] > 14 for a, b in zip(side, side[1:])) for pair in both for side in pair)
                values = sum(len(b) <= 3 and bool(re.match(r"[±<>≤≥+\-−–]?\d", b[0]["text"])) for _, b in both)
                if sizes[0] >= 4 and sizes[1] >= 3 and values <= 0.3 * len(both) and torn <= 0.15 * len(both):
                    best, found = len(both), (float(x), run[0][0]["top"], run[-1][0]["bottom"])
            alone = [[side for side, other in sides if side and not other]
                     for sides in ([(a, b) for _, a, b in run], [(b, a) for _, a, b in run])]
            if min(map(len, alone)) >= 8 and sum(map(len, alone)) > max(best, len(both)):
                if all(straight([pair[k + 1] for pair in run if pair[k + 1]]) for k in (0, 1)):
                    best, found = sum(map(len, alone)), (float(x), run[0][0]["top"], run[-1][0]["bottom"])
            run = []
    return found


def text_of(chars: list[dict], width: float = 0) -> str:
    lines = lines_of(chars)
    parted = side_by_side(lines, width) if width else None
    if parted:
        x, top, bottom = parted
        middle = lambda c: (c["top"] + c["bottom"]) / 2
        parts = [[c for c in chars if middle(c) < top],
                 [c for c in chars if top <= middle(c) <= bottom and c["x0"] < x],
                 [c for c in chars if top <= middle(c) <= bottom and c["x0"] >= x],
                 [c for c in chars if middle(c) > bottom]]
        return "\n".join(filter(None, map(text_of, parts)))
    text = "\n".join(line["text"] for line in lines)
    return "\n".join(filter(None, [text, *turned(chars)]))


def turned(chars: list[dict]) -> list[str]:
    """Text turned on its side (chart axes, narrow headings) reads bottom to top."""
    columns: dict[int, list[dict]] = {}
    for c in chars:
        if not c["upright"]:
            columns.setdefault(round(c["x0"] / 4), []).append(c)
    return ["".join(c["text"] for c in sorted(column, key=lambda c: -c["top"])).strip() for column in columns.values()]


def inside(c: dict, box: tuple) -> bool:
    x, y = (c["x0"] + c["x1"]) / 2, (c["top"] + c["bottom"]) / 2
    return box[0] <= x <= box[2] and box[1] <= y <= box[3]


# ---------- finding cells ----------

def brightness(color) -> float:
    if isinstance(color, (int, float)):
        return float(color)
    if color and len(color) == 3 and all(isinstance(v, (int, float)) for v in color):
        return sum(color) / 3
    return 1.0


def connected(boxes: list[tuple], gap: float) -> list[list[int]]:
    """Group boxes that touch, or nearly touch, each other."""
    parent = list(range(len(boxes)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i, a in enumerate(boxes):
        for j in range(i):
            b = boxes[j]
            if a[0] <= b[2] + gap and b[0] <= a[2] + gap and a[1] <= b[3] + gap and b[1] <= a[3] + gap:
                parent[root(i)] = root(j)
    groups: dict[int, list[int]] = {}
    for i in range(len(boxes)):
        groups.setdefault(root(i), []).append(i)
    return list(groups.values())


def union(boxes: list[tuple]) -> tuple:
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def shaded_tables(page) -> list[dict]:
    fills = [
        ((r["x0"], r["top"], r["x1"], r["bottom"]), brightness(r["non_stroking_color"]))
        for r in page.rects
        if r["fill"] and 0.02 < brightness(r["non_stroking_color"]) < 0.93 and r["width"] < 0.9 * page.width
    ]
    if not fills:
        return []
    cells = []
    for group in connected([f[0] for f in fills], gap=0.3):
        box = union([fills[i][0] for i in group])
        if box[2] - box[0] > 5 and box[3] - box[1] > 5:
            biggest = max(group, key=lambda i: (fills[i][0][2] - fills[i][0][0]) * (fills[i][0][3] - fills[i][0][1]))
            cells.append({"box": box, "dark": fills[biggest][1] < 0.5})
    tables = []
    for group in connected([c["box"] for c in cells], gap=4):
        members = [cells[i] for i in group]
        if len(members) >= 4:
            tables.append({"kind": "shaded", "cells": members, "box": union([m["box"] for m in members])})
    return tables


def ruled_tables(page, taken: list[tuple]) -> list[dict]:
    tables = []
    for t in page.find_tables():
        box = t.bbox
        if any(box[0] < b[2] and b[0] < box[2] and box[1] < b[3] and b[1] < box[3] for b in taken):
            continue
        tables.append({"kind": "ruled", "cells": [{"box": c, "dark": False} for c in t.cells], "box": box})
    return tables


# ---------- cells to rows ----------

def cluster(values: list[float], tolerance: float) -> list[float]:
    out: list[float] = []
    for v in sorted(values):
        if not out or v - out[-1] > tolerance:
            out.append(v)
    return out


def join_lines(lines: list[dict]) -> str:
    text = ""
    for i, line in enumerate(lines):
        if not i:
            text = line["text"]
            continue
        # Words broken across lines: a subscript cut in two (VDDI|O), "%RH/|year", "power-on-|reset".
        broken = lines[i - 1]["small_end"] and line["small_start"] or re.search(r"\S/$|[a-z]-$", text)
        text += ("" if broken else " ") + line["text"]
    return text


def split_row(cells: list[list[dict]]) -> list[list[str]]:
    """One drawn row can hold several stacked values, such as four conditions with
    four minimums. Split it by height so each value stays with its own condition."""
    def same(a, b):
        return abs(a["bottom"] - b["bottom"]) < 4

    whole = [join_lines(c) for c in cells]
    stacked = [c for c in cells[1:] if len(c) > 1 and all(NUMBER.match(l["text"]) for l in c)]
    if not stacked:
        return [whole]
    guide = max(stacked, key=len)
    matching = [c for c in cells[1:] if len(c) == len(guide) and all(same(a, b) for a, b in zip(c, guide))]
    if len(matching) < 2:
        return [whole]
    rows = []
    for mark in guide:
        row = []
        for k, cell in enumerate(cells):
            numeric = cell and all(NUMBER.match(l["text"]) for l in cell)
            if k and (any(cell is m for m in matching) or numeric):
                row.append(" ".join(l["text"] for l in cell if same(l, mark)))
            else:
                row.append(whole[k])
        rows.append(row)
    return rows


def is_value(text: str) -> bool:
    """A single table value such as 3.6, VIN + 0.3 or mA, not a sentence."""
    return len(text) <= 14


def place_by_position(cell: dict, lines: list[dict], bounds: list[tuple], names: list[str]) -> dict[int, list[dict]] | None:
    """Some tables draw no lines between Min, Typ and Max. Give each value to the
    column it is printed under, instead of repeating it in all of them."""
    spanned = [k for k, (x0, x1) in enumerate(bounds) if cell["box"][0] - 3 <= x0 and x1 <= cell["box"][2] + 3]
    if len(spanned) < 2 or not all(VALUE_COLUMN.match(names[k]) for k in spanned):
        return None
    placed: dict[int, list[dict]] = {k: [] for k in spanned}
    for line in lines:
        groups: list[list[dict]] = []
        for w in line["words"]:
            if groups and w["x0"] - groups[-1][-1]["x1"] < 6:
                groups[-1].append(w)
            else:
                groups.append([w])
        for g in groups:
            middle = (g[0]["x0"] + g[-1]["x1"]) / 2
            text = " ".join(w["text"] for w in g)
            k = min(spanned, key=lambda k: abs((bounds[k][0] + bounds[k][1]) / 2 - middle))
            if not is_value(text):
                return None
            placed[k].append({**line, "text": text, "words": g})
    return placed


def split_shared_heading(cells: list[dict], chars: list[dict]) -> list[dict]:
    """Some makers print MIN, TYP and MAX as one heading cell. Make it one cell for
    each word. The values below are then placed by position."""
    top = min(c["box"][1] for c in cells)
    out = []
    for cell in cells:
        lines = lines_of([c for c in chars if inside(c, cell["box"])]) if cell["box"][1] < top + 3 else []
        words = lines[0]["words"] if len(lines) == 1 else []
        if len(words) < 2 or not all(VALUE_COLUMN.match(w["text"]) for w in words):
            out.append(cell)
            continue
        x0, y0, x1, y1 = cell["box"]
        edges = [x0, *((a["x1"] + b["x0"]) / 2 for a, b in zip(words, words[1:])), x1]
        out += [{**cell, "box": (a, y0, b, y1)} for a, b in zip(edges, edges[1:])]
    return out


def to_grid(table: dict, chars: list[dict]) -> dict:
    """Place cells on a grid. A cell that spans rows or columns repeats its value,
    so that every row can be understood without the rows around it."""
    table = {**table, "cells": split_shared_heading(table["cells"], chars)}
    lefts = cluster([c["box"][0] for c in table["cells"]], 3)
    tops = cluster([c["box"][1] for c in table["cells"]], 3)
    right = table["box"][2]
    bounds = list(zip(lefts, lefts[1:] + [right]))
    grid: list[list[list[dict]]] = [[[] for _ in lefts] for _ in tops]
    dark = [False] * len(tops)
    chars = [c for c in chars if inside(c, table["box"])]
    cells = sorted(table["cells"], key=lambda c: c["box"][1])
    for cell in cells:
        cell["rows"] = [r for r, top in enumerate(tops) if cell["box"][1] - 3 <= top < cell["box"][3] - 3]
        for r in cell["rows"]:
            dark[r] = dark[r] or cell["dark"]
    header_rows = 0
    while header_rows < len(dark) and dark[header_rows]:
        header_rows += 1
    if table["kind"] == "ruled":
        # A heading cell that spans two rows means the heading has two rows.
        firsts = [c for c in cells if 0 in c["rows"]]
        header_rows = min(3, max((len(c["rows"]) for c in firsts), default=1))
        if header_rows == len(tops) or header_rows > 1 and sum(len(c["rows"]) == header_rows for c in firsts) < 2:
            header_rows = 1
    columns = [""] * len(lefts)
    for part in (True, False):  # headings first: placing values needs the column names
        for cell in cells:
            if ((cell["rows"][:1] or [0])[0] < header_rows) != part:
                continue
            lines = lines_of([c for c in chars if inside(c, cell["box"])])
            placed = None if part else place_by_position(cell, lines, bounds, columns)
            for r in cell["rows"]:
                for k, left in enumerate(lefts):
                    if cell["box"][0] - 3 <= left < cell["box"][2] - 3:
                        grid[r][k] = placed.get(k, []) if placed is not None else lines
        if part:
            for k in range(len(lefts)):
                names = dict.fromkeys(join_lines(grid[r][k]) for r in range(header_rows) if grid[r][k])
                columns[k] = " / ".join(names)
            for cell in cells:
                k = lefts.index(min(lefts, key=lambda x: abs(x - cell["box"][0])))
                if (cell["rows"] or [0])[0] < header_rows and not columns[k]:
                    columns[k] = " ".join(turned([c for c in chars if inside(c, cell["box"])]))
    rows = [row for line in grid[header_rows:] if any(line) for row in split_row(line)]
    if len(set(columns)) == 1 and columns[0] and rows and sum(bool(VALUE_COLUMN.search(v)) for v in rows[0]) >= 2:
        # One sentence over the whole table, such as 'TA = -40 to 125°C unless noted'. The names are in the row below.
        columns, rows = rows[0], [columns, *rows[1:]]
    # Drop columns that exist only because of stray lines.
    keep = [k for k in range(len(lefts)) if columns[k] or any(r[k] for r in rows)]
    return {"columns": [columns[k] for k in keep], "rows": [[r[k] for k in keep] for r in rows], "lefts": [lefts[k] for k in keep]}


def caption_above(lines: list[dict], box: tuple) -> str:
    above = [l for l in lines if l["bottom"] <= box[1] + 4 and box[1] - l["bottom"] < 60]
    for i in range(len(above) - 1, -1, -1):
        if CAPTION.match(above[i]["text"]) and box[1] - above[i]["bottom"] < 45:
            return " ".join(l["text"] for l in above[i:])
    for line in reversed(above):
        if HEADING.match(line["text"]):
            return line["text"]
    return ""


def names_and_values(grid: dict) -> bool:
    """A two-column list without headings, such as 'Memory | 192 KB Flash'."""
    if len(grid["columns"]) != 2:
        return False
    rows = [grid["columns"], *grid["rows"]]
    return len(rows) >= 4 and sum(all(r) and r[0] != r[1] and len(r[0]) < 40 for r in rows) >= 0.8 * len(rows)


def line_above(chars: list[dict], box: tuple) -> str:
    """The short line printed straight above a table without a caption."""
    near = lines_of([c for c in chars if box[0] - 5 <= c["x0"] <= box[2] and box[1] - 24 < c["bottom"] <= box[1] + 2])
    return near[-1]["text"] if near and len(near[-1]["text"]) < 60 else ""


def is_table(table: dict, grid: dict, caption: str) -> bool:
    """Diagrams also contain boxes. Keep only what looks like a real table."""
    width, rows = len(grid["columns"]), len(grid["rows"])
    if width < 2 or rows < 1:
        return False
    if table["kind"] == "shaded" or CAPTION.match(caption):
        return True
    if sum(bool(VALUE_COLUMN.match(c)) for c in grid["columns"]) >= 2:
        return True
    named = sum(map(bool, grid["columns"]))
    return rows >= 3 and width >= 3 and named >= 0.6 * width


# ---------- whole document ----------

def key_of(line: dict) -> str:
    return re.sub(r"\d+", "#", line["text"])


def without_doubles(page) -> list[dict]:
    """Some PDFs print a letter twice at the same place to make it bold. pdfplumber can drop these, but it is
    slow, so it is only asked when the same letter really stands twice in one place."""
    seen: set[tuple] = set()
    for c in page.chars:
        text, x, y = c["text"], int(c["x0"]), int(c["doctop"])
        if any((text, x + i, y + j) in seen for i in (0, -1, 1) for j in (0, -1, 1, -2, 2)):
            return page.dedupe_chars().chars
        seen.add((text, x, y))
    return page.chars


def open_pdf(path):
    """Some old PDFs were changed after they were made, so their list of contents points to wrong places. Other
    programs then search the file for its parts. pdfplumber gives no pages, so the list is written anew for it."""
    try:
        pdf = pdfplumber.open(path)
        if pdf.pages:
            return pdf
        pdf.close()
    except PdfminerException:
        pass
    data = Path(path).read_bytes()
    parts = {int(m[1]): (m.start(1), int(m[2])) for m in re.finditer(rb"(?<![^\s])(\d{1,7}) (\d{1,5}) obj\b", data)}
    roots = re.findall(rb"/Root\s+(\d+\s+\d+\s+R)", data)
    if not parts or not roots or b"/Encrypt" in data:
        return pdfplumber.open(path)
    table = b"".join(b"%d 1\n%010d %05d n \n" % (n, at, version) for n, (at, version) in sorted(parts.items()))
    end = b"\nxref\n" + table + b"trailer\n<< /Size %d /Root %s >>\nstartxref\n%d\n%%%%EOF\n" % (max(parts) + 1, roots[-1], len(data) + 1)
    return pdfplumber.open(io.BytesIO(data + end))


def look_at(job: tuple) -> tuple[Counter, bytes]:
    """Everything that is needed from some pages, so the slow part is done once: lines near the top and
    bottom of the pages in the sample, to find headers and footers, and the packed content."""
    path, first, last, sample = job
    with open_pdf(path) as pdf:
        return look_over(pdf.pages[first - 1 : last], sample)


def look_over(pages: list, sample: set) -> tuple[Counter, bytes]:
    edges: Counter = Counter()
    seen = []
    for page in pages:
        if page.page_number in sample:
            near = [c for c in page.chars if c["top"] < 0.09 * page.height or c["bottom"] > 0.88 * page.height]
            edges.update({key_of(l) for l in lines_of(clean_chars(near))})
        chars = clean_chars(without_doubles(page))
        found = shaded_tables(page)
        found += ruled_tables(page, [t["box"] for t in found])
        seen.append((page.page_number, page.width, page.height, chars, found))
        page.close()
    return edges, zlib.compress(pickle.dumps(seen, pickle.HIGHEST_PROTOCOL), 1)


def read_pages(job: tuple[bytes, set]) -> list[dict]:
    """The text and tables of pages that look_at has seen, without the headers and footers."""
    packed, repeated = job
    out = []
    for number, width, height, chars, found in pickle.loads(zlib.decompress(packed)):
        lines = lines_of(chars)
        edge = lambda l: l["top"] < 0.09 * height or l["bottom"] > 0.88 * height
        noise = [l for l in lines if edge(l) and key_of(l) in repeated]
        chars = [c for c in chars if not any(l["top"] - 1 <= (c["top"] + c["bottom"]) / 2 <= l["bottom"] + 1 for l in noise)]
        body = [l for l in lines if l not in noise]
        tables = []
        for t in sorted(found, key=lambda t: (t["box"][1], t["box"][0])):
            grid = to_grid(t, chars)
            caption = caption_above(body, t["box"])
            real = is_table(t, grid, caption)
            if not real and names_and_values(grid):
                real, caption = True, caption or line_above(chars, t["box"])
                grid.update(columns=["", ""], rows=[grid["columns"], *grid["rows"]])
            if real and not caption and KIND_OF_TABLE.search(above := line_above(chars, t["box"])) and len(above) < 100:
                caption = above  # 'Maximum Ratings (@ TA = 25°C)' says what the values are
            if real:
                tables.append({"caption": caption, "continued": False, "kind": t["kind"],
                               "box": [round(v, 1) for v in t["box"]], **grid})
        outside = [c for c in chars if not any(inside(c, t["box"]) for t in tables)]
        out.append({"page": number, "text": text_of(outside, width), "tables": tables})
    return out


def join_continued(pages: list[dict]) -> None:
    """Give a table that runs onto the next page its caption and column names."""
    previous, number = None, 0  # last table of the page before
    for page in pages:
        if page["page"] != number + 1:
            previous = None  # some pages in between are not read yet
        number = page["page"]
        for n, t in enumerate(page["tables"]):
            same_shape = previous and len(previous["lefts"]) == len(t["lefts"]) \
                and max(abs(a - b) for a, b in zip(previous["lefts"], t["lefts"])) < 5
            if n == 0 and same_shape and not CAPTION.match(t["caption"]):
                if any(t["columns"]) and t["columns"] != previous["columns"]:
                    t["rows"].insert(0, t["columns"])  # it was a row, not a heading
                t.update(caption=previous["caption"], columns=previous["columns"], continued=True)
                # A row name can be printed only on the second page of a split cell.
                if previous["rows"] and not previous["rows"][-1][0] and t["rows"][0][0]:
                    previous["rows"][-1][0] = t["rows"][0][0]
        previous = page["tables"][-1] if page["tables"] else None
    for page in pages:
        for t in page["tables"]:
            del t["lefts"]


def sample_of(total: int) -> list[int]:
    """A sample is enough for long documents: headers repeat on every page or every chapter."""
    return list(range(1, total + 1, max(1, total // 250)))


def repeated_in(counts: Counter) -> set:
    return {key for key, n in counts.items() if n >= 3}


def extract(path, progress=lambda done, total: None) -> list[dict]:
    with open_pdf(path) as pdf:
        total = len(pdf.pages)
    batch = max(4, total // (WORKERS * 8))  # small jobs keep every core busy to the end
    spans = [(first, min(first + batch - 1, total)) for first in range(1, total + 1, batch)]
    with ProcessPoolExecutor(WORKERS) as pool:
        sample = set(sample_of(total))
        counts: Counter = Counter()
        packed = []
        for edges, part in pool.map(look_at, [(path, *s, sample) for s in spans]):
            counts.update(edges)
            packed.append(part)
            progress(min(len(packed) * batch, total), total)
        repeated = repeated_in(counts)
        pages = [page for part in pool.map(read_pages, [(part, repeated) for part in packed]) for page in part]
    join_continued(pages)
    return pages


def main(id_: str) -> None:
    sheet = datasheet(id_)
    pages = extract(PDFS / f"{id_}.pdf")
    EXTRACTED.mkdir(parents=True, exist_ok=True)
    out = EXTRACTED / f"{id_}.json"
    out.write_text(json.dumps({"datasheet": sheet, "pages": pages}, ensure_ascii=False, indent=1))
    tables = [t for p in pages for t in p["tables"]]
    print(f"{id_}: {len(pages)} pages, {len(tables)} tables, saved to {out}")


if __name__ == "__main__":
    main(sys.argv[1])
