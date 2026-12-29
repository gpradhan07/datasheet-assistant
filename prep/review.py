"""Build a page that shows each table beside a picture of the original: uv run review.py bme280"""

import base64
import io
import json
import sys
from html import escape

import pdfplumber

from common import EXTRACTED, PDFS, REVIEW

STYLE = """
:root { color-scheme: light; font: 15px/1.5 system-ui, sans-serif; color: #1c2430; background: #f5f6f8 }
body { max-width: 1500px; margin: 0 auto; padding: 24px }
section { background: #fff; border: 1px solid #dde1e7; border-radius: 8px; padding: 16px; margin: 16px 0 }
h2 { font-size: 16px; margin: 0 0 12px } .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 20px }
.pair > div { overflow-x: auto } img { width: 100% }
table { border-collapse: collapse; font-size: 13px; width: 100% }
th, td { border: 1px solid #ccd2da; padding: 4px 7px; text-align: left; vertical-align: top } th { background: #edf0f4 }
label { float: right; font-weight: 400 } section:has(input:checked) { border-color: #2f8f5b; background: #f3faf6 }
@media (max-width: 900px) { .pair { grid-template-columns: 1fr } }
"""


def main(id_: str) -> None:
    data = json.loads((EXTRACTED / f"{id_}.json").read_text())
    parts = []
    with pdfplumber.open(PDFS / f"{id_}.pdf") as pdf:
        for entry in data["pages"]:
            page = pdf.pages[entry["page"] - 1]
            for t in entry["tables"]:
                x0, y0, x1, y1 = t["box"]
                box = (max(0, x0 - 6), max(0, y0 - 26), min(page.width, x1 + 6), min(page.height, y1 + 6))
                buffer = io.BytesIO()
                page.crop(box).to_image(resolution=110).original.convert("RGB").save(buffer, "JPEG", quality=80)
                picture = base64.b64encode(buffer.getvalue()).decode()
                head = "".join(f"<th>{escape(c)}</th>" for c in t["columns"])
                body = "".join("<tr>" + "".join(f"<td>{escape(v)}</td>" for v in r) + "</tr>" for r in t["rows"])
                name = escape(t["caption"] or "Table without a caption") + (" (continued)" if t["continued"] else "")
                parts.append(
                    f'<section><h2>Page {entry["page"]}: {name}<label><input type="checkbox"> Correct</label></h2>'
                    f'<div class="pair"><div><img alt="Original table" src="data:image/jpeg;base64,{picture}"></div>'
                    f"<div><table><tr>{head}</tr>{body}</table></div></div></section>")
    part = escape(data["datasheet"]["part"])
    REVIEW.mkdir(parents=True, exist_ok=True)
    out = REVIEW / f"{id_}.html"
    out.write_text(
        f'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
        f"<title>{part} table check</title><style>{STYLE}</style><h1>{part}: {len(parts)} tables</h1>"
        f"<p>Left is the original, right is what was read. A cell that spans several rows or columns is repeated "
        f"on purpose. Ticks are not saved.</p>{''.join(parts)}</html>")
    print(f"Open {out}")


if __name__ == "__main__":
    main(sys.argv[1])
