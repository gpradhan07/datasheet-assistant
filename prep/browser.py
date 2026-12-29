"""The same reader for the browser of a visitor, where Python runs as WebAssembly (Pyodide).

worker.mjs calls these functions. A browser has no processes, so several workers each read some
pages, and one of them joins the parts. Everything goes in and out as JSON text."""

import json
import sys
import types
from collections import Counter

if sys.platform == "emscripten":
    # pdfplumber loads these to draw pages, which the reader never does.
    for name in ("pypdfium2", "PIL", "PIL.Image", "PIL.ImageDraw"):
        sys.modules[name] = types.ModuleType(name)
    sys.modules["PIL"].Image, sys.modules["PIL"].ImageDraw = sys.modules["PIL.Image"], sys.modules["PIL.ImageDraw"]
    sys.modules["PIL.Image"].Image = sys.modules["PIL.ImageDraw"].ImageDraw = sys.modules["pypdfium2"].PdfDocument = object

from check import judge
import pdfplumber
from extract import join_continued, look_over, open_pdf, read_pages, repeated_in, sample_of
from split import passages


def check(texts: str, title: str) -> str:
    return json.dumps(judge(json.loads(texts), title))


seen: dict[int, bytes] = {}  # what this worker has looked at, by first page
opened: dict[str, list] = {}  # the pages of the PDF. Opening a long one again each time takes a second


def look(path: str, first: int, last: int, total: int) -> str:
    pages = opened.get(path) or opened.setdefault(path, open_pdf(path).pages)
    edges, seen[first] = look_over(pages[first - 1 : last], set(sample_of(total)))
    return json.dumps(list(edges.items()))


def repeated(parts: str) -> str:
    counts: Counter = Counter()
    for part in json.loads(parts):
        for key, n in part:
            counts[key] += n
    return json.dumps(sorted(repeated_in(counts)))


def read(first: int, keys: str, again: bool = False) -> str:
    """The same worker has to look at these pages before. With `again`, they will be read once more at the end."""
    packed = seen[first] if again else seen.pop(first)
    return json.dumps(read_pages((packed, set(json.loads(keys)))), ensure_ascii=False)


def finish(id_: str, parts: str) -> str:
    pages = [page for part in json.loads(parts) for page in part]
    join_continued(pages)
    return json.dumps(passages(id_, pages), ensure_ascii=False)
