/** Which passages a question gets. Shared by the server and the browser. */

import type { Earlier } from "./follow";
import { questionTerms, terms } from "./text";
import type { Passage } from "./types";

export const PASSAGES = 12; // for a written answer. In a test with 20 datasheets the right one was among the best 8 for 68 of 71 questions, and among the best 12 for all
export const TABLES = 3; // tables that those passages point to
/** The most that one question can send. */
export const MOST = PASSAGES + 2 + TABLES;
export const FEW = 5; // when the reader gets the passages themselves

export const whole = (question: string, earlier: Earlier[]) => [...earlier.map((e) => e.question), question].join(" ");

/** For a follow-up, passages that fit the whole chain of questions, and some that fit its own words: "and the package?" changes the subject. */
export async function find(search: (text: string, limit: number, own?: boolean) => Promise<Passage[]> | Passage[], question: string, earlier: Earlier[], limit: number): Promise<Passage[]> {
  if (!earlier.length) return search(question, limit);
  const all = await search(whole(question, earlier), limit);
  const own = await search(question, Math.ceil(limit / 2), true);
  const first = all.slice(0, limit - 2);
  const extra = own.filter((p) => !first.some((f) => f.id === p.id));
  return [...first, ...extra, ...all.slice(limit - 2).filter((p) => !extra.some((e) => e.id === p.id))].slice(0, limit + 2);
}

const TABLE = String.raw`tables?\s+((?:[A-Z]-?)?\d+(?:[-.]\d+)*)`;
/** 'table 7-1' for a passage from the table with that number. */
export const tableOf = (title: string) => new RegExp(`^${TABLE}`, "i").exec(title)?.[1].toUpperCase();
/** The tables that a text points to: 'Table 7-1 shows the resolution'. */
export const pointsTo = (text: string) => [...new Set([...text.matchAll(new RegExp(String.raw`\b${TABLE}`, "gi"))].map(([, n]) => n.toUpperCase()))];

/** "Table 7-1 shows the resolution for each range" is only half of an answer. So the tables that the passages point to come
 * along, those that fit the question best. */
export async function withTables(passages: Passage[], question: string, tables: (numbers: string[]) => Promise<Passage[]> | Passage[]): Promise<Passage[]> {
  const have = new Set(passages.map((p) => p.id));
  const wanted = [...new Set(passages.flatMap((p) => pointsTo(`${p.text}`).filter((n) => n !== tableOf(p.title))))].slice(0, 30);
  if (!wanted.length) return passages;
  const asked = questionTerms(question);
  const score = (p: Passage) => { const words = new Set(terms(`${p.title} ${p.text}`)); return [...asked].reduce((sum, [w, much]) => sum + (words.has(w) ? much : 0), 0); };
  const more = (await tables(wanted)).filter((p) => !have.has(p.id) && wanted.includes(tableOf(p.title) ?? ""))
    .map((p) => ({ p, score: score(p), at: wanted.indexOf(tableOf(p.title)!) })).filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score || a.at - b.at);
  return [...passages, ...more.slice(0, TABLES).map((m) => m.p)];
}

/** Without a model to tell them apart, a damage limit must not look like the normal value. So it comes last, unless it was asked for. */
const DAMAGE = /absolute[- ]maximum|maximum ratings/i;
export const limitsLast = (question: string, passages: Passage[]) => (/absolute|rating|damage|exceed|surviv|destroy|break/i.test(question)
  ? passages : [...passages.filter((p) => !DAMAGE.test(p.title)), ...passages.filter((p) => DAMAGE.test(p.title))]);
