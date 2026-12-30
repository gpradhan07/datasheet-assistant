/** Questions about a visitor's own PDF: while it is still being read, and asked a second time. */

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { askEarly, type Asked } from "@/lib/ask-mine";
import { indexOf } from "@/lib/rank";
import type { AskResult, Passage } from "@/lib/types";

const page = (n: number, text: string): Passage => ({ id: `p${n}`, page: n, kind: "text", title: "", text, table: null });
const FIRST = [page(9, "The supply voltage is 3.6 V at most.")];
const ALL = [...FIRST, page(300, "The supply voltage of the flash is 1.8 V.")];
const FOUND = { status: "answered", answer: "3.6 V", sources: [{ id: "p9" }] };
const NOTHING = { status: "not_found", answer: "", sources: [] };
const Q = "What is the supply voltage?";
const signal = () => new AbortController().signal;

let sent: { passages: { id: string }[] }[], replies: object[], steps: string[], kept: Map<string, AskResult>;
beforeEach(() => {
  sent = []; replies = []; steps = []; kept = new Map();
  vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => { sent.push(JSON.parse(body)); return Response.json(replies.shift()); });
});
afterEach(() => vi.unstubAllGlobals());

const setup = (more: Partial<Asked> = {}): Asked => ({
  part: "X", version: "1", isPrivate: async () => false,
  all: Promise.resolve(indexOf(ALL)),
  first: async () => ({ passages: FIRST, page: 40, pages: 1371 }),
  saved: { get: async (key) => kept.get(key), put: async (key, result) => void kept.set(key, result) },
  ...more,
});
const ask = (asked: Asked, question = Q, before: { question: string; answer: string }[] = []) => askEarly(asked, question, before, signal(), (s) => steps.push(s));

test("an early question is answered before all pages are read, and says so", async () => {
  replies = [FOUND];
  const result = await ask(setup({ all: new Promise(() => {}) }));
  expect(result).toMatchObject({ status: "answered", early: { page: 40, pages: 1371 } });
  expect(result.sources[0].page).toBe(9);
  expect(kept.size).toBe(0); // a later page may say more
});

test("'not found' is only said after all pages", async () => {
  replies = [NOTHING, NOTHING];
  const result = await ask(setup());
  expect(result.status).toBe("not_found");
  expect(result.early).toBeUndefined();
  expect(steps).toEqual(["first", "rest"]);
  expect(sent.map((s) => s.passages.length)).toEqual([1, 2]);
});

test("an early answer with a doubt is not used", async () => {
  replies = [{ ...FOUND, notice: "Check this one", unsure: true }, FOUND];
  expect((await ask(setup())).early).toBeUndefined();
  expect(sent).toHaveLength(2);
});

test("when an early answer was refused, the other pages are read", async () => {
  replies = [{ status: "passages", answer: "", sources: [], notice: "It did not pass the check", unsure: true, refused: true }, FOUND];
  const result = await ask(setup());
  expect(result.status).toBe("answered");
  expect(result.early).toBeUndefined();
  expect(sent).toHaveLength(2);
});

test("where the datasheet itself is unclear, all pages say the same, so the answer is kept", async () => {
  replies = [{ ...FOUND, notice: "Two readings", unclear: true }];
  const asked = setup({ first: async () => null });
  await ask(asked);
  expect(await ask(asked)).toMatchObject({ status: "answered", unclear: true });
  expect(sent).toHaveLength(1);
});

test("the same question again does not ask Gemini again", async () => {
  replies = [FOUND];
  const asked = setup({ first: async () => null });
  await ask(asked);
  expect(await ask(asked, "what is the  supply voltage")).toMatchObject({ status: "answered", answer: "3.6 V" });
  expect(sent).toHaveLength(1);
});

test("a follow-up is only the same after the same questions", async () => {
  replies = [FOUND, FOUND];
  const asked = setup({ first: async () => null });
  await ask(asked, "And the maximum?", [{ question: Q, answer: "3.6 V" }]);
  await ask(asked, "And the maximum?", [{ question: "What is the voltage of the flash?", answer: "1.8 V" }]);
  expect(sent).toHaveLength(2);
});

test("an answer from older instructions, a doubtful one and 'not found' are not used again", async () => {
  replies = [{ ...FOUND, notice: "Check this one" }, NOTHING, FOUND, FOUND];
  const none = { first: async () => null };
  for (let i = 0; i < 3; i++) await ask(setup(none));
  await ask(setup({ ...none, version: "2" }));
  expect(sent).toHaveLength(4);
});

test("a private PDF sends nothing and uses no saved answer", async () => {
  replies = [FOUND];
  await ask(setup({ first: async () => null }));
  const result = await ask(setup({ isPrivate: async () => true }));
  expect(result).toMatchObject({ status: "passages", early: { page: 40, pages: 1371 } });
  expect(sent).toHaveLength(1);
});

test("made private while the first pages are read: nothing is sent", async () => {
  let locked = false;
  const result = await ask(setup({ isPrivate: async () => locked, first: async () => { locked = true; return { passages: FIRST, page: 40, pages: 1371 }; } }));
  expect(result.status).toBe("passages");
  expect(sent).toHaveLength(0);
});

test("stopping ends the wait", async () => {
  const stop = new AbortController();
  const wait = askEarly(setup({ first: () => new Promise(() => {}) }), Q, [], stop.signal, () => {});
  setTimeout(() => stop.abort(), 20);
  await expect(wait).rejects.toThrow("Stopped");
});
