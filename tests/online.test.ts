/** The public site: a visitor's PDF stays in the browser, and only the passages for one question are sent. */

import { PASSAGES } from "@/lib/find";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { POST } from "@/app/api/link/route";
import { askMine } from "@/lib/ask-mine";
import { openDatabase, type Database } from "@/lib/db";
import { fileNameOf } from "@/lib/from-link";
import { waitIn } from "@/lib/gemini";
import { countLink } from "@/lib/limits";
import { indexOf, rank } from "@/lib/rank";
import { search } from "@/lib/search";
import { terms } from "@/lib/text";
import type { Passage } from "@/lib/types";
import { visitorOf } from "@/lib/visitor";

const words = ["supply", "voltage", "current", "sleep", "mode", "register", "address", "I2C", "clock", "temperature", "3.6", "V", "maximum", "output"];
const passages: Passage[] = Array.from({ length: 60 }, (_, i) => ({
  id: `p${i}`, page: i + 1, kind: "text", table: null, title: `${words[i % 14]} ${words[(i * 5) % 14]}`,
  text: Array.from({ length: 8 + ((i * 7) % 30) }, (_, k) => words[(i * k + k * k + i) % 14]).join(" "),
}));
let db: Database;
beforeAll(async () => {
  db = await openDatabase(":memory:");
  await db.query(`insert into datasheets values ('x', 'X', 'M', 'T', '', '', 60, 0)`);
  for (const p of passages) {
    const all = [...terms(p.title), ...terms(p.title), ...terms(p.text)];
    const [{ num }] = await db.query<{ num: number }>(`insert into chunks (id, datasheet, page, kind, title, body, length) values ($1,'x',$2,'text',$3,$4,$5) returning num`, [p.id, p.page, p.title, p.text, all.length]);
    for (const w of new Set(all)) await db.query(`insert into terms values ('x',$1,$2,$3)`, [w, num, all.filter((a) => a === w).length]);
  }
});
afterAll(() => db.close());

test.each(["What is the maximum supply voltage?", "I2C address", "how low is the current in sleep mode", "nothing here at all zzz"])("the browser finds the same passages as the server: %s", async (question) => {
  expect(rank(indexOf(passages), question, 8).map((p) => p.id)).toEqual((await search(db, "x", question, null, 8)).map((p) => p.id));
});

test("only the question and the matching passages leave the browser, and nothing when it is private", async () => {
  const sent = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    return Response.json({ status: "answered", answer: "3.6 V", sources: [{ id: body.passages[1].id }, { id: "invented" }] });
  });
  vi.stubGlobal("fetch", sent);
  const index = indexOf(passages);
  const result = await askMine("X1", index, false, "maximum supply voltage?", [], new AbortController().signal);
  expect(result.sources).toEqual([rank(index, "maximum supply voltage?", 8)[1]]);
  expect(JSON.parse(String(sent.mock.calls[0][1].body)).passages).toHaveLength(PASSAGES);
  sent.mockClear();
  const locked = await askMine("X1", index, true, "and the current?", [{ question: "maximum supply voltage?", answer: "" }], new AbortController().signal);
  expect(locked).toMatchObject({ status: "passages", notice: expect.stringContaining("private"), follows: ["maximum supply voltage?"] });
  expect(sent).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

test("Google says how long to wait", () => {
  expect(waitIn("(limit: 20 requests per day on Free Tier). Please retry in 17h11m47s or upgrade")).toBe(((17 * 60 + 11) * 60 + 47) * 1000);
  expect(waitIn("Please retry in 36s or upgrade")).toBe(36_000);
  expect(waitIn("Please retry in 1m2.5s.")).toBe(62_500);
  expect(waitIn("Something else")).toBe(0);
});

test("a visitor is recognised by a cookie", () => {
  const first = visitorOf(new Request("https://a.b/", { headers: { "x-real-ip": "1.1.1.1" } }));
  expect(first.headers["Set-Cookie"]).toMatch(/HttpOnly; SameSite=Lax; Secure$/);
  const again = visitorOf(new Request("https://a.b/", { headers: { cookie: `a=1; visitor=${first.visitor}` } }));
  expect(again).toMatchObject({ visitor: first.visitor, headers: {} });
  expect(visitorOf(new Request("http://a.b/", { headers: { cookie: "visitor=x" } })).visitor).not.toBe("x");
});

test("a link is named after its file", () => {
  expect(fileNameOf("https://x.com/a/lm358%20B.pdf?v=2")).toBe("lm358 B.pdf");
  expect(fileNameOf("https://www.ti.com/lit/ds/symlink/lm358")).toBe("lm358.pdf");
  expect(fileNameOf("https://x.com/")).toBe("x.com.pdf");
  expect(fileNameOf("https://x.com/50%.pdf")).toBe("50%.pdf");
});

test("the link service works only online, for this site, and never for addresses inside a network", async () => {
  vi.unstubAllGlobals();
  const ask = (body: unknown, more = {}) => POST(new Request("https://site.test/api/link", { method: "POST", headers: { "Content-Type": "application/json", ...more }, body: JSON.stringify(body) }));
  expect((await ask({ link: "https://x.com/a.pdf" })).status).toBe(404);
  process.env.ONLINE = "1";
  try {
    expect((await ask({ link: "https://x.com/a.pdf" }, { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await ask({ link: "https://x.com/a.pdf" }, { "Content-Type": "text/plain" })).status).toBe(403);
    for (const link of ["LM358", "", 5, "file:///etc/passwd", `https://x.com/${"a".repeat(1000)}`]) expect((await ask({ link })).status, String(link)).toBe(400);
  } finally {
    delete process.env.ONLINE;
  }
});

test("links have their own daily limit", async () => {
  process.env.LINKS_PER_VISITOR = "1";
  expect(await countLink(db, "ann", "1.1.1.1")).toBeNull();
  expect(await countLink(db, "ann", "1.1.1.1")).toContain("No more links");
  expect(await countLink(db, "bob", "1.1.1.1")).toBeNull();
  delete process.env.LINKS_PER_VISITOR;
});
