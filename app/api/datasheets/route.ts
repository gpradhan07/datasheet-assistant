import { addDatasheet, canAdd, jobFor, readAnyway, removeDatasheet } from "@/lib/add";
import { database } from "@/lib/db";
import { isPdf } from "@/lib/download";
import { linkIn } from "@/lib/links";
import { setPrivate } from "@/lib/private";
import type { Datasheet } from "@/lib/types";

const fail = (status: number, error: string) => Response.json({ error }, { status });
const MOST_BYTES = 60_000_000;

/** The user says that a PDF which does not look like a datasheet should be read all the same. */
export async function PUT(request: Request) {
  if (!canAdd()) return fail(403, "New datasheets can only be added on the computer that runs the project.");
  const job = readAnyway(new URL(request.url).searchParams.get("id") ?? "");
  return job ? Response.json({ job }) : fail(404, "The website was restarted. Drop the PDF again.");
}

/** How far a new datasheet is. Once it is ready, the datasheet comes with it. */
export async function GET(request: Request) {
  const job = jobFor(new URL(request.url).searchParams.get("id") ?? "");
  if (!job) return fail(404, "The website was restarted while reading this PDF. Add it again.");
  if (job.step !== "ready") return Response.json({ job });
  return Response.json({ job, datasheet: await loaded(job.id) });
}

async function loaded(id: string): Promise<Datasheet | undefined> {
  const db = await database();
  const [sheet] = await db.query<Datasheet>(`select id, part, maker, title, revision, url, package, pages from datasheets where id = $1`, [id]);
  return sheet;
}

export async function POST(request: Request) {
  if (!canAdd()) return fail(403, "New datasheets can only be added on the computer that runs the project.");
  // Requiring these types stops other websites from sending requests here through the visitor's browser.
  const type = request.headers.get("content-type")?.split(";")[0];
  try {
    let job;
    if (type === "application/pdf") {
      if (Number(request.headers.get("content-length")) > MOST_BYTES) return fail(413, "This PDF is larger than 60 MB.");
      const file = Buffer.from(await request.arrayBuffer());
      if (file.length > MOST_BYTES) return fail(413, "This PDF is larger than 60 MB.");
      if (!isPdf(file)) return fail(400, "That file is not a PDF.");
      job = await addDatasheet({ file, filename: decodeURIComponent(request.headers.get("x-filename") ?? "datasheet.pdf") });
    } else if (type === "application/json") {
      const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
      const text = typeof body?.text === "string" ? body.text.trim() : "";
      if (text.length < 2 || text.length > 1000) return fail(400, "Type a part number or paste a link to a PDF.");
      const link = linkIn(text);
      if (!link && (text.length > 40 || !/\d/.test(text))) return fail(400, "That does not look like a part number. Part numbers contain digits, like LM358.");
      job = await addDatasheet(link ? { link } : { name: text });
    } else {
      return fail(415, "Send a part number, a link or a PDF.");
    }
    return Response.json({ job, datasheet: job.step === "ready" ? await loaded(job.id) : undefined });
  } catch (error) {
    console.error("Adding a datasheet failed:", error);
    return fail(500, "The datasheet could not be added. The server log says why.");
  }
}

/** Marks a datasheet as private, or not. */
export async function PATCH(request: Request) {
  if (!canAdd()) return fail(403, "This can only be changed on the computer that runs the project.");
  const body = (await request.json().catch(() => null)) as { private?: unknown } | null;
  if (typeof body?.private !== "boolean") return fail(400, "Say if it is private: true or false.");
  try {
    const known = await setPrivate(await database(), new URL(request.url).searchParams.get("id") ?? "", body.private);
    return known ? Response.json({ private: body.private }) : fail(404, "That datasheet is not available.");
  } catch (error) {
    console.error("Changing private failed:", error);
    return fail(500, "It could not be changed.");
  }
}

export async function DELETE(request: Request) {
  if (!canAdd()) return fail(403, "Datasheets can only be removed on the computer that runs the project.");
  const removed = await removeDatasheet(new URL(request.url).searchParams.get("id") ?? "");
  return removed ? Response.json({ removed }) : fail(404, "This datasheet cannot be removed.");
}
