/** Tells visitors apart for the daily limit, with a random number in a cookie. It says nothing about the person. */

import { randomUUID } from "node:crypto";

export function visitorOf(request: Request): { visitor: string; network: string; headers: Record<string, string> } {
  const network = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const known = request.headers.get("cookie")?.match(/(?:^|;\s*)visitor=([0-9a-f-]{36})(?:;|$)/)?.[1];
  const visitor = known ?? randomUUID();
  const safe = new URL(request.url).protocol === "https:" || request.headers.get("x-forwarded-proto") === "https" ? "; Secure" : "";
  return { visitor, network, headers: known ? {} : { "Set-Cookie": `visitor=${visitor}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax${safe}` } };
}
