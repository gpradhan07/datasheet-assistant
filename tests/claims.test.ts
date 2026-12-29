/** A number can be printed in the table and still be the wrong one. */

import { expect, test } from "vitest";
import { contradiction, mismatch, sameQuestion } from "@/lib/claims";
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

test("the condition of a value is not taken for a result", () => {
  const led = table("Parameter: Forward Voltage IF = 10mA; Symbol: VF; Typ: 1.9; Max: 2.3; Unit: V\nParameter: Reverse Current (VR = 5V); Symbol: IR; Typ: -; Max: 10; Unit: µA");
  expect(contradiction("What is the typical forward voltage at 10 mA?", "1.9 V typical", ["The typical forward voltage is 1.9 V when the forward current (IF) is 10 mA."], led)).toBeUndefined();
  expect(contradiction("What is the forward voltage?", "1.9 V typical", ["It is 1.9 V at 10 mA."], led)).toBeUndefined();
  expect(contradiction("What is the maximum reverse current?", "10 mA", [], led)).toBe("The table gives 10 in µA, not in mA.");
});

test("a unit such as 1/fADC is not taken for a number", () => {
  const adc = table("Parameter: Calibration time; Min: 83; Unit: 1/fADC\nParameter: Sampling switch resistance; Max: 1; Unit: kΩ");
  expect(contradiction("How long does the ADC calibration take?", "83 1/fADC", ["The calibration time is 83 1/fADC, typical."], adc) ?? "").not.toContain("gives 1 ");
});

test("a short answer that does not fit the explanation is noticed", () => {
  const thermal = ["It is 66 °C/W for junction-ambient, 35 °C/W for junction-board and 17 °C/W for junction-case."];
  expect(mismatch("What is the thermal resistance of the LQFP48 package?", "33 °C/W to 35 °C/W", thermal)).toBe("33");
  expect(mismatch("What is the thermal resistance of the LQFP48 package?", "66 °C/W junction-ambient", thermal)).toBeUndefined();
});

test("the same value written in another way fits", () => {
  expect(mismatch("", "10 kcycles minimum", ["It lasts at least 10,000 cycles."])).toBeUndefined();
  expect(mismatch("", "0.5 mA", ["It takes 500 µA."])).toBeUndefined();
  expect(mismatch("What is the current at 3 V?", "25 nA at 3 V", ["It takes 25 nA."])).toBeUndefined();
  expect(mismatch("", "Yes, it has 2 modes", ["It has two low-power modes."])).toBeUndefined();
});
