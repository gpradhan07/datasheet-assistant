/** One datasheet often covers several parts, and shortens their names: '75 stands for BQ24075. A value from the row of
 * another part is wrong, also when the number, the unit and the page are right. */

import { numbers } from "./text";
import type { Passage } from "./types";

const NAME = /\b[A-Z]{2,}\d{3,}/gi;
const SHORT = /(^|[\s(,/])['’‘](\d{2})(?![\d\w])/g;
/** 'BQ240' of 'BQ24075'. Parts of one family differ in the last two digits. */
const family = (name: string) => name.toUpperCase().slice(0, -2);
const namesIn = (text: string) => [...new Set([...text.matchAll(NAME)].map(([n]) => n.toUpperCase()))];

/** Writes the short names in full, when the family is known from the question or the name of the datasheet. */
export function fullNames(passages: Passage[], known: string): Passage[] {
  const families = [...new Set(namesIn(known).map(family))];
  if (families.length !== 1) return passages;
  const all = passages.map((p) => `${p.title}\n${p.text}`).join("\n");
  const full = `${known}\n${all}`.toUpperCase();
  // A year such as '98 looks the same, so at least one of them must stand somewhere in full.
  if (![...all.matchAll(SHORT)].some(([, , end]) => full.includes(families[0] + end))) return passages;
  const write = (text: string) => text.replace(SHORT, (_, before: string, end: string) => `${before}${families[0]}${end}`);
  return passages.map((p) => ({ ...p, title: write(p.title), text: write(p.text) }));
}

/** The part that a number belongs to, when that is not the part in the question. */
export function otherPart(question: string, said: string, cited: Passage[]): string | undefined {
  const asked = namesIn(question);
  if (asked.length !== 1) return undefined;
  const lines = cited.flatMap((p) => p.text.split("\n"));
  const relatives = (line: string) => namesIn(line).filter((n) => n.length === asked[0].length && family(n) === family(asked[0]));
  for (const number of numbers(said.replace(NAME, " "))) {
    const rows = lines.filter((l) => numbers(l.replace(NAME, " ")).includes(number));
    const others = rows.map(relatives);
    if (rows.length && others.every((names) => names.length && !names.includes(asked[0]))) return others[0].join(" and ");
  }
  return undefined;
}
