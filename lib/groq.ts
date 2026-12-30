/** The backup for Gemini: open models at Groq (groq.com), with a free limit of their own. It is only used with a GROQ_API_KEY. */

import { LimitError } from "./limit-error";
import type { Tokens } from "./gemini";

const PREFIX = "groq/";
export const isGroq = (model: string) => model.startsWith(PREFIX);

/** They stand behind the Gemini models, so they are asked when those are busy, too slow or used up. */
export function backupModels(): string[] {
  if (!process.env.GROQ_API_KEY) return [];
  return (process.env.GROQ_CHAT_MODEL || "openai/gpt-oss-120b").split(",").map((m) => m.trim()).filter(Boolean).map((m) => PREFIX + m);
}

/** The free plan takes 8,000 tokens a minute, for question and answer together. A longer question is refused as a whole,
 * so it gets fewer passages. Text from datasheets has about 3 characters to a token. */
export const GROQ_ROOM = 18_000;
const LONGEST_REPLY = 1_800; // tokens, with the thinking

/** Strict answers need this on every object. */
function closed(schema: object): object {
  return Object.fromEntries(Object.entries({ ...schema, ...((schema as { type?: string }).type === "object" && { additionalProperties: false }) })
    .map(([key, value]) => [key, value && typeof value === "object" && !Array.isArray(value) ? closed(value) : value]));
}

/** "Please try again in 2m59.56s" */
function waitIn(message: string): number {
  const [, h = 0, m = 0, s = 0] = message.match(/try again in (?=\d)(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?/i) ?? [];
  return Math.round((Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000);
}

export async function askGroq(model: string, system: string, input: string, schema: object, patience: number, used: (tokens: Tokens) => void): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${process.env.GROQ_BASE_URL || "https://api.groq.com"}/openai/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: JSON.stringify({
        model: model.slice(PREFIX.length),
        messages: [{ role: "system", content: system }, { role: "user", content: input }],
        response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema: closed(schema) } },
        reasoning_effort: "low",
        include_reasoning: false,
        max_completion_tokens: LONGEST_REPLY,
      }),
      signal: AbortSignal.timeout(patience),
    });
  } catch (error) {
    throw new LimitError(`Groq did not answer: ${(error as Error).name}`, true);
  }
  const reply = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = String(reply.error?.message ?? response.statusText).slice(0, 300);
    if (response.status === 429) {
      const wait = Number(response.headers.get("retry-after")) * 1000 || waitIn(message);
      throw new LimitError(message, wait > 0 && wait <= 90_000, wait); // a limit for each minute, or for the day
    }
    if (response.status === 413) throw new LimitError(message, false, 1); // only this question is too long
    if (response.status >= 498) throw new LimitError(message, true);
    throw new Error(`Groq answered ${response.status}: ${message}`);
  }
  used({ input: reply.usage?.prompt_tokens, output: reply.usage?.completion_tokens, thought: reply.usage?.completion_tokens_details?.reasoning_tokens });
  return JSON.parse(reply.choices?.[0]?.message?.content ?? "");
}
