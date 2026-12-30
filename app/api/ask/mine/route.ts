import { askWith } from "@/lib/answer";
import { database } from "@/lib/db";
import { MOST } from "@/lib/find";
import { readEarlier } from "@/lib/follow";
import { countQuestion } from "@/lib/limits";
import { online } from "@/lib/online";
import { timeLine } from "@/lib/timing";
import type { Passage } from "@/lib/types";
import { visitorOf } from "@/lib/visitor";

export const maxDuration = 90;

const fail = (status: number, error: string) => Response.json({ error }, { status });

function readPassages(value: unknown): Passage[] | null {
  if (!Array.isArray(value) || !value.length || value.length > MOST) return null;
  const passages = value.map((v): Passage | null => {
    const { id, page, title, text } = (v ?? {}) as Record<string, unknown>;
    const good = typeof id === "string" && id.length <= 80 && Number.isInteger(page) && typeof title === "string" && typeof text === "string" && text.length <= 6000;
    return good ? { id, page: page as number, title: title.slice(0, 300), text, kind: "text", table: null } : null;
  });
  return passages.every((p) => p !== null) ? passages : null;
}

/** A question about a PDF that is only in the visitor's browser. The passages come with it, and are not kept. */
export async function POST(request: Request) {
  if (!online()) return fail(404, "This is only for the site online.");
  if (Number(request.headers.get("content-length") ?? 0) > 300_000) return fail(413, "This question is too large.");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  if (question.length < 3) return fail(400, "Type a question first.");
  if (question.length > 300) return fail(400, "Keep the question under 300 characters.");
  const part = typeof body?.part === "string" ? body.part.trim().slice(0, 60) : "";
  const passages = readPassages(body?.passages);
  if (!part || !passages) return fail(400, "This question is not complete. Reload the page and try again.");
  try {
    const { visitor, network, headers } = visitorOf(request);
    const result = await askWith(part, question, passages, { before: readEarlier(body?.before), beforeModel: async () => countQuestion(await database(), visitor, network) });
    console.info(timeLine(result));
    return Response.json({ ...result, sources: result.sources.map(({ id }) => ({ id })) }, { headers });
  } catch (error) {
    console.error("Question failed:", error);
    return fail(500, "The answer service had a problem. Try again in a minute.");
  }
}
