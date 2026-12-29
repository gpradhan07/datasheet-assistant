import { afterAll, beforeAll, expect, test } from "vitest";
import { openDatabase, type Database } from "@/lib/db";
import { allRatings, readRating, removeRating, saveRating } from "@/lib/ratings";
import { addPassages } from "./helpers";

let db: Database;
beforeAll(async () => { delete process.env.DATABASE_URL; db = await openDatabase(":memory:"); await addPassages(db); });
afterAll(() => db.close());
const sent = { datasheet: "chip-a", question: "What is the maximum supply voltage?", answer: "3.6 V", pages: [8], model: "m", good: true };

test("a rating is kept, a second one for the same answer replaces it, and it can be removed", async () => {
  expect(await saveRating(db, readRating(sent)!)).toBe("saved");
  expect(await saveRating(db, readRating({ ...sent, good: false, reason: "Wrong value", note: "It is 3.3 V" })!)).toBe("saved");
  const all = await allRatings(db);
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({ part: "CHIP-A", good: false, reason: "Wrong value", note: "It is 3.3 V", pages: [8], day: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
  await removeRating(db, all[0].id);
  expect(await allRatings(db)).toEqual([]);
});

test("a rating for an unknown datasheet, or without its parts, is refused", async () => {
  expect(await saveRating(db, readRating({ ...sent, datasheet: "nope" })!)).toBe("unknown");
  expect(readRating({ ...sent, good: "yes" })).toBeNull();
  expect(readRating({ ...sent, answer: " " })).toBeNull();
  expect(readRating(null)).toBeNull();
  expect(readRating({ ...sent, note: "x".repeat(9000), pages: ["8", -1, 2] })).toMatchObject({ note: "x".repeat(500), pages: [2] });
});
