/** A value counts only with its row, column, unit, sign, condition and note. Each test comes from a mistake that was found with a
 * real datasheet, or shows the same thing with another kind of component. */

import { expect, test } from "vitest";
import { buildInput, checkReply, withheld } from "@/lib/answer";
import { contradiction, misplaced, unclear } from "@/lib/claims";
import { MOST, PASSAGES, pointsTo, tableOf, TABLES, withTables } from "@/lib/find";
import { numbers, printed, wrongSign } from "@/lib/text";
import type { Passage } from "@/lib/types";

const page = (text: string, title = "", id = "t", kind: Passage["kind"] = "table"): Passage => ({ id, page: 8, kind, title, text, table: null });
const reply = (short: string, answer = short) => ({ found: true, short, answer, sources: [1] });
const judge = (question: string, short: string, text: string, answer = short) => checkReply(reply(short, answer), question, [page(text)], question);

test("numbers in neighbouring table cells stay apart", () => {
  expect(numbers("600 160 ns")).toEqual(["600", "160"]);
  expect(numbers("1010 140 µA")).toEqual(["1010", "140"]);
  expect(numbers("4.7 100 250 mA")).toEqual(["4.7", "100", "250"]);
  expect(numbers("10 125 °C")).toEqual(["10", "125"]);
  expect(numbers("1 010 110")).toEqual(["1", "010", "110"]); // bits
});

test("thousands stay one number", () => {
  expect(numbers("100,000 cycles, 1,048,576 bits, 32,768 Hz")).toEqual(["100000", "1048576", "32768"]);
  expect(numbers("10 000 hours, 1 048 576 bits, 32\u00a0768 Hz")).toEqual(["10000", "1048576", "32768"]);
  expect(numbers("1,234.5")).toEqual(["1234.5"]);
  expect(numbers("5, 10, 200 and 10,20,100")).toEqual(["5", "10", "200", "10", "20", "100"]);
});

test("powers of ten and decimals are kept", () => {
  expect(numbers("10⁵ cycles")).toEqual(["10^5"]);
  expect(numbers("10^5 and 10^(-6)")).toEqual(["10^5", "10^-6"]);
  expect(numbers("2.5 × 10⁻⁶ and 2.5E-6")).toEqual(["2.5", "10^-6", "2.5", "10^-6"]);
  expect(numbers("0x1E5, 7.8125 µV, 0.05")).toEqual(["0x1e5", "7.8125", "0.05"]);
  expect(numbers("13 (¹)")).toEqual(["13", "1"]);
});

test("what is printed can be read in more than one way, what is answered cannot", () => {
  expect([...printed("tHIGH 600 160 ns")]).toEqual(expect.arrayContaining(["600", "160"]));
  expect(printed("endurance 32 768 cycles").has("32768")).toBe(true);
  expect(printed("endurance 10⁵ cycles").has("100000")).toBe(true);
  expect(printed("5 × 10⁵ cycles").has("500000")).toBe(true);
  expect(printed("endurance 10⁵ cycles").has("105")).toBe(false);
  expect(printed("It has three low-power modes").has("3")).toBe(true);
});

test("a right value next to another one gives no false alarm", () => {
  expect(judge("What is the high-speed clock high time?", "160 ns", "tHIGH: SCL high period 600 160 ns")).toMatchObject({ status: "answered", notice: undefined });
  expect(judge("What is the current in standby?", "140 µA", "Measuring 1010 140 µA")).toMatchObject({ status: "answered", notice: undefined });
});

test("a rounded or shortened value is refused", () => {
  const lsb = "FSR: ±0.256 V; LSB SIZE: 7.8125 µV\nFSR: ±0.512 V; LSB SIZE: 15.625 µV";
  expect(judge("What is the LSB size at ±0.256 V?", "7.8125 µV", lsb).refused).toBeUndefined();
  expect(judge("What is the LSB size at ±0.256 V?", "7.812 µV", lsb)).toMatchObject({ refused: true, notice: "7.812 is not printed in the cited text." });
  expect(judge("What is the LSB size at ±0.256 V?", "7.81 µV", lsb).refused).toBe(true);
  expect(judge("What is the reference voltage?", "1.2 V", "Parameter: Reference; Typ: 1.225; Unit: V").refused).toBe(true);
});

test("a lost or invented minus sign is noticed", () => {
  expect(wrongSign("40 °C", "TA: –40 to +85 °C")).toBe("40 °C");
  expect(wrongSign("-85 °C", "TA: –40 to +85 °C")).toBe("-85");
  expect(wrongSign("-40 °C to 85 °C", "TA: –40 to +85 °C")).toBeUndefined();
  expect(wrongSign("-0.3 V", "Input: GND – 0.3; Max: VDD + 0.3")).toBeUndefined();
  expect(wrongSign("The range is -6.144 V to +6.144 V", "FSR = ±6.144V")).toBeUndefined();
  expect(wrongSign("50 V", "VDSS: –50 V")).toBeUndefined(); // the size alone is common
  expect(wrongSign("10-20 V", "10 to 20 V")).toBeUndefined();
  expect(judge("What is the lowest storage temperature?", "55 °C", "Parameter: Storage temperature; Min: –55; Max: 150; Unit: °C").refused).toBe(true);
});

const NOISE = `DATA RATE / (SPS): 475; FSR / ±4.096V: 125 (227.38); FSR / ±2.048V: 62.5 (79.08); FSR / ±0.512 V: 15.62 (32.13)
DATA RATE / (SPS): 860; FSR / ±4.096V: 125 (266.93); FSR / ±2.048V: 62.5 (118.63); FSR / ±0.512 V: 15.62 (40.78)`;
const GAIN = "What is the peak-to-peak noise at 860 SPS with the ±2.048 V range?";

test("a value from the column of another range is refused", () => {
  expect(judge(GAIN, "118.63 µV", NOISE).refused).toBeUndefined();
  expect(judge(GAIN, "40.78 µV", NOISE)).toMatchObject({ refused: true, notice: "The table gives 40.78 under ±0.512 V, not under ±2.048V." });
});

test("a value from the row of another condition is refused", () => {
  expect(judge(GAIN, "79.08 µV", NOISE)).toMatchObject({ refused: true, notice: "The table gives 79.08 in the row for 475, not for 860." });
  const clock = "PARAMETER: Active supply current; SYMBOL: ICCA; CONDITIONS: VCC = 3.63V; MAX: 200; UNITS: µA\nPARAMETER: Active supply current; SYMBOL: ICCA; CONDITIONS: VCC = 5.5V; MAX: 300; UNITS: µA";
  expect(judge("What is the maximum active supply current at VCC = 5.5 V?", "200 µA", clock)).toMatchObject({ refused: true, notice: expect.stringContaining("3.63, not for 5.5") });
  expect(judge("What is the maximum active supply current at VCC = 5.5 V?", "300 µA", clock).refused).toBeUndefined();
  expect(judge("What is the maximum active supply current?", "300 µA at 5.5 V", clock).refused).toBeUndefined();
});

test("columns for temperatures, speed modes and packages are told apart", () => {
  const logic = "Symbol: tpd; Conditions: VCC = 4.5 V; 25 °C / Typ: 19; 25 °C / Max: 32; -40 °C to +125 °C / Max: 48; Unit: ns";
  expect(contradiction("What is the maximum propagation delay at 25 °C?", "32 ns", [], [page(logic)])).toBeUndefined();
  expect(contradiction("What is the maximum propagation delay at 25 °C?", "19 ns maximum", [], [page(logic)])).toContain("as the typical, not the maximum");
  const bus = "Parameter: SCL low time; FAST MODE: 1300; HIGH-SPEED MODE: 160; UNIT: ns";
  expect(misplaced("What is the SCL low time in fast mode?", "1300 ns", ["1300 ns"], [page(bus)])).toBeUndefined();
  const mechanical = "Dim.: A1; mm / Low: 0.10; mm / High: 0.30; inch / Low: 0.004; inch / High: 0.012";
  expect(misplaced("What is the high limit of A1 in mm?", "0.10 mm", ["0.10 mm"], [page(mechanical)])).toBe("The table gives 0.1 under Low, not under High.");
});

test("a maximum from the column of another supply voltage is refused", () => {
  const shifter = "Parameter: tpd A to B; VCCB = 1.8V / MIN: 1.7; VCCB = 1.8V / MAX: 21.9; VCCB = 5V / MIN: 0.4; VCCB = 5V / MAX: 7.4; UNIT: ns";
  const question = "What is the maximum propagation delay from A to B at VCCB = 5 V?";
  expect(misplaced(question, "21.9 ns", ["21.9 ns"], [page(shifter)])).toBe("The table gives 21.9 under VCCB = 1.8V, not under VCCB = 5V.");
  expect(misplaced(question, "7.4 ns", ["7.4 ns"], [page(shifter)])).toBeUndefined();
  const size = "Dim.: A; mm / Min.: 0.90; mm / Max.: 1.45; inch / Min.: 0.035; inch / Max.: 0.057";
  expect(misplaced("What is the largest A in mm?", "0.057 mm", ["0.057 mm"], [page(size)])).toBe("The table gives 0.057 under inch, not under mm.");
});

test("an answer that gives both conditions is fine", () => {
  expect(misplaced(GAIN, "40.78 µV", ["40.78 µV at ±0.512 V, 118.63 µV at ±2.048 V"], [page(NOISE)])).toBeUndefined();
});

test("a condition in the question is not taken for a wrong value", () => {
  const load = "Type: 74HC595; Input / VI: VCC; Input / tr, tf: 6 ns; Load / CL: 50 pF; Load / RL: 1 kΩ";
  expect(misplaced("What rise time is used with CL = 50 pF?", "6 ns", ["6 ns"], [page(load)])).toBeUndefined();
});

const PRESSURE = "Parameter: Current during pressure measurement; Symbol: IDDP; Condition: Max value at -40 °C; Typ: 714; Unit: µA";
const ASKED = "What is the current during pressure measurement?";

test("a column and a condition that disagree are both reported", () => {
  const says = "The datasheet prints 714 µA in the typical column, but the condition beside it says “Max value at -40 °C”. It gives no separate maximum value.";
  expect(unclear(ASKED, [page(PRESSURE)])).toEqual([{ numbers: ["714"], says }]);
  // Neither reading is called wrong, and neither goes without the other.
  for (const short of ["714 µA typical", "714 µA maximum"]) {
    expect(judge(ASKED, short, PRESSURE)).toMatchObject({ status: "answered", unclear: true, notice: says });
    expect(judge(ASKED, short, PRESSURE).refused).toBeUndefined();
  }
  expect(buildInput("X", ASKED, [page(PRESSURE)])).toContain(`<unclear>${says}</unclear>`);
});

test("the same with a minimum of another component", () => {
  const motor = "Parameter: Output current limit; Conditions: Min. limit over temperature; Max.: 2.4; Unit: A";
  expect(unclear("What is the output current limit?", [page(motor)])[0].says).toContain("in the maximum column, but the condition beside it says “Min. limit over temperature”");
});

test("a condition that only names a maximum is no conflict", () => {
  for (const condition of ["VCC = max", "IOUT = IOUT(max)", "f = fmax, TJ max.", "At maximum load"]) {
    expect(unclear(ASKED, [page(PRESSURE.replace("Max value at -40 °C", condition))])).toEqual([]);
  }
  // The maximum has a value of its own.
  expect(unclear(ASKED, [page(PRESSURE.replace("Typ: 714", "Typ: 714; Max: 800"))])).toEqual([]);
  expect(contradiction(ASKED, "714 µA maximum", [], [page(PRESSURE.replace("Max value at -40 °C", "VDD = 3.3 V"))])).toContain("as the typical, not the maximum");
});

test("a limit with both signs is a minimum and a maximum", () => {
  const limits = "Parameter: Output current; Conditions: pins Qn; Max: ±35; Unit: mA\nParameter: Offset; Typ: ±2; Max: ±10; Unit: mV";
  for (const answer of ["The limit is ±35 mA.", "It has a minimum of -35 mA and a maximum of 35 mA."]) {
    expect(judge("What is the output current limit of pin Qn?", "±35 mA", limits, answer)).toMatchObject({ status: "answered", notice: undefined });
  }
  expect(judge("What is the maximum offset?", "±2 mV maximum", limits).refused).toBe(true); // typical stays typical
});

test("min, typ and max in one column", () => {
  const delay = "PARAMETER: VT+ threshold; VCC: 3 V; -40 to 85 °C / MIN TYP(¹) MAX: 1.3 2.2; UNIT: V\nPARAMETER: tpd; VCC = 5 V ± 0.5 V / MIN MAX: 1.5 4.7; UNIT: ns";
  expect(judge("What is the maximum threshold VT+ at VCC = 3 V?", "2.2 V", delay)).toMatchObject({ status: "answered", notice: undefined });
  expect(judge("What is the maximum propagation delay at VCC = 5 V?", "4.7 ns maximum", delay)).toMatchObject({ status: "answered", notice: undefined });
  expect(judge("What is the maximum propagation delay at VCC = 5 V?", "1.5 ns maximum", delay).refused).toBe(true);
});

test("an empty cell is no answer", () => {
  const thermal = "Symbol: Rth j-case; Parameter: Max.; Power SO20: –; Multiwatt 15: 3; Unit: °C/W";
  const question = "What is the junction-to-case thermal resistance of the Power SO20?";
  for (const dash of ["–", "-", "— "]) expect(judge(question, dash, thermal, `It is specified as ${dash}.`).status).toBe("not_found");
  expect(judge(question.replace("Power SO20", "Multiwatt 15"), "3 °C/W maximum", thermal)).toMatchObject({ status: "answered", notice: undefined });
});

test("a maximum in place of the typical value is said to be one", () => {
  const switched = "Parameter: On-resistance; Conditions: Tj = 150 °C; Max: 9.25; Unit: Ω\nParameter: Dropout; Typ: 120; Unit: mV";
  const none = judge("What is the typical on-resistance at 150 °C?", "9.25 Ω maximum", switched);
  expect(none).toMatchObject({ status: "answered", unsure: true, short: "No typical value given here, only 9.25 Ω maximum" });
  expect(none.notice).toBeUndefined();
  expect(judge("What is the maximum dropout?", "120 mV typical", switched).short).toBe("No maximum value given here, only 120 mV typical");
  // The row does have a typical value, or another row has it and the question does not say which one is meant.
  const both = "Parameter: On-resistance; Conditions: Tj = 25 °C; Typ: 2.8; Max: 5; Unit: Ω\nParameter: On-resistance; Conditions: Tj = 150 °C; Max: 9.25; Unit: Ω";
  const notice = "You asked for the typical value. This is the maximum.";
  expect(judge("What is the typical on-resistance?", "5 Ω maximum", both)).toMatchObject({ short: "5 Ω maximum", notice });
  expect(judge("What is the typical on-resistance?", "9.25 Ω maximum", both)).toMatchObject({ short: "9.25 Ω maximum", notice });
  expect(judge("What is the typical on-resistance at Tj = 150 °C?", "9.25 Ω maximum", both).short).toBe("No typical value given here, only 9.25 Ω maximum");
  expect(judge("What is the maximum on-resistance at 150 °C?", "9.25 Ω maximum", switched).unsure).toBeUndefined();
  expect(judge("What is the on-resistance?", "9.25 Ω maximum", switched).unsure).toBeUndefined();
  expect(judge("What is the typical dropout?", "120 mV", switched).unsure).toBeUndefined();
});

test("maximum or typical is only said when the datasheet says it", () => {
  const brief = "Supply range 1.7 V to 3.6 V\nCurrent at 3 V: 0.3 µA in System OFF, no RAM retention 0.5 µA in System OFF, full RAM retention";
  for (const kind of ["maximum", "typical", "minimum"]) {
    expect(judge("What is the System OFF current with full RAM retention?", `0.5 µA ${kind}`, brief, "It is 0.5 µA."))
      .toMatchObject({ status: "answered", short: "0.5 µA", notice: `The datasheet prints this value, but does not call it ${kind}.` });
  }
  expect(judge("What is the supply voltage?", "3.6 V maximum", brief).notice).toBeUndefined(); // the upper end of a range
  expect(judge("How fast is it?", "5 MHz maximum", "The clock runs at up to 5 MHz.").notice).toBeUndefined();
  expect(judge("What does it draw?", "9 mA typical", "Quiescent current is about 9 mA.").notice).toBeUndefined();
});

test("a refused answer leaves no number behind, only the pages", () => {
  const passages = [page("a: 1; b: 2", "", "a"), page("Parameter: Supply; Max: 3.6; Unit: V", "", "b")];
  const checked = checkReply({ found: true, short: "9.9 V", answer: "It is 9.9 V.", values: [{ label: "x", value: "9.9 V" }, { label: "y", value: "8.8 V" }], sources: [2] }, "supply?", passages, "supply?");
  const shown = withheld(checked, passages);
  expect(shown).toMatchObject({ status: "passages", answer: "", refused: true });
  expect(shown.short ?? shown.values).toBeUndefined();
  expect(shown.sources.map((s) => s.id)).toEqual(["b", "a"]);
});

test("the tables that a passage points to come along", async () => {
  const text = page("The LSB size for each range is shown in Table 7-1. See also table 12 and Table 3.", "7.3 Range", "p1", "text");
  const tables = [page("FSR: ±0.256 V; LSB SIZE: 7.8125 µV", "Table 7-1. Full-scale range and LSB size", "t71"), page("Pin: 1", "Table 7-10. Pins", "t710"),
    page("Colour: LSB blue", "Table 12: LSB list", "t12"), page("Weight: 3 g", "Table 3. Mass", "t3")];
  const all = await withTables([text], "What is the LSB size at the 0.256 V range?", (wanted) => tables.filter((t) => wanted.includes(tableOf(t.title)!)));
  expect(all.map((p) => p.id)).toEqual(["p1", "t71", "t12"]); // best first, and nothing that has no word of the question
  expect(await withTables([text, tables[0]], "LSB size", () => [tables[0]])).toHaveLength(2); // not twice
  expect(pointsTo("Tables 5, see table A-3 and Table 6.2.1.")).toEqual(["5", "A-3", "6.2.1"]);
  expect(MOST).toBe(PASSAGES + 2 + TABLES);
});
