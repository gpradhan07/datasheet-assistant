"""Checks on the extracted BME280 data. Expected values were read from the page images,
not from the extractor. Run extract.py first: uv run extract.py bme280 && uv run pytest"""

import json
import re
from collections import Counter

import pypdfium2
import pytest

from common import EXTRACTED, PDFS

SOURCE = EXTRACTED / "bme280.json"
pytestmark = pytest.mark.skipif(not SOURCE.exists(), reason="run extract.py bme280 first")


@pytest.fixture(scope="module")
def pages():
    return json.loads(SOURCE.read_text())["pages"]


def rows(pages, page, caption):
    return [dict(zip(t["columns"], r)) for t in pages[page - 1]["tables"] if t["caption"].startswith(caption) for r in t["rows"]]


def test_supply_voltage(pages):
    row = rows(pages, 8, "Table 1:")[0]
    assert (row["Symbol"], row["Min"], row["Typ"], row["Max"], row["Unit"]) == ("VDD", "1.71", "1.8", "3.6", "V")


def test_absolute_maximum(pages):
    row = rows(pages, 13, "Table 5:")[0]
    assert (row["Min"], row["Max"], row["Unit"]) == ("-0.3", "4.25", "V")


def test_stacked_values_stay_with_their_condition(pages):
    hold = [r for r in rows(pages, 36, "Table 33:") if r["Parameter"] == "SDI hold time"]
    assert [(r["Condition"], r["Min"], r["Max"], r["Unit"]) for r in hold] == [
        ("S&F Mode, Cb≤100 pF", "80", "", "ns"),
        ("S&F Mode, Cb≤400 pF", "90", "", "ns"),
        ("HS mode, Cb≤100 pF", "18", "115", "ns"),
        ("HS mode, Cb≤400 pF", "24", "150", "ns"),
    ]


def test_wrapped_condition_is_not_split(pages):
    low = [r for r in rows(pages, 36, "Table 33:") if r["Parameter"] == "SCK low pulse"]
    assert [(r["Condition"], r["Min"]) for r in low] == [
        ("HS mode, Cb≤100 pF VDDIO = 1.62 V", "160"),
        ("HS mode, Cb≤100 pF VDDIO = 1.2 V", "210"),
    ]


def test_two_units_in_one_row(pages):
    psrr = [r for r in rows(pages, 8, "Table 1:") if r["Symbol"] == "PSRR"]
    assert [(r["Parameter"], r["Max"], r["Unit"]) for r in psrr] == [
        ("Power supply rejection ratio (DC)", "±0.01", "%RH/V"),
        ("Power supply rejection ratio (DC)", "±5", "Pa/V"),
    ]


def test_table_continues_on_next_page(pages):
    table = pages[11]["tables"][0]
    assert table["continued"] and table["caption"].startswith("Table 4:") and table["columns"][0] == "Parameter"
    assert rows(pages, 11, "Table 4:")[-1]["Parameter"].startswith("Absolute accuracy temperature")


def test_memory_map(pages):
    config = next(r for r in rows(pages, 27, "Table 18:") if r["Register Name"] == "config")
    assert (config["Address"], config["bit7"], config["bit1"], config["bit0"]) == ("0xF5", "t_sb[2:0]", "", "spi3w_en[0]")


def test_broken_words_are_joined(pages):
    assert {r["Unit"] for r in rows(pages, 35, "Table 32:")} == {"%VDDIO", "k\u03a9", "pF"}


def test_every_numbered_table_was_found(pages):
    found = {int(n) for p in pages for t in p["tables"] for n in re.findall(r"^Table (\d+)", t["caption"])}
    assert found == set(range(1, 38))


def test_no_unreadable_characters(pages):
    assert not re.findall(r"[\ue000-\uf8ff]|\(cid:", json.dumps(pages, ensure_ascii=False))


def test_no_number_is_lost(pages):
    """Compare with a second, independent PDF reader."""
    normal = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹", "0123456789")
    pdf = pypdfium2.PdfDocument(PDFS / "bme280.pdf")
    missing = {}
    for page in pages:
        ours = page["text"] + " " + " ".join(
            " ".join([t["caption"], *t["columns"], *(v for r in t["rows"] for v in r)]) for t in page["tables"])
        theirs = pdf[page["page"] - 1].get_textpage().get_text_range()
        theirs = re.sub(r"Document number:.*|Bosch Sensortec \| BME280 Data sheet.*|\d+ \| 60", "", theirs)
        count = lambda s: Counter(c for c in s.translate(normal) if c.isdigit())
        if lost := count(theirs) - count(ours):
            missing[page["page"]] = dict(lost)
    assert not missing
