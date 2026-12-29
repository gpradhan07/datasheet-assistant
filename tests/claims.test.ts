/** A number can be printed in the table and still be the wrong one. */

import { expect, test } from "vitest";
import { contradiction, sameQuestion } from "@/lib/claims";
import type { Passage } from "@/lib/types";

const table = (text: string): Passage[] => [{ id: "t", page: 8, kind: "table", title: "Electrical specification", text, table: null }];
const supply = table("Parameter: Supply voltage; Symbol: VDD; Min: 1.71; Typ: 1.8; Max: 3.6; Unit: V\nParameter: Sleep current; Symbol: IDDSL; Min: ; Typ: 0.1; Max: 0.3; Unit: µA");
const check = (question: string, short: string, answer = short) => contradiction(question, short, [answer], supply);

test("the right value is left alone", () => {
  expect(check("What is the maximum supply voltage?", "3.6 V", "The maximum supply voltage is 3.6 V.")).toBeUndefined();
  expect(check("What is the minimum supply voltage?", "1.71 V minimum")).toBeUndefined();
  expect(check("What is the supply voltage range?", "1.71 V to 3.6 V", "The supply voltage runs from 1.71 V to 3.6 V.")).toBeUndefined();
  expect(check("What is the sleep current?", "0.1 µA typical, 0.3 µA maximum")).toBeUndefined();
});

test("the minimum given as the maximum is caught, and the other way round", () => {
  expect(check("What is the maximum supply voltage?", "1.71 V")).toBe("The table gives 1.71 V as the minimum, not the maximum.");
  expect(check("What is the minimum supply voltage?", "3.6 V")).toBe("The table gives 3.6 V as the maximum, not the minimum.");
});

test("a typical value called maximum is caught, also when the question did not ask for one", () => {
  expect(check("How much current does it take in sleep mode?", "0.1 µA maximum")).toContain("as the typical, not the maximum");
});

test("a wrong unit is caught", () => {
  expect(check("What is the maximum sleep current?", "0.3 mA")).toBe("The table gives 0.3 in µA, not in mA.");
});

test("text without a table is not judged", () => {
  expect(contradiction("What is the maximum supply voltage?", "1.71 V", [], [{ id: "x", page: 1, kind: "text", title: "", text: "It works from 1.71 V to 3.6 V.", table: null }])).toBeUndefined();
});

test("the same question in other letters is the same question", () => {
  expect(sameQuestion("What is the  Supply voltage?")).toBe(sameQuestion("what is the supply voltage"));
  expect(sameQuestion("What is the minimum supply voltage?")).not.toBe(sameQuestion("What is the maximum supply voltage?"));
});
