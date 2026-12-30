import { expect, test } from "vitest";
import { checkReply } from "@/lib/answer";
import { fullNames, otherPart } from "@/lib/part-names";
import type { Passage } from "@/lib/types";

const page = (text: string): Passage => ({ id: "x", page: 13, kind: "table", title: "", text, table: null });
const CHARGE = page(`PARAMETER: Battery charge voltage; TEST CONDITIONS: ('72, '73, '74, '75); MIN: 4.16; TYP: 4.20; MAX: 4.23; UNIT: V
PARAMETER: Battery charge voltage; TEST CONDITIONS: ('79); MIN: 4.059; TYP: 4.100; MAX: 4.141; UNIT: V`);
const QUESTION = "What is the typical battery regulation voltage of the BQ24075?";
const [named] = fullNames([CHARGE], QUESTION);

test("short part names are written in full", () => {
  expect(named.text).toContain("(BQ24072, BQ24073, BQ24074, BQ24075)");
  expect(named.text).toContain("(BQ24079)");
});

test("a year is not a part name", () => {
  const year = page("Copyright '98, made for the BQ24075");
  expect(fullNames([year], QUESTION)).toEqual([year]);
});

test("a value from the row of another part is noticed", () => {
  expect(otherPart(QUESTION, "4.100 V typical", [named])).toBe("BQ24079");
  expect(otherPart(QUESTION, "4.20 V typical for the BQ24075", [named])).toBeUndefined();
  expect(otherPart("What is the battery voltage?", "4.100 V typical", [named])).toBeUndefined();
});

test("such an answer is refused, so the next model is asked", () => {
  const reply = { found: true, short: "4.100 V typical", answer: "The battery charge voltage of the BQ24075 is 4.100 V.", sources: [1] };
  expect(checkReply(reply, QUESTION, [named], QUESTION)).toMatchObject({ unsure: true, refused: true, notice: "This value is for the BQ24079." });
});

test("a value that stands in a row without part names is fine", () => {
  const shared = page("PARAMETER: Input voltage; MAX: 6.6; UNIT: V\nPARAMETER: Other; TEST CONDITIONS: BQ24079; MAX: 6.6; UNIT: V");
  expect(otherPart(QUESTION, "6.6 V", [shared])).toBeUndefined();
});
