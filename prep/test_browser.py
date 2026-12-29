"""The browser reads a PDF in parts. The result has to be the same as reading it in one go."""

import json

import pytest

import browser
from common import EXTRACTED, PDFS
from extract import join_continued
from split import passages


@pytest.mark.skipif(not (PDFS / "bme280.pdf").exists(), reason="needs npm run prepare-data")
def test_parts_give_the_same_passages():
    path = str(PDFS / "bme280.pdf")
    whole = json.loads((EXTRACTED / "bme280.json").read_text())["pages"]
    total = len(whole)
    firsts = range(1, total + 1, 25)
    keys = browser.repeated(json.dumps([json.loads(browser.look(path, first, min(first + 24, total), total)) for first in firsts]))
    parts = [json.loads(browser.read(first, keys)) for first in firsts]
    assert json.loads(browser.finish("bme280", json.dumps(parts))) == json.loads(json.dumps(passages("bme280", whole)))


@pytest.mark.skipif(not (PDFS / "bme280.pdf").exists(), reason="needs npm run prepare-data")
def test_some_pages_can_be_read_before_the_others():
    path = str(PDFS / "bme280.pdf")
    looked = {first: json.loads(browser.look(path, first, first + 1, 60)) for first in (7, 9, 27)}
    keys = browser.repeated(json.dumps(list(looked.values())))
    early = [browser.read(first, keys, True) for first in looked]
    found = json.loads(browser.finish("bme280", json.dumps([json.loads(p) for p in early])))
    assert {p["page"] for p in found} <= {7, 8, 9, 10, 27, 28} and any(p["kind"] == "table" for p in found)
    assert [browser.read(first, keys) for first in looked] == early  # read once more with the others
    assert not set(looked) & set(browser.seen)


def test_a_table_does_not_go_on_over_pages_that_are_missing():
    def pages(*numbers):
        tables = [("Table 1: Limits", ["Parameter", "Max"], "Supply")] + [("", ["", ""], "Current")] * (len(numbers) - 1)
        return [{"page": n, "tables": [{"caption": c, "columns": list(cols), "rows": [[name, "3"]], "lefts": [10, 90]}]} for n, (c, cols, name) in zip(numbers, tables)]
    near, far = pages(4, 5), pages(4, 9)
    join_continued(near)
    join_continued(far)
    assert near[1]["tables"][0]["caption"] == "Table 1: Limits" and near[1]["tables"][0]["columns"] == ["Parameter", "Max"]
    assert far[1]["tables"][0]["caption"] == ""
