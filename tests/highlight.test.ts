import { expect, test } from "vitest";
import { markedTexts } from "@/components/source";
import { placeOf, type Piece } from "@/lib/highlight";
import type { Passage } from "@/lib/types";

const at = (y: number, ...cells: [number, string][]): Piece[] => cells.map(([x, text]) => ({ text, x, y, w: text.length * 5, h: 10 }));

const PAGE = [
  ...at(10, [50, "7.3 Recommended Operating Conditions"]),
  ...at(40, [50, "V"], [300, "1.8"], [350, "6.5"], [400, "V"]), { text: "IN", x: 55, y: 44, w: 8, h: 6 }, ...at(40, [100, "Supply voltage"]),
  ...at(60, [50, "Effective"], [300, "1.51"], [350, "2.9"], [400, "µH"]), ...at(71, [50, "inductance"]),
  ...at(100, [50, "The device starts at 1.8 V and stops below 1.6 V."]),
];

test("a table row is found with all its cells", () => {
  const box = placeOf(PAGE, "VIN Supply voltage 1.8 6.5 V")!;
  expect(box).toMatchObject({ x: 50, y: 40 });
  expect(box.x + box.w).toBe(405);
  expect(box.h).toBeLessThan(14);
});

test("a cell that takes two lines belongs to its row", () => {
  expect(placeOf(PAGE, "Effective inductance 1.51 2.9 µH")).toMatchObject({ y: 60, h: 21 });
});

test("text that is not on the page is not marked", () => {
  expect(placeOf(PAGE, "Thermal shutdown threshold 160 °C typical")).toBeNull();
  expect(placeOf([], "anything")).toBeNull();
});

test("the same number in two rows: the row about the question is marked", () => {
  const passage: Passage = {
    id: "1", page: 8, kind: "table", title: "", text: "",
    table: { columns: ["Parameter", "Condition", "Typ", "Unit"], rows: [["Line regulation", "VOUT = 1.8 V", "0", "%/V"], ["Switching frequency", "VIN = 3.6 V", "1.8", "MHz"]] },
  };
  const result = { status: "answered" as const, short: "1.8 MHz typical", answer: "The switching frequency is 1.8 MHz.", sources: [passage] };
  expect(markedTexts([passage], result, "What is the switching frequency?")).toEqual(["Switching frequency VIN = 3.6 V 1.8 MHz"]);
});
