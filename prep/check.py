"""Is this PDF a datasheet the app can use? The website runs this first: uv run check.py <id>

Nothing leaves the computer here. It prints one JSON object: either `error`, or `ok` with
what was found and on which page, plus the part number and maker printed in the PDF."""

import json
import re
import sys
from collections import Counter

from common import PDFS

MOST_PAGES = 1500
FIRST, LAST = 150, 100  # pages to look at. Long datasheets keep the electrical part at the end
ENOUGH = 5

# What datasheets contain, and how much each says. No single one is enough: a report can mention "maximum ratings".
SIGNS = [
    ("Absolute maximum ratings", 3, r"(absolute\s+)?maximum\s+ratings?|limiting\s+values"),
    ("Electrical characteristics", 3, r"(electrical|electro-?optical|dc|ac|static|dynamic)\s+(and\s+\w+\s+)?(characteristics?|specifications?|parameters)"),
    ("Operating conditions", 2, r"(recommended\s+|general\s+)?operating\s+(conditions|ratings)"),
    ("Pin description", 2, r"pin(s|\s?out)?\s+(descriptions?|configurations?|assignments?|functions?|definitions?|connections?)|pin-?out\b|terminal\s+functions"),
    ("Min, typ and max values", 2, r"\bmin(imum|\.)?\b.{0,25}\b(typ|nom)(ical|inal|\.)?\b.{0,25}\bmax(imum|\.)?\b"),
    ("Package and ordering", 2, r"ordering\s+(information|guide|code)|how\s+to\s+order|package\s+(outline|dimensions?|information|marking|drawing)|mechanical\s+(data|drawings?|dimensions?)"),
    ("Rated values", 2, r"rated\s+(voltage|current|power|capacitance|resistance)|(power|voltage|current)\s+rating"),
    ("Registers", 1, r"register\s+(map|descriptions?|summary)|memory\s+map"),
    ("Typical application", 1, r"typical\s+(application|characteristics|performance)|application\s+(circuit|information)"),
    ("Operating temperature", 1, r"(operating|storage|junction)\s+temperature"),
    ("The word “datasheet”", 1, r"data\s?-?sheet"),
]

# Datasheets of finished products, such as a camera or a power supply, have other headings than those of chips.
# Some PDFs leave out the spaces between words. A pattern with ^ and $ has to fill its own line.
PRODUCT_SIGNS = [
    ("Specifications", 2, r"^[\d.\s]*(technical|product|general|hardware|electrical|mechanical|environmental)?\s*(specifications?|technical\s*data)\s*:?\s*$"),
    ("Range and accuracy", 2, r"accuracy\s*[:(]?[^\n]{0,40}±|measur(ing|ement)\s*range"),
    ("Power supply and consumption", 1, r"(power|current)\s*consumption|power\s*(supply|requirements?|input|method)|(input|supply)\s*voltage|power\s*over\s*ethernet"),
    ("Storage and humidity", 1, r"storage\s*(conditions|temperature|humidity)|(operating|relative|ambient)\s*humidity|non-?\s?condensing"),
    ("Size and weight", 1, r"^\s*(net\s*)?(weight|dimensions)\b[^\n]{0,60}$|\b\d+([.,]\d+)?\s*[x×]\s*\d+([.,]\d+)?\s*([x×]\s*\d+([.,]\d+)?\s*)?mm\b"),
    ("Approvals", 1, r"\bRoHS\b|\bIEC\s*6\d{4}|\bEN\s*[56]\d{4}|\bFCC\s*(part|id)|\bIP[2-6]\d\b"),
]
TITLE = ("The title “Datasheet”", 3, r"^\s*(technical\s*|product\s*)?(data\s?-?sheet|specification\s*sheet)\s*$")

MAKERS = {
    "Texas Instruments": r"texas instruments", "STMicroelectronics": r"stmicroelectronics", "Analog Devices": r"analog devices|maxim integrated",
    "Microchip": r"microchip technology|atmel", "Infineon": r"infineon", "onsemi": r"onsemi|on semiconductor|semiconductor components industries",
    "NXP": r"\bnxp\b", "Nexperia": r"nexperia", "Diodes Incorporated": r"diodes incorporated", "Vishay": r"vishay", "Espressif": r"espressif",
    "Raspberry Pi": r"raspberry pi", "Bosch Sensortec": r"bosch sensortec", "Nordic Semiconductor": r"nordic\s?semi", "Renesas": r"renesas|intersil",
    "Silicon Labs": r"silicon lab", "Toshiba": r"toshiba", "ROHM": r"\brohm\b", "Murata": r"murata", "TDK": r"\btdk\b|invensense", "Winbond": r"winbond",
    "Sensirion": r"sensirion", "Melexis": r"melexis", "Littelfuse": r"littelfuse", "Broadcom": r"broadcom|avago", "Realtek": r"realtek",
    "Ambiq": r"ambiq", "WCH": r"wch\.cn|qinheng", "Axis Communications": r"axis communications", "Ubiquiti": r"ubiquiti", "Siemens": r"\bsiemens\b", "ABB": r"\babb\b", "Danfoss": r"danfoss",
    "Fluke": r"\bfluke\b", "Mean Well": r"mean\s?well",
    "Allegro MicroSystems": r"allegro microsystems", "Monolithic Power Systems": r"monolithic power",
}

PART = re.compile(r"\b[a-z]?[A-Z]{1,6}\d[A-Z0-9]*\d[A-Z0-9]*(?:-[A-Z0-9]+)?\b|\b[A-Z]{2,6}\d{1,2}[A-Z]{0,4}\b|\b\d[A-Z]{1,3}\d{2,5}[A-Z]*\b")
# Standards, packages and document numbers look like part numbers too.
NOT_PART = re.compile(r"^(ISO|IEC|EN|JESD|JEP|IPC|AEC|MIL|UL|RS|RFC|USB|SOT|SOD|SOIC|SO|SC|TO|QFN|QFP|[A-Z]*QF[NP]|[A-Z]*BGA|[A-Z]*CSP|[A-Z]*SSOP|LGA|DIP|PDIP|MSL|CAT|REV|PAGE|TABLE|FIG|DS|DOC|AN|SL[A-Z]{2}|SN?VS|SB[A-Z]{2}|VDD|VCC|GPIO|PIN|I2C|I2S|SPI|CAN|UART|RX|TX|SHA|AES|CRC|UTF|MP)-?\d|^[A-Z]\d\d$|^(CO2|LR\d{1,2}|I[PK]\d\d|H\d{2,3})$", re.I)


BRIEF = re.compile(r"product\s+(brief|overview|flyer|summary)|(short|summary)\s+data\s?sheet", re.I)


def pages_of(path) -> tuple[list[str], str]:
    """The text of each page, empty for the pages in the middle of a long PDF, and the PDF's own title."""
    import pypdfium2  # not in a browser, where the PDF viewer reads the text

    pdf = pypdfium2.PdfDocument(path)
    total = len(pdf)
    texts = [pdf[i].get_textpage().get_text_range() if total <= MOST_PAGES and (i < FIRST or i >= total - LAST) else "" for i in range(total)]
    return texts, str(pdf.get_metadata_value("Title") or "")


def is_contents(text: str) -> bool:
    """A table of contents: dotted lines, or a list of section numbers."""
    return len(re.findall(r"\.{5,}|(?:\. ){5,}", text)) > 5 or len(re.findall(r"^\d+(?:\.\d+)+\.?\s", text, re.M)) > 15


def signs(texts: list[str]) -> list[dict]:
    """The signs that were found, each with the page that shows it best: as a heading, and not in the table of contents."""
    contents = [is_contents(t) for t in texts]
    found = []
    titled = any(re.search(TITLE[2], t, re.I | re.M) for t in texts[:1])
    for name, weight, pattern in [TITLE, *SIGNS[:-1], *PRODUCT_SIGNS] if titled else [*SIGNS, *PRODUCT_SIGNS]:
        as_heading = re.compile(rf"^[\d.\s]*(table \d+[.:\s]+)?({pattern})", re.I | re.M | re.S)
        anywhere = re.compile(pattern, re.I | re.S | re.M)
        hits = [i for i, t in enumerate(texts) if anywhere.search(t)]
        if hits:
            best = min(hits, key=lambda i: (contents[i], not as_heading.search(texts[i]), i))
            found.append({"name": name, "page": best + 1, "weight": weight})
    return found


def part_numbers(texts: list[str], title: str) -> list[str]:
    """Names that could be the part, most likely first."""
    count = Counter()
    for text in texts[:4]:
        count.update(p for p in PART.findall(text) if not NOT_PART.match(p))
    top = title + "\n" + "\n".join(texts[0].splitlines()[:6] if texts else [])
    for name in PART.findall(top):
        if not NOT_PART.match(name):
            count[name] += 10
    return [name for name, _ in count.most_common(6)]


def maker(texts: list[str]) -> str:
    text = " ".join(texts[:3] + texts[-1:]).lower()
    count = {name: len(re.findall(pattern, text)) for name, pattern in MAKERS.items()}
    best = max(count, key=count.get)
    return best if count[best] else ""


def check(path) -> dict:
    import pypdfium2

    try:
        texts, title = pages_of(path)
    except pypdfium2.PdfiumError:
        return {"error": "This PDF is damaged or needs a password."}
    return judge(texts, title)


def judge(texts: list[str], title: str) -> dict:
    """What the text of the pages says about the document."""
    total = len(texts)
    if total > MOST_PAGES:
        return {"error": f"This PDF has {total:,} pages. The most this app reads is {MOST_PAGES:,}."}
    if sum(map(len, texts[:10])) < 200:
        return {"error": "This PDF is a scan. Its pages are pictures, so there is no text to search."}
    found = signs(texts)
    return {
        "ok": sum(f["weight"] for f in found) >= ENOUGH,
        "brief": total <= 12 and bool(BRIEF.search(texts[0])),  # advertises the chip, and leaves out most values
        "pages": total,
        "found": [{"name": f["name"], "page": f["page"]} for f in sorted(found, key=lambda f: -f["weight"])],
        "names": part_numbers(texts, title),
        "maker": maker(texts),
    }


if __name__ == "__main__":
    print(json.dumps(check(PDFS / f"{sys.argv[1]}.pdf")))
