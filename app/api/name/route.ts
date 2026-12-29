import { partIn } from "@/lib/add";

const text = (value: unknown, most: number) => (typeof value === "string" ? value.slice(0, most) : "");

/** What a visitor's PDF is about, from its file name and the part numbers printed in it. Nothing is kept. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { filename?: unknown; names?: unknown } | null;
  const names = (Array.isArray(body?.names) ? body.names : []).map((n) => text(n, 40)).filter(Boolean).slice(0, 6);
  const { name, part } = partIn(text(body?.filename, 200).replace(/%/g, "") || "PDF", names);
  return Response.json({ part: name, package: part?.package ?? "", title: part?.description || `${name} datasheet` });
}
