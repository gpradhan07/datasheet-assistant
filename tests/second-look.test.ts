import { expect, test } from "vitest";
import { isContents, secondLook } from "@/lib/second-look";
import type { Passage } from "@/lib/types";

const read = (page: number, text: string): Passage => ({ id: `x-p${page}-1`, page, kind: "table", title: "Ratings", text, table: null });
const PLAIN = "Reverse Current Per Segment IR 100 μA VR=5V\nForward Voltage VF 2.0 2.6 V";

test("a page that both read alike stays as it is", () => {
  const page = read(1, "PARAMETER: Reverse Current; MAX: 100; UNIT: µA\nPARAMETER: Forward Voltage; TYP: 2.0; MAX: 2.6; UNIT: V");
  expect(secondLook("x", [page], [PLAIN])).toEqual([page]);
});

test("a page with µ read as m is replaced", () => {
  const found = secondLook("x", [read(1, "PARAMETER: Reverse Current; MAX: 100; UNIT: m A")], [PLAIN]);
  expect(found.map((p) => p.text).join()).toContain("100 µA");
  expect(found.map((p) => p.text).join()).not.toContain("m A");
});

test("a page that the reader skipped is added", () => {
  const ratings = Array.from({ length: 8 }, (_, i) => `Maximum current of output ${i} ${".".repeat(40)} ${i}5 mA`).join("\n");
  const found = secondLook("x", [read(1, "Supply voltage 3.6 V")], ["Supply voltage 3.6 V", ratings]);
  expect(found.map((p) => p.page)).toEqual([1, 2]);
  expect(found[1].text).toContain("output 2 … 25 mA");
});

test("a page that lost many values gets the plain text as well", () => {
  const found = secondLook("x", [read(1, "Supply voltage; MAX: 3.6 V")], ["Supply 3.6 V\nOutput 25 mA\nInput 20 mA\nPower 700 mW"]);
  expect(found).toHaveLength(2);
});

test("without the reader, the plain text is enough", () => {
  expect(secondLook("x", [], ["The maximum RMS on-state current of this triac is 4 A."])).toHaveLength(1);
});

test("a table of contents is not added, and without plain text nothing is lost", () => {
  const contents = Array.from({ length: 8 }, (_, i) => `${i}.0 Chapter ${".".repeat(40)} ${i}5`).join("\n");
  expect(isContents(contents)).toBe(true);
  expect(secondLook("x", [], [contents])).toEqual([]);
  expect(secondLook("x", [read(3, "a")], [])).toHaveLength(1);
});
