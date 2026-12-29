"""Signs, dotted lines and old files: cases that the ten datasheets of the second blind test brought up."""

from extract import clean_chars, from_symbol_font, open_pdf, to_grid
from split import passages


def char(text: str, font: str) -> dict:
    return {"text": text, "x0": 10, "x1": 16, "top": 10, "bottom": 20, "size": 10, "fontname": font, "upright": True}


def test_micro_from_the_symbol_font_is_not_milli():
    assert [c["text"] for c in clean_chars([char("m", "Symbol")])] == ["µ"]
    assert [c["text"] for c in clean_chars([char("\uf06d", "ABCDEF+SymbolMT")])] == ["µ"]
    assert [c["text"] for c in clean_chars([char("m", "Times-Roman")])] == ["m"]
    assert [c["text"] for c in clean_chars([char("m", "SegoeUISymbol")])] == ["m"]  # this font has Latin letters


def test_other_signs_of_the_symbol_font():
    assert [from_symbol_font(t) for t in ("W", "\uf0b1", "£", "(cid:176)", "≤", "5")] == ["Ω", "±", "≤", "°", "≤", "5"]


def test_dotted_ratings_are_not_a_table_of_contents():
    ratings = "\n".join(f"Maximum current of pin number {n} {'.' * 40} {n}5 mA" for n in range(1, 9))
    contents = "\n".join(f"{n}.0 Some chapter {'.' * 40} {n}5" for n in range(1, 9))
    page = lambda text: [{"page": 1, "text": text, "tables": []}]
    assert "number 2 … 25 mA" in passages("x", page(ratings))[0]["text"]
    assert passages("x", page(contents)) == []


def test_a_file_with_a_wrong_list_of_contents_opens(tmp_path):
    parts = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
             b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>"]
    body = b"%PDF-1.3\r" + b"".join(b"%d 0 obj\r%s\rendobj\r" % (n, p) for n, p in enumerate(parts, 1))
    path = tmp_path / "old.pdf"
    path.write_bytes(body + b"trailer\r<< /Size 4 /Root 1 0 R >>\rstartxref\r7\r%%EOF\r")
    with open_pdf(path) as pdf:
        assert len(pdf.pages) == 1
