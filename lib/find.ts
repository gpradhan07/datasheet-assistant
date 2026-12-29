/** Which passages a question gets. Shared by the server and the browser. */

import type { Earlier } from "./follow";
import type { Passage } from "./types";

export const PASSAGES = 8; // for a written answer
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

/** Without a model to tell them apart, a damage limit must not look like the normal value. So it comes last, unless it was asked for. */
const DAMAGE = /absolute[- ]maximum|maximum ratings/i;
export const limitsLast = (question: string, passages: Passage[]) => (/absolute|rating|damage|exceed|surviv|destroy|break/i.test(question)
  ? passages : [...passages.filter((p) => !DAMAGE.test(p.title)), ...passages.filter((p) => DAMAGE.test(p.title))]);
