import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { canAdd } from "@/lib/add";
import { pdfFile } from "@/lib/load";

/** The PDF for the viewer. Only on the computer that runs the project: the hosted site links to the maker instead. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const file = pdfFile(id);
  const found = canAdd() && /^[a-z0-9-]+$/.test(id) ? await stat(file).catch(() => null) : null;
  if (!found) return Response.json({ error: "This PDF is not here." }, { status: 404 });
  return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
    headers: {
      "Content-Type": "application/pdf", "Content-Length": String(found.size), "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache", "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
