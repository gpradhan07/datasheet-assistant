"""Is a PDF recognised as a datasheet? These run on short made-up pages, so no PDF is needed."""

from check import ENOUGH, is_contents, maker, part_numbers, signs

COVER = "LM358 Dual operational amplifier\nTexas Instruments\nFeatures\nWide supply range"
CONTENTS = "\n".join(f"{n}.1 Electrical characteristics .......... {n}" for n in range(1, 9))
VALUES = "6.5 Electrical Characteristics\nPARAMETER TEST CONDITIONS MIN TYP MAX UNIT\nInput offset voltage 2 5 mV"
LIMITS = "6.1 Absolute Maximum Ratings\nSupply voltage 36 V"


def score(pages):
    return sum(s["weight"] for s in signs(pages))


def test_a_datasheet_is_recognised():
    assert score([COVER, VALUES, LIMITS]) >= ENOUGH


def test_other_documents_are_not():
    assert score(["A study of language models\nAbstract\nWe train a model on text.", "Results\nThe datasheet for our data is in the appendix."]) < ENOUGH
    assert score(["Invoice\nTotal 120.00", "Maximum rating of a film: 5 stars"]) < ENOUGH


def test_datasheets_of_finished_products_are_recognised():
    # Some PDFs have no spaces between the words.
    sensor = ["Datasheet\nAir Quality Sensor\nMeasure indoor air quality", "Humidity\nRange:0to100%RH\nAccuracy:±6%RH",
              "Power\nMaxpowerconsumption:6.9W\nOperating conditions\nHumidity:0–90%RH(non-condensing)\nWeight\n830g(1.8lb)"]
    camera = ["Camera Module\nOverview", "Specification\nSize: 25 × 24 × 11.5 mm\nOperating temperature: 0 to 50 °C\nCompliance: FCC Part 15, RoHS"]
    assert score(sensor) >= ENOUGH
    assert score(camera) >= ENOUGH


def test_a_few_product_words_are_not_enough():
    assert score(["Image recognition\nWe use inputs of 224 x 224", "The accuracy is 93.2 ± 0.4\nWeight decay 0.0001"]) < ENOUGH
    assert score(["How to write a datasheet for a dataset", "The power supply of the lab"]) < ENOUGH


def test_the_contents_page_is_not_the_page_shown():
    assert is_contents(CONTENTS)
    assert next(s for s in signs([COVER, CONTENTS, VALUES]) if s["name"] == "Electrical characteristics")["page"] == 3


def test_part_and_maker_come_from_the_text():
    assert part_numbers([COVER + "\nISO9001 SOT23 RS485"], "") == ["LM358"]
    assert part_numbers(["nRF52811 SoC Product Brief\nPackage WLCSP33, core M4"], "") == ["nRF52811"]
    assert maker([COVER]) == "Texas Instruments"
    assert maker(["No name here"]) == ""
