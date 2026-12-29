/** Keyword search inside a browser, for a PDF that is only there. The same formula as the SQL in search.ts (BM25). */

import { questionTerms, terms } from "./text";
import type { Passage } from "./types";

export type Index = { passages: Passage[]; counts: Map<string, number>[]; lengths: number[]; average: number; found: Map<string, number> };

export function indexOf(passages: Passage[]): Index {
  // The title says what a passage is about, so its words count twice.
  const words = passages.map((p) => [...terms(p.title), ...terms(p.title), ...terms(p.text)]);
  const found = new Map<string, number>(); // in how many passages a word stands
  const counts = words.map((list) => {
    const count = new Map<string, number>();
    for (const w of list) count.set(w, (count.get(w) ?? 0) + 1);
    for (const w of count.keys()) found.set(w, (found.get(w) ?? 0) + 1);
    return count;
  });
  const lengths = words.map((w) => w.length);
  return { passages, counts, lengths, found, average: lengths.reduce((a, b) => a + b, 0) / (lengths.length || 1) };
}

export function rank({ passages, counts, lengths, average, found }: Index, question: string, limit: number): Passage[] {
  const asked = [...questionTerms(question)].filter(([w]) => found.has(w))
    .map(([w, wanted]) => ({ w, weight: wanted * Math.log(1 + (passages.length - found.get(w)! + 0.5) / (found.get(w)! + 0.5)) }));
  const scored = passages.map((passage, i) => ({
    passage, i,
    score: asked.reduce((sum, { w, weight }) => {
      const count = counts[i].get(w) ?? 0;
      return count ? sum + (weight * count * 2.2) / (count + 1.2 * (0.4 + (0.6 * lengths[i]) / average)) : sum;
    }, 0),
  }));
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, limit).map((s) => s.passage);
}
