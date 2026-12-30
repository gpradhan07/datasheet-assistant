/** Everything that talks to Gemini. The backup is in groq.ts. */

import { GoogleGenAI } from "@google/genai";
import { DIMENSIONS } from "./db";
import { askGroq, backupModels, isGroq } from "./groq";
import { LimitError } from "./limit-error";

export { LimitError };

export const EMBEDDING_MODEL = process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-2";

/** Models to try in order. The next one is used when a model's free limit runs out. The backup comes last. */
export function chatModels(): string[] {
  const list = process.env.GEMINI_CHAT_MODEL || "gemini-3.6-flash,gemini-3.1-flash-lite,gemini-3.5-flash-lite";
  return [...list.split(",").map((m) => m.trim()).filter(Boolean), ...backupModels()];
}

export const hasKey = () => Boolean(process.env.GEMINI_API_KEY);
/** Whether questions can go to Groq as well. The site has to say so. */
export const hasBackup = () => hasKey() && backupModels().length > 0;

/** How long to wait for one model before trying the next, in milliseconds. */
const PATIENCE = Number(process.env.GEMINI_TIMEOUT_MS || 15_000);

let client: GoogleGenAI | undefined;
function gemini(): GoogleGenAI {
  client ??= new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: process.env.GEMINI_BASE_URL ? { baseUrl: process.env.GEMINI_BASE_URL } : undefined,
  });
  return client;
}

/** "Please retry in 17h11m47s" */
export function waitIn(message: string): number {
  const [, h = 0, m = 0, s = 0] = message.match(/retry in (?=\d)(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?/i) ?? [];
  return Math.round((Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000);
}

function asLimit(error: unknown): never {
  const { name = "", status, statusCode, message = "" } = (error ?? {}) as { name?: string; status?: number; statusCode?: number; message?: string };
  const code = status ?? statusCode;
  if (code === 429 || /RESOURCE_EXHAUSTED|\b429\b/.test(message)) {
    const wait = waitIn(message);
    throw new LimitError(message.slice(0, 300), wait > 0 && wait <= 90_000, wait); // a limit for each minute, or for the day
  }
  if (code === 503 || /timeout/i.test(name) || /\b503\b|timed? ?out/i.test(message)) throw new LimitError(message.slice(0, 300), true);
  throw error;
}

async function embed(texts: string[]): Promise<number[][]> {
  try {
    const response = await gemini().models.embedContent({
      model: EMBEDDING_MODEL,
      // Separate Content objects give one vector per text. A plain list of strings
      // would be merged into a single vector by gemini-embedding-2.
      contents: texts.map((text) => ({ parts: [{ text }] })),
      config: { outputDimensionality: DIMENSIONS, httpOptions: { timeout: PATIENCE } },
    });
    const vectors = (response.embeddings ?? []).map((e) => e.values ?? []);
    if (vectors.length !== texts.length || vectors.some((v) => v.length !== DIMENSIONS)) {
      throw new Error(`Expected ${texts.length} vectors of ${DIMENSIONS}, got ${vectors.length} of ${vectors[0]?.length}`);
    }
    return vectors;
  } catch (error) {
    return asLimit(error);
  }
}

export const embedPassages = (items: { title: string; text: string }[]) =>
  embed(items.map((i) => `title: ${i.title || "none"} | text: ${i.text}`));

export const embedQuestion = async (question: string) => (await embed([`task: question answering | query: ${question}`]))[0];

export type Tokens = { input?: number; output?: number; thought?: number };

export async function askJson(model: string, system: string, input: string, schema: object, used: (tokens: Tokens) => void = () => {}): Promise<unknown> {
  if (isGroq(model)) return askGroq(model, system, input, schema, PATIENCE, used);
  try {
    const reply = await gemini().interactions.create({
      model,
      system_instruction: system,
      input,
      response_format: { type: "text", mime_type: "application/json", schema: schema as Record<string, unknown> },
      generation_config: { thinking_level: "low" },
      store: false,
    }, { retries: { strategy: "none" }, timeout_ms: PATIENCE }); // when a limit is hit, move on to the next model at once
    used({ input: reply.usage?.total_input_tokens, output: reply.usage?.total_output_tokens, thought: reply.usage?.total_thought_tokens });
    return JSON.parse(reply.output_text ?? "");
  } catch (error) {
    return asLimit(error);
  }
}
