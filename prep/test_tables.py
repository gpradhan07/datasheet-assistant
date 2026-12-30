"""Headings over several rows, conditions for a whole table, and notes below it. Each case comes from a mistake found with a
real datasheet, or shows the same thing for another kind of component. These need no PDF."""

from extract import HEADING, conditions_above, is_table, join_continued, marks_in, mark_of, notes_below, notes_further_on, parts_of, to_grid
from split import row_text, span_name, table_chunks, text_chunks

WIDTH, HEIGHT = 80, 12


def table(*rows: list) -> dict:
    """A table drawn with lines. A cell is a text, or (text, columns) or (text, columns, rows) when it is larger.
    A text that starts with ^ is printed sideways, from bottom to top."""
    cells, chars = [], []
    right = max(sum(c[1] if isinstance(c, tuple) else 1 for c in row if c is not None) for row in rows) * WIDTH
    for r, row in enumerate(rows):
        x = 0
        for cell in row:
            if cell is None:  # covered from above
                x += WIDTH
                continue
            text, wide, high = (*cell, 1, 1)[:3] if isinstance(cell, tuple) else (cell, 1, 1)
            top = r * HEIGHT
            cells.append({"box": (x, top, x + wide * WIDTH, top + high * HEIGHT), "dark": False})
            sideways = text.startswith("^")
            for i, letter in enumerate(text.lstrip("^")):
                if sideways:
                    y = top + high * HEIGHT - 2 - i * 0.8
                    chars.append({"text": letter, "x0": x + 30, "x1": x + 36, "top": y - 0.78, "bottom": y, "line": y, "size": 7, "small": False, "upright": False})
                    continue
                x0 = x + 2 + i * 0.8
                chars.append({"text": letter, "x0": x0, "x1": x0 + 0.78, "top": top + 2, "bottom": top + 9, "line": top + 9.0, "size": 7,
                              "small": False, "upright": True})
            x += wide * WIDTH
    return to_grid({"kind": "ruled", "box": (0, 0, right, len(rows) * HEIGHT), "cells": cells}, chars)


def test_ranges_under_one_heading_name_the_columns():
    grid = table(["RATE", ("FSR", 3)], ["(SPS)", "±4.096V", "±2.048V", "±0.512V"], ["475", "227", "79", "32"], ["860", "266", "118", "40"])
    assert grid["columns"] == ["RATE / (SPS)", "FSR / ±4.096V", "FSR / ±2.048V", "FSR / ±0.512V"]
    assert grid["rows"][-1] == ["860", "266", "118", "40"]


def test_two_units_and_a_heading_over_both_rows():
    grid = table(["Dim.", ("mm", 2), ("inch", 2)], ["", "Min.", "Max.", "Min.", "Max."], ["A", "0.9", "1.4", "0.035", "0.057"])
    assert grid["columns"] == ["Dim.", "mm / Min.", "mm / Max.", "inch / Min.", "inch / Max."]
    grid = table([("Type", 1, 2), ("Load", 2)], [None, "CL", "RL"], ["74HC", "50 pF", "1 k"], ["74HCT", "50 pF", "1 k"])
    assert grid["columns"] == ["Type", "Load / CL", "Load / RL"] and len(grid["rows"]) == 2


def test_a_row_with_only_min_typ_and_max_is_a_heading():
    grid = table(["PARAMETER", "FROM", "VCC = 1.8V", "VCC = 5V"], ["", "(INPUT)", "TYP", "TYP"], ["tpd", "A", "9.5", "8.5"], ["ten", "OE", "12", "9"])
    assert grid["columns"] == ["PARAMETER", "FROM / (INPUT)", "VCC = 1.8V / TYP", "VCC = 5V / TYP"]
    grid = table(["", ("VCC = 1.8V", 2), "UNIT"], ["", "MIN", "MAX", ""], ["Rate", "", "52", "Mbps"], ["Pulse", "19", "", "ns"])
    assert grid["columns"] == ["", "VCC = 1.8V / MIN", "VCC = 1.8V / MAX", "UNIT"] and is_table({"kind": "ruled"}, grid, "")


def test_names_printed_sideways():
    grid = table([("Pin number", 3), ("Pin name", 1, 2), ("Type", 1, 2)], ["^WLCSP100", "^LQFP100", "^LQFP64", None, None], ["B7", "94", "60", "BOOT0", "I"], ["A8", "95", "61", "PB8", "I/O"])
    assert grid["columns"] == ["Pin number / WLCSP100", "Pin number / LQFP100", "Pin number / LQFP64", "Pin name", "Type"]
    assert grid["rows"][0] == ["B7", "94", "60", "BOOT0", "I"]
    grid = table([("Package", 2), "Function"], ["^SO8", "^DFN8", ""], ["1", "3", "Output A"], ["8", "6", "Supply"])  # no cell over both rows
    assert grid["columns"] == ["Package / SO8", "Package / DFN8", "Function"] and len(grid["rows"]) == 2


def test_a_second_heading_inside_a_table():
    grid = table([("Day", 1, 2), ("Alarm 1 mask bits", 2), ("Rate", 1, 2)], [None, "A1M2", "A1M1", None], ["X", "1", "1", "once per second"],
                 [("Day", 1, 2), ("Alarm 2 mask bits", 2), ("Rate", 1, 2)], [None, "A2M2", "A2M1", None], ["X", "1", "1", "once per minute"])
    first, second = parts_of(grid)
    assert first["columns"][1] == "Alarm 1 mask bits / A1M2" and first["rows"] == [["X", "1", "1", "once per second"]]
    assert second["columns"] == ["Day", "Alarm 2 mask bits / A2M2", "Alarm 2 mask bits / A2M1", "Rate"] and second["rows"] == [["X", "1", "1", "once per minute"]]
    # Values that happen to look alike, and a table without a second heading, stay as they are.
    plain = {"columns": ["Pin", "Name", "Type"], "rows": [["1", "VSS", "S"], ["2", "Name", "I"], ["Pin", "7", "Type"]]}
    assert [p["rows"] for p in parts_of(plain)] == [plain["rows"]]


def test_a_table_for_other_conditions_on_the_next_page():
    def page(number, columns, rows):
        return {"page": number, "text": "", "tables": [{"caption": "Switching" if number == 1 else "", "continued": False, "columns": columns, "rows": rows, "lefts": [0, 50, 100], "conditions": "", "notes": {}}]}
    pages = [page(1, ["Parameter", "-40 to 85 °C / Max", "Unit"], [["tpd", "9.0", "ns"]]), page(2, ["Parameter", "-40 to 125 °C / Max", "Unit"], [["tpd", "9.7", "ns"]]), page(3, ["ten", "12", "ns"], [["tdis", "8", "ns"]])]
    join_continued(pages)
    assert [p["tables"][0]["columns"][1] for p in pages] == ["-40 to 85 °C / Max", "-40 to 125 °C / Max", "-40 to 125 °C / Max"]
    assert pages[1]["tables"][0]["caption"] == "Switching" and pages[2]["tables"][0]["rows"][0] == ["ten", "12", "ns"]


def test_a_row_of_values_is_not_a_heading():
    grid = table([("Inputs", 2), "Function"], ["C = H", "D = L", "Forward"], ["C = L", "D = H", "Reverse"])
    assert grid["columns"] == ["Inputs", "Inputs", "Function"] and grid["rows"][0] == ["C = H", "D = L", "Forward"]
    grid = table([("PARAMETER", 2), "MIN", "MAX", "UNIT"], ["V(ESD)", "Discharge", "", "", ""], ["VDD", "Supply", "2", "5", "V"])
    assert grid["columns"][:3] == ["PARAMETER", "PARAMETER", "MIN"] and len(grid["rows"]) == 2


def test_conditions_for_the_whole_table_are_not_a_name():
    said = "Operating conditions (unless otherwise indicated): 1.8 V to 5.5 V at -40 to 85 °C"
    grid = table([("DC", 2), (said, 3)], ["No.", "Name", "Min.", "Max.", "Units"], ["D1", "Supply", "1.8", "5.5", "V"], ["D2", "Standby", "", "1", "µA"])
    assert grid["columns"] == ["No.", "Name", "Min.", "Max.", "Units"] and grid["conditions"] == f"DC; {said}"
    chunk = table_chunks({**grid, "caption": "DC", "continued": False}, "")[0]
    assert chunk["text"].startswith(f"For the whole table: DC; {said}\nNo.: D1; Name: Supply; Min.: 1.8")


def test_headings_and_conditions_stay_when_a_table_is_cut():
    rows = [[str(n), "125.5 (266.93) and some more text", "62.5 (118.63)"] for n in range(60)]
    chunks = table_chunks({"caption": "Table 6-1", "conditions": "VDD = 3.3 V", "continued": False, "columns": ["RATE", "FSR / ±4.096V", "FSR / ±2.048V"], "rows": rows}, "")
    assert len(chunks) > 2
    assert all(c["text"].startswith("For the whole table: VDD = 3.3 V\n") and "FSR / ±2.048V: 62.5" in c["text"] for c in chunks)


def test_neighbouring_columns_with_one_value():
    assert span_name(["FSR / ±6.144V", "FSR / ±4.096V", "FSR / ±0.256V"]) == "FSR / ±6.144V to ±0.256V"
    assert span_name(["-40 to 85 °C / Min", "-40 to 85 °C / Max"]) == "-40 to 85 °C / Min to Max"
    assert row_text(["Min", "Typ", "Max"], ["5", "5", ""]) == "Min to Typ: 5"


def lines(*texts: str, start: float = 100) -> list[dict]:
    return [{"text": t, "top": start + 10 * i, "bottom": start + 10 * i + 8, "words": []} for i, t in enumerate(texts)]


def test_marks_of_notes():
    assert marks_in("13 (¹)") == {"1"} and marks_in("ICC (Notes 4, 5)") == {"4", "5"} and marks_in("tpd [2]") == {"[2]"} and marks_in("Ptot *") == set()
    assert marks_in("Current(²) 5.5*") == {"2", "*"}
    assert marks_in("16 (16), 10⁵ cycles, 5 cm²") == set()
    assert [mark_of(t) for t in ("(1) Of value", "1. Mounted", "[2] tpd is", "Note 4: ICCA", "¹ Pulsed", "* Limited", "Mounted on")] == ["1", "1", "[2]", "4", "1", "*", None]


THERMAL = {"caption": "Table 2. Thermal data", "continued": False, "columns": ["Symbol", "Value"], "rows": [["Rth j-case", "3"], ["Rth j-amb", "13 (¹)"]]}


def test_a_single_note_belongs_to_its_table():
    note = "1. Mounted on aluminum substrate"
    notes = notes_below(THERMAL, lines(note, "3 Electrical data"), 95, 400)
    assert notes == {"1": note}
    assert table_chunks({**THERMAL, "notes": notes}, "")[0]["text"].endswith(f"Note below the table: {note}")
    assert text_chunks([note, "All values are typical unless noted otherwise."], "2 Ratings", (note,))[1] == "2 Ratings"  # not a heading


def test_notes_over_several_lines_and_only_those_in_use():
    notes = notes_below(THERMAL, lines("(1) Device on a board of 25 cm² with", "70 µm copper.", "(2) Of another table"), 95, 400)
    assert notes == {"1": "(1) Device on a board of 25 cm² with 70 µm copper."}
    assert notes_below(THERMAL, lines("1. Introduction", start=300), 95, 400) == {}  # too far below
    assert notes_below(THERMAL, lines("(1) Of the next table", start=300), 95, 290) == {}


def test_a_note_goes_only_with_the_rows_that_use_it():
    rows = [["Long parameter name " * 8, str(n)] for n in range(12)] + [["Peak current", "3 (¹)"]]
    chunks = table_chunks({**THERMAL, "rows": rows, "notes": {"1": "(1) Pulsed"}}, "")
    assert ["(1) Pulsed" in c["text"] for c in chunks] == [False] * (len(chunks) - 1) + [True]


def test_notes_on_a_later_page():
    first = {"page": 2, "text": "", "tables": [{"caption": "", "columns": ["Name", "Max"], "rows": [["Supply (Note 5)", "200"]], "lefts": [0, 90]}]}
    second = {"page": 3, "text": "Note 4: Clocked.\nNote 5: Current is the averaged input current, which\nincludes the conversion.\nNote 6: Other", "tables": []}
    join_continued([first, second])
    assert first["tables"][0]["notes"] == {"5": "Note 5: Current is the averaged input current, which includes the conversion."}


def test_notes_of_a_table_over_two_pages_reach_both_parts():
    part = lambda n, value, notes: {"page": n, "text": "", "tables": [{"caption": "Table 4" if n == 1 else "", "columns": ["Name", "Max"], "rows": [["A", value]], "lefts": [0, 90], "notes": notes}]}
    pages = [part(1, "3 (¹)", {}), part(2, "4", {"1": "(1) Pulsed"})]
    join_continued(pages)
    assert pages[0]["tables"][0]["notes"] == {"1": "(1) Pulsed"}


def test_a_title_can_hold_a_decimal():
    assert HEADING.match("5.9 Timing Requirements: VCCA = 1.8V ± 0.15V")
    assert HEADING.match("7.2 Characteristics at 3.3 V")
    assert not HEADING.match("3 Volts are enough. The regulator then starts.")


def test_the_condition_printed_above_a_table_stays_with_it():
    box = (0, 130, 400, 300)
    said = "over recommended temperature range, VCCA = 1.8V ± 0.15V (unless otherwise noted)"
    assert conditions_above(lines("5.9 Timing Requirements: VCCA = 1.8V ± 0.15V", said, start=108), box) == said
    assert conditions_above(lines("ELECTRICAL CHARACTERISTICS", "(VCC = 2.3V to 5.5V, TA = -40°C", "to +85°C, unless otherwise noted.)", start=98), box).endswith("(VCC = 2.3V to 5.5V, TA = -40°C to +85°C, unless otherwise noted.)")
    assert conditions_above(lines("The next table lists the pins of the device.", start=118), box) == ""
    assert conditions_above(lines("TA = 25°C", start=60), box) == ""  # too far away
    assert conditions_above(lines(*["A long paragraph with VCC = 3 V in it"] * 7, start=60), box) == ""
