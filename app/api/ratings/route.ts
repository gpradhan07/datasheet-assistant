import { canAdd } from "@/lib/add";
import { database } from "@/lib/db";
import { readRating, removeRating, saveRating } from "@/lib/ratings";

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const rating = readRating(await request.json().catch(() => null));
  if (!rating) return fail(400, "This rating is not complete.");
  try {
    const result = await saveRating(await database(), rating);
    if (result === "unknown") return fail(404, "That datasheet is not available.");
    if (result === "full") return fail(429, "Enough ratings for today. Thank you.");
    return Response.json({ saved: true });
  } catch (error) {
    console.error("Saving a rating failed:", error);
    return fail(500, "It could not be saved.");
  }
}

/** Only on the computer that runs the project, like the page that lists them. */
export async function DELETE(request: Request) {
  if (!canAdd()) return fail(403, "Ratings can only be removed on the computer that runs the project.");
  await removeRating(await database(), new URL(request.url).searchParams.get("id") ?? "");
  return Response.json({ removed: true });
}
