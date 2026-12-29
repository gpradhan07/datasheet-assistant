import { beforeEach, expect, test } from "vitest";
import { forgetChat, readChat, saveChat } from "@/lib/chat";
import type { AskResult } from "@/lib/types";

let room = Infinity;
const kept = new Map<string, string>();
Object.assign(globalThis, { localStorage: {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => { if (v.length > room) throw new Error("full"); kept.set(k, v); },
  removeItem: (k: string) => kept.delete(k),
} });
beforeEach(() => { kept.clear(); room = Infinity; });
const result: AskResult = { status: "answered", answer: "3.6 V", sources: [] };
const chat = (n: number) => Array.from({ length: n }, (_, id) => ({ id, question: `Question ${id}`, result }));

test("a chat comes back, without questions that got no answer", () => {
  saveChat("a", [...chat(2), { id: 2, question: "Stopped", problem: "You stopped this answer." }]);
  expect(readChat("a")).toEqual(chat(2).map((e) => ({ ...e, old: true })));
  expect(readChat("b")).toEqual([]);
  forgetChat("a");
  expect(kept.size).toBe(0);
});

test("only the latest are kept, and fewer when the browser is full", () => {
  saveChat("a", chat(40));
  expect(readChat("a").map((e) => e.question).at(0)).toBe("Question 10");
  room = 400;
  saveChat("a", chat(40));
  expect(readChat("a").length).toBeGreaterThan(0);
  expect(readChat("a").at(-1)?.question).toBe("Question 39");
});

test("damaged storage gives an empty chat", () => {
  kept.set("chat:a", "{oops"); expect(readChat("a")).toEqual([]);
  kept.set("chat:a", '[{"question":"x"},null]'); expect(readChat("a")).toEqual([]);
});
