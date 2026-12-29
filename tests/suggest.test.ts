import { describe, expect, it } from "vitest";
import { suggestions } from "@/lib/suggest";

const text = (body: string) => ({ title: "", text: body, table: null });
const table = (columns: string[], rows: string[][], title = "Electrical characteristics") => ({ title, text: "", table: { columns, rows } });
const COLUMNS = ["Parameter", "Conditions", "Min", "Typ", "Max", "Unit"];

describe("suggestions", () => {
  it("asks about parameters that have a value in this PDF", () => {
    const got = suggestions([table(COLUMNS, [["Shutdown current(¹)", "", "", "2", "", "nA"], ["Supply", "Supply", "Supply", "Supply", "Supply", "Supply"], ["Input leakage current", "", "", "", "", "nA"]])]);
    expect(got).toEqual(["What is the shutdown current?"]);
  });

  it("gives different PDFs different questions", () => {
    const diode = suggestions([table(COLUMNS, [["Forward voltage", "", "", "", "1", "V"]]), text("Operating temperature range -55 °C to 150 °C")]);
    const radio = suggestions([text("Bluetooth 5 radio. 192 KB flash, 24 KB RAM"), text("Arm Cortex-M4 CPU at 64 MHz")]);
    expect(diode.filter((q) => radio.includes(q))).toEqual([]);
    expect(radio).toContain("How much flash memory does it have?");
  });

  it("reads names from the first row when one title covers all columns, also in the next passage", () => {
    const wide = Array<string>(4).fill("ELECTRICAL CHARACTERISTICS");
    const got = suggestions([table(wide, [["PARAMETER", "SYMBOL", "VALUE", "UNIT"], ["Forward voltage", "VF", "1", "V"]]), table(wide, [["Reverse current", "IR", "25", "nA"]])]);
    expect(got).toEqual(["What is the forward voltage?", "What is the reverse current?"]);
  });

  it("does not take a word in passing for a feature", () => {
    const pages = [text("Applications\nBluetooth headsets"), ...Array.from({ length: 60 }, () => text("A resistor can be used"))];
    expect(suggestions(pages)).toEqual(["What are its main applications?"]);
  });

  it("asks about a finished product what people want to know of it", () => {
    const got = suggestions([text("System on chip (SoC)\nStorage\nHigh Frequency: 1 sample/second"), text("Accuracy: ± 1 °C"), text("Power\nTypical power consumption: 2.8 W\nMax power consumption: 6.9 W"), text("Weight\n830 g (1.8 lb)\nVibration resistance: 20 g")]);
    expect(got).toEqual(["What is the maximum power consumption?", "How accurate is it?", "How much does it weigh?"]);
  });

  it("skips registers and never gives more than four or none", () => {
    const names = ["Supply current", "Output voltage", "Clock frequency", "Input resistance", "Gain accuracy"];
    expect(suggestions([table(COLUMNS, names.map((n) => [n, "", "1", "2", "3", "V, A, Hz or Ω"]))])).toHaveLength(4);
    expect(suggestions([table(COLUMNS, [["Output voltage", "", "1", "2", "3", "V"]], "CTRL register")])).toEqual(["What is it used for?"]);
  });
});
