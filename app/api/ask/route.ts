import { ask } from "@/lib/answer";
import { database } from "@/lib/db";
import { readEarlier } from "@/lib/follow";
import { countQuestion } from "@/lib/limits";
import { timeLine } from "@/lib/timing";
import { visitorOf } from "@/lib/visitor";

export const maxDuration = 90;

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { datasheet?: unknown; question?: unknown; before?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  if (question.length < 3) return fail(400, "Type a question first.");
  if (question.length > 300) return fail(400, "Keep the question under 300 characters.");
  try {
    const db = await database();
    const [sheet] = await db.query<{ id: string; part: string }>(
      `select id, part from datasheets where id = $1`, [typeof body?.datasheet === "string" ? body.datasheet : ""]);
    if (!sheet) return fail(404, "That datasheet is not available.");
    const { visitor, network, headers } = visitorOf(request);
    const result = await ask(db, sheet, question, { before: readEarlier(body?.before), beforeModel: () => countQuestion(db, visitor, network) });
    console.info(timeLine(result));
    return Response.json(result, { headers });
  } catch (error) {
    console.error("Question failed:", error);
    return fail(500, "The answer service had a problem. Try again in a minute.");
  }
}
