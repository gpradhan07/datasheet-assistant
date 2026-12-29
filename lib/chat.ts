/** Keeps the chat about a PDF in this browser, so it is still there after a reload. It is not sent anywhere. */

import type { AskResult } from "./types";

export type Entry = { id: number; question: string; result?: AskResult; problem?: string; /** From an earlier visit, so it appears at once. */ old?: boolean };

const MOST = 30;
const place = (sheet: string) => `chat:${sheet}`;

export function readChat(sheet: string): Entry[] {
  try {
    const saved = JSON.parse(localStorage.getItem(place(sheet)) ?? "[]") as Partial<Entry>[];
    return saved.filter((e) => typeof e?.question === "string" && typeof e.result?.status === "string" && typeof e.result.answer === "string" && Array.isArray(e.result.sources))
      .map((e, id) => ({ id, question: e.question!, result: e.result!, old: true }));
  } catch {
    return []; // storage is switched off, or something else wrote there
  }
}

/** Only finished answers are kept. When the browser has no room, the oldest go first. */
export function saveChat(sheet: string, entries: Entry[]): void {
  let keep = entries.filter((e) => e.result).slice(-MOST).map(({ question, result }) => ({ question, result }));
  for (;;) {
    try {
      if (keep.length) localStorage.setItem(place(sheet), JSON.stringify(keep));
      else localStorage.removeItem(place(sheet));
      return;
    } catch {
      if (!keep.length) return;
      keep = keep.slice(Math.ceil(keep.length / 2));
    }
  }
}

export const forgetChat = (sheet: string) => saveChat(sheet, []);
