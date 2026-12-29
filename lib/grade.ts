/** Marks an answer against the expected one. Simple rules, no second AI. */

import { normalize, numbers } from "./text";
import type { AskResult } from "./types";

export type Question = {
  id: string;
  question: string;
  answer: string | null;
  pages: number[];
  /** Each entry must appear in the answer. "a|b" means either one. */
  must?: string[];
  type: string;
};

const isNumber = (text: string) => /^(0x[0-9a-f]+|\d+(\.\d+)?)$/.test(text);

export function gradeAnswer(q: Question, result: AskResult): { correct: boolean; page: boolean } {
  if (!q.answer) return { correct: result.status === "not_found", page: true };
  if (result.status !== "answered") return { correct: false, page: false };
  // Everything the reader sees as the answer.
  const said = [result.short ?? "", result.answer, ...(result.values ?? []).map((v) => `${v.label}: ${v.value}`)].join("\n");
  const found = new Set(numbers(said));
  const words = new Set(normalize(said).split(/[^a-z0-9_]+/));
  const has = (part: string) => (isNumber(part) ? found.has(part) : [...words].some((w) => w === part || (part.length > 4 && w.startsWith(part))));
  return {
    correct: (q.must ?? []).every((entry) => entry.split("|").some(has)),
    page: result.sources.some((s) => q.pages.includes(s.page)),
  };
}
