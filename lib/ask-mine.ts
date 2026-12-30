/** Asks about a PDF that is only in this browser. The search runs here, so only the question and the passages that fit it are sent. */

import { FEW, find, limitsLast, PASSAGES, tableOf, whole, withTables } from "./find";
import { sameQuestion } from "./claims";
import { followed, type Earlier } from "./follow";
import { indexOf, rank, type Index } from "./rank";
import type { AskResult, Passage } from "./types";

const PRIVATE = "This PDF is private, so nothing was sent to an AI service. These pages match your words best.";

export async function askMine(part: string, index: Index, isPrivate: boolean, question: string, before: Earlier[], signal: AbortSignal): Promise<AskResult> {
  const earlier = followed(question, before);
  const follows = earlier.length ? { follows: earlier.map((e) => e.question) } : {};
  const start = performance.now();
  const search = (text: string, limit: number) => rank(index, text, limit);
  const best = await find(search, question, earlier, isPrivate ? FEW : PASSAGES);
  const some = isPrivate ? best : await withTables(best, whole(question, earlier), (wanted) => index.passages.filter((p) => p.kind === "table" && wanted.includes(tableOf(p.title) ?? "")));
  const searched = Math.round(performance.now() - start);
  if (!some.length) return { status: "not_found", answer: "", sources: [], ...follows };
  if (isPrivate) return { status: "passages", answer: "", sources: limitsLast(whole(question, earlier), some), notice: PRIVATE, ...follows };

  const response = await fetch("/api/ask/mine", {
    method: "POST", signal, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ part, question, before, passages: some.map(({ id, page, title, text }) => ({ id, page, title, text })) }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  // The server names the passages. Their tables are here.
  const timing = data.timing && { ...data.timing, search: searched, request: Math.round(performance.now() - start) - searched, total: Math.round(performance.now() - start) };
  return { ...data, timing, sources: (data.sources as { id: string }[]).flatMap((s) => some.find((p) => p.id === s.id) ?? []) };
}

/** What the reader waits for: the pages that fit best, the rest after nothing was found in them, or simply all. */
export type Step = "first" | "rest" | "all";

/** What is needed to ask about a PDF that may still be read. */
export type Asked = {
  part: string;
  /** Of the instructions and checks. After a change, older answers are not used. */
  version: string;
  isPrivate: () => Promise<boolean>;
  /** The index of all pages, when they are read. */
  all: Promise<Index>;
  /** The pages that fit the question best, read before the others. Null when waiting for all is as quick. */
  first: (question: string, earlier: Earlier[]) => Promise<{ passages: Passage[]; page: number; pages: number } | null>;
  saved: { get: (key: string) => Promise<AskResult | undefined>; put: (key: string, result: AskResult) => Promise<void> };
};

/** Answers from what was saved, else from the pages that fit best, else from all pages. "Not found" is only said about all of them. */
export async function askEarly(asked: Asked, question: string, before: Earlier[], signal: AbortSignal, tell: (step: Step) => void): Promise<AskResult> {
  const stopped = new Promise<never>((_, no) => signal.addEventListener("abort", () => no(new Error("Stopped"))));
  stopped.catch(() => {});
  const locked = await asked.isPrivate();
  const earlier = followed(question, before);
  const key = `${asked.version} ${JSON.stringify([sameQuestion(question), ...earlier.map((e) => [e.question, e.answer])])}`;
  const known = locked ? undefined : await asked.saved.get(key).catch(() => undefined);
  if (known) return known;

  const start = performance.now();
  const timed = (result: AskResult, reading: number): AskResult => (result.timing ? { ...result, timing: { ...result.timing, reading: Math.round(reading), total: Math.round(performance.now() - start) } } : result);
  tell("first");
  const some = await Promise.race([asked.first(question, earlier).catch((error) => (console.error(error), null)), stopped]);
  if (some) {
    // It may have been made private in the meantime.
    const read = performance.now() - start;
    const result = timed(await askMine(asked.part, indexOf(some.passages), await asked.isPrivate(), question, before, signal), read);
    // With a doubt about it, the other pages may give a better one.
    const doubt = result.status === "not_found" || result.refused || (result.status === "answered" && result.notice && !result.unclear);
    if (!doubt) return { ...result, early: { page: some.page, pages: some.pages } };
  }
  tell(some ? "rest" : "all");
  const waited = performance.now();
  const index = await Promise.race([asked.all, stopped]);
  const result = timed(await askMine(asked.part, index, await asked.isPrivate(), question, before, signal), performance.now() - waited);
  if (result.status === "answered" && (!result.notice || result.unclear)) await asked.saved.put(key, { ...result, timing: undefined }).catch(() => {}); // a full disk is no reason to hide the answer
  return result;
}
