import { afterAll, beforeAll, expect, test } from "vitest";
import { matchingRow, mergeCells } from "@/components/source";
import { openDatabase, type Database } from "@/lib/db";
import { countQuestion } from "@/lib/limits";
import { combine, search } from "@/lib/search";
import { numbers, questionTerms, terms } from "@/lib/text";
import { addPassages } from "./helpers";

let db: Database;
beforeAll(async () => {
  delete process.env.DATABASE_URL;
  db = await openDatabase(":memory:");
  await addPassages(db);
});
afterAll(() => db.close());

test("pin names match however they are written", () => {
  expect(terms("VDD_IO")).toEqual(expect.arrayContaining(["vdd_io", "vddio", "vdd", "io"]));
  expect(terms("What is the max. voltage?")).toEqual(terms("maximum voltages"));
});

test("numbers are read the same way in every notation", () => {
  expect(numbers("20 000 hPa, 0x60, 3.60 V, 5×10³, −30")).toEqual(["20000", "0x60", "3.6", "5", "10^3", "30"]);
});

test("everyday words also look for datasheet words, with less weight", () => {
  const words = questionTerms("How many erase cycles can it take?");
  expect(words.get("erase")).toBe(1);
  expect(words.get("endurance")).toBe(0.5);
});

test("rankings are combined", () => {
  expect(combine([1, 2, 3], [3, 4])[0]).toBe(3);
  expect(combine([], [])).toEqual([]);
});

test("search finds the right passage by keyword and stays inside one datasheet", async () => {
  const found = await search(db, "chip-a", "maximum supply voltage", null, 5);
  expect(found[0]).toMatchObject({ id: "a1", page: 8, table: { columns: ["Parameter", "Max"] } });
  expect(found.map((p) => p.id)).not.toContain("b1");
  expect(await search(db, "chip-a", "zebra", null, 5)).toEqual([]);
});

test("search by meaning finds a passage that shares no words with the question", async () => {
  const vector = Array.from({ length: 768 }, (_, i) => (i === 2 ? 1 : 0));
  expect((await search(db, "chip-a", "zebra", vector, 1))[0].id).toBe("a3");
});

test("search by meaning waits until the whole datasheet is ready", async () => {
  const vector = Array.from({ length: 768 }, (_, i) => (i === 2 ? 1 : 0));
  const [{ id, embedding }] = await db.query<{ id: string; embedding: string }>(
    `select id, embedding::text as embedding from chunks where datasheet = 'chip-a' and id <> 'a3' limit 1`);
  await db.query(`update chunks set embedding = null where id = $1`, [id]);
  expect(await search(db, "chip-a", "zebra", vector, 1)).toEqual([]);
  await db.query(`update chunks set embedding = $2::vector where id = $1`, [id, embedding]);
  expect((await search(db, "chip-a", "zebra", vector, 1))[0].id).toBe("a3");
});

test("the row that holds the answer is highlighted", () => {
  const rows = [["Supply voltage", "3.6"], ["Sleep current", "0.3"], ["Supply current", "3.6"]];
  expect(matchingRow(rows, "It is 0.3 µA.", "")).toBe(1);
  expect(matchingRow(rows, "", "What is the supply voltage?")).toBe(0);
  expect(matchingRow(rows, "", "zebra")).toBe(-1);
  expect(matchingRow([["Quiescent", "5", "100"], ["Shutdown", "25", "300"]], "25 nA typical, 300 nA maximum", "")).toBe(1);
  expect(matchingRow([["Bus 6"], ["Sleep"]], "The LSM6DSL has a sleep mode.", "")).toBe(-1);
});

test("merged cells are shown once, equal numbers are not", () => {
  expect(mergeCells(["VIN", "Supply voltage", "Supply voltage", "5", "5", "V"]).map((c) => [c.text, c.span]))
    .toEqual([["VIN", 1], ["Supply voltage", 2], ["5", 1], ["5", 1], ["V", 1]]);
});

test("each visitor has a daily limit, and so does everyone together", async () => {
  process.env.QUESTIONS_PER_VISITOR = "2";
  process.env.QUESTIONS_PER_DAY = "3";
  process.env.QUESTIONS_PER_NETWORK = "3";
  expect(await countQuestion(db, "ann", "1.1.1.1")).toBeNull();
  expect(await countQuestion(db, "ann", "1.1.1.1")).toBeNull();
  expect(await countQuestion(db, "ann", "1.1.1.1")).toContain("today's 2");
  expect(await countQuestion(db, "bob", "1.1.1.1")).toBeNull(); // the same address, another person
  expect(await countQuestion(db, "cid", "1.1.1.1")).toContain("network");
  expect(await countQuestion(db, "dan", "3.3.3.3")).toContain("used up");
  const [{ found }] = await db.query<{ found: number }>(`select count(*)::int as found from usage where visitor like '%1.1.1.1%' or visitor like '%ann%'`);
  expect(found).toBe(0);
});
