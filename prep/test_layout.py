"""Checks on page layouts that need special care. These need no PDF."""

from extract import HEADING, names_and_values, side_by_side
from split import row_text, table_chunks, text_chunks


def page(rows: list[tuple[str, str]]) -> list[dict]:
    """Lines with one text starting at x=40 and another at x=320, five points for each letter."""
    lines = []
    for n, row in enumerate(rows):
        words = []
        for start, text in zip((40, 320), row):
            for word in text.split():
                words.append({"text": word, "x0": start, "x1": start + 5 * len(word)})
                start += 5 * len(word) + 3
        lines.append({"words": words, "top": 12.0 * n, "bottom": 12.0 * n + 9})
    return lines


def test_two_columns_of_text_are_parted():
    found = side_by_side(page([("The chip adds support for direction finding", "Long range radio support")] * 10), 595)
    assert found and 240 < found[0] < 320


def test_short_lines_at_different_heights_are_columns_too():
    # A specification sheet: each side has its own list, and the lines do not match up.
    rows = [("Range: 0 to 50", ""), ("", "Video"), ("Accuracy: 1", ""), ("", "Resolution"), ("Weight", "Memory")] * 6
    found = side_by_side(page(rows), 595)
    assert found and 100 < found[0] < 320
    # One side only now and then is still a list of names and descriptions.
    assert side_by_side(page([("Weight", "830 g"), ("Color", "white"), ("", "or black")] * 8), 595) is None


def test_a_footnote_is_not_a_heading():
    note = ["1. Of measured value", "2. Applies to all the sensors in this product.", "Video compression " * 5]
    assert text_chunks(note, "Sensors")[1] == "Sensors"
    assert text_chunks(["3 DiffServ, FTP, SFTP, SMTP,", "HTTP and more of the same list"], "Network")[1] == "Network"
    assert text_chunks(["6 Electrical data", "All values are at 25 °C."], "")[1] == "6 Electrical data"


def test_names_stay_with_their_descriptions():
    assert side_by_side(page([("0x044 EXT_CTRL0", "Configures a gpio as a power mode aware control output")] * 30), 595) is None


def test_parameters_stay_with_their_values():
    assert side_by_side(page([("Supply current in sleep mode at 25 °C", "0.3 µA max")] * 30), 595) is None


def test_list_without_headings_is_a_table():
    rows = [["Memory", "192 KB Flash"], ["TX power", "+4 dBm"], ["Voltage supply", "1.7 to 3.6 V"]]
    assert names_and_values({"columns": ["Microprocessor", "64 MHz"], "rows": rows})
    assert not names_and_values({"columns": ["Same", "Same"], "rows": [["x = 1;", "x = 1;"]] * 5})
    assert row_text(["", ""], rows[0]) == "Memory: 192 KB Flash"


def test_a_sentence_is_not_a_heading():
    table = {"caption": "Table 59", "continued": False, "columns": ["DEN_XL_EN", "Extend DEN functionality. Default value: 0"], "rows": [["SLEEP", "Sleep mode"]]}
    chunk = table_chunks(table, "")[0]
    assert chunk["table"]["columns"] == ["", ""] and chunk["text"].startswith("DEN_XL_EN: Extend")


def test_an_empty_cell_ends_a_range():
    assert row_text(["", "A1", "A2", "A3", "A4"], ["Thread", "X", "X", "", "X"]) == "Thread; A1 to A2: X; A4: X"


def test_values_and_table_marks_are_not_headings():
    assert HEADING.match("6.3.12 Memory characteristics")
    assert not HEADING.match("64 MHz Arm Cortex-M4")
    assert not HEADING.match("X X X X TX power Programmable from +4 to -20 dBm")
