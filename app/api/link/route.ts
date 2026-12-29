import { database } from "@/lib/db";
import { downloadPdf } from "@/lib/download";
import { linkIn } from "@/lib/links";
import { countLink } from "@/lib/limits";
import { online } from "@/lib/online";
import { visitorOf } from "@/lib/visitor";

export const maxDuration = 90;

const PIECE = 256 * 1024;
const fail = (status: number, error: string, more = {}) => Response.json({ error, ...more }, { status });

/** Gets a PDF from a link and passes it on to the visitor's browser, which may not open files of other sites by itself.
 * Nothing is kept here. The browser reads it, like a dropped PDF. */
export async function POST(request: Request) {
  if (!online()) return fail(404, "This is only for the site online.");
  // Requiring this type, and this site, stops other websites from using it as their own downloader.
  const from = request.headers.get("sec-fetch-site");
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json" || (from && from !== "same-origin")) return fail(403, "This works only on this site.");
  const body = (await request.json().catch(() => null)) as { link?: unknown } | null;
  const link = typeof body?.link === "string" && body.link.length <= 1000 ? linkIn(body.link) : null;
  if (!link) return fail(400, "Paste a full link that starts with https://");
  try {
    const { visitor, network, headers } = visitorOf(request);
    const refused = await countLink(await database(), visitor, network);
    if (refused) return fail(429, refused);

    let found = await downloadPdf(link, 45_000);
    const problem = "problem" in found ? found.problem : "";
    // The Internet Archive often has the same file, when the maker's site blocks programs or has moved it.
    // What stands after a ? can be a personal key, so such a link is not given to them.
    if (problem && !new URL(link).search && !/public|larger|web page/.test(problem)) found = await downloadPdf(`https://web.archive.org/web/2025id_/${link}`, 20_000);
    if ("problem" in found) return fail(422, `That link did not work: ${problem}. Open it in your browser, save the PDF, then drop it here.`);

    // Sent in pieces. A hosted function may not send more than 4.5 MB in one go.
    const { data } = found;
    let at = 0;
    const pieces = new ReadableStream<Uint8Array>({
      pull(out) {
        if (at >= data.length) return out.close();
        out.enqueue(new Uint8Array(data.subarray(at, (at += PIECE))));
      },
    });
    return new Response(pieces, { headers: { ...headers, "Content-Type": "application/pdf", "X-Size": String(data.length), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "attachment" } });
  } catch (error) {
    console.error("Getting a link failed:", error);
    return fail(500, "The link could not be opened. Try again in a minute, or drop the PDF.");
  }
}
