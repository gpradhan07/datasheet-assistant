"""Check the test questions against the PDFs, using a different reader from extract.py."""

import json
import re

import pypdfium2
import pytest

from common import PDFS, ROOT

FILES = sorted((ROOT / "questions").glob("*.json"))


def squash(text: str) -> str:
    return re.sub(r"\s+", "", text)


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.stem)
def test_questions(path):
    pdf_path = PDFS / f"{path.stem}.pdf"
    if not pdf_path.exists():
        pytest.skip(f"run download.py {path.stem} first")
    pdf = pypdfium2.PdfDocument(pdf_path)
    questions = json.loads(path.read_text())
    assert len({q["id"] for q in questions}) == len(questions)
    text = [page.get_textpage().get_text_range() for page in pdf]
    problems = []
    for q in questions:
        if q["type"] == "not_found":
            assert q["answer"] is None and not q["pages"]
            hits = [n for n, t in enumerate(text, 1) if re.search(q["absent"], t, re.I)]
            if hits:
                problems.append(f"{q['id']} may be answered on pages {hits[:10]}")
            continue
        assert q["must"]
        main = squash(text[q["pages"][0] - 1])
        problems += [f"{q['id']}: {e!r} not on page {q['pages'][0]}" for e in q["evidence"] if squash(e) not in main]
    assert not problems
