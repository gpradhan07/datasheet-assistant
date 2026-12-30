/** Two programs read a visitor's PDF: our reader, which knows tables, and PDF.js, which gives the plain text. When the
 * reader lost something that PDF.js has, the plain text of that page is used as well. So one strange page or font does
 * not lead to a wrong value or a "not found". */

import type { Passage } from "./types";

const SIZE = 1300; // characters in one passage, as in prep/split.py
const UNIT = "(?:[nµumk]?A|[nµmk]?V|[nµmp]s|[kMG]?Hz|[kMm]?Ω|[pnµ]F|[nµm]H|nC|dBm?|°\\s?C|[µmk]?W|[µm]?cd|years|[kM]bps|[kM]sps)";
const VALUE = new RegExp(`(?<![\\w.])(\\d+(?:\\.\\d+)?)\\s?${UNIT}(?![A-Za-z])`, "g");
/** Signs that change a value when they are lost: 100 µA is not 100 mA, and ±20 V is not 20 V. */
const SIGNS: [string, RegExp][] = [["µ", /\d\s?µ[A-Za-z]/], ["±", /±\s?\d/], ["Ω", /\d\s?[kM]?Ω/]];
const LEADER = /(?:\.{5,}|(?:\. ){5,})[\s.]*(?:\d{1,4}|\d+-\d+|[ivx]+)?\s*$/gm;

const plain = (text: string) => text.replace(/\u03bc/g, "\u00b5").replace(/\u2126/g, "\u03a9"); // two codes for one sign

/** Dots to a page number. A list of ratings has the same dots, but to a value: 'Output current ..... 25 mA'. */
export const isContents = (text: string) => (text.match(LEADER)?.length ?? 0) > 5;

function split(id: string, page: number, text: string): Passage[] {
  const out: Passage[] = [];
  let part = "";
  const flush = () => { if (part.trim()) out.push({ id: `${id}-p${page}-s${out.length + 1}`, page, kind: "text", title: "", text: part.trim(), table: null }); part = ""; };
  for (const line of text.replace(/\s*(?:\.{5,}|(?:\. ?){5,})\s*/g, " … ").split("\n")) {
    if (part && part.length + line.length > SIZE) flush();
    part += `${line.slice(0, SIZE)}\n`;
  }
  flush();
  return out;
}

export function secondLook(id: string, passages: Passage[], texts: string[]): Passage[] {
  const pages = new Map<number, Passage[]>();
  for (const p of passages) pages.set(p.page, [...(pages.get(p.page) ?? []), p]);
  const out: Passage[] = [];
  // Every page of the reader is kept, also one that PDF.js did not get to.
  for (let page = 1; page <= Math.max(texts.length, ...pages.keys()); page++) {
    const read = pages.get(page) ?? [], text = plain(texts[page - 1] ?? "");
    const ours = plain(read.map((p) => `${p.title}\n${p.text}`).join("\n"));
    const has = new Set(ours.match(/\d+(?:\.\d+)?/g));
    const values = [...text.matchAll(VALUE)].map((m) => m[1]);
    const lost = values.filter((n) => !has.has(n)).length;
    // With a wrong sign, the reader's own text is wrong too. Then it must not be used at all.
    const wrong = read.length > 0 && SIGNS.some(([sign, used]) => used.test(text) && !ours.includes(sign));
    const incomplete = read.length ? lost >= 3 && lost > 0.2 * values.length : text.trim().length > 40;
    if (!wrong) out.push(...read);
    if ((wrong || incomplete) && !isContents(text)) out.push(...split(id, page, text));
    else if (wrong) out.push(...read);
  }
  return out;
}
