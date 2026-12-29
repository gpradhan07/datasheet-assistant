import { canAdd } from "@/lib/add";
import { searchParts } from "@/lib/parts";

export function GET(request: Request) {
  const text = new URL(request.url).searchParams.get("q")?.slice(0, 60) ?? "";
  return Response.json(canAdd() ? searchParts(text) : []);
}
