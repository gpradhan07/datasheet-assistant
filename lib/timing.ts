import type { AskResult } from "./types";

/** One line for the server log with the time of each step and the tokens. It holds nothing from the question or the PDF. */
export function timeLine({ status, refused, unclear, timing }: AskResult): string {
  if (!timing) return `${status}, no model asked`;
  const { limits, search, prepare, model, check, total, calls } = timing;
  const steps = Object.entries({ limits, search, prepare, model, check }).filter(([, ms]) => ms !== undefined).map(([step, ms]) => `${step} ${ms}`);
  const asked = calls.map((c) => `${c.model} ${c.outcome}${c.ms === undefined ? "" : ` ${c.ms} ms`}${c.input === undefined ? "" : ` ${c.input}+${c.output ?? 0}+${c.thought ?? 0} tokens`}`);
  return `${refused ? "refused" : unclear ? "unclear" : status} in ${total} ms (${steps.join(", ")}); ${asked.join("; ") || "no model asked"}`;
}
