/** The whole path from question to answer, with a stand-in for Gemini on this computer. */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { Database } from "@/lib/db";
import { privateIds, setPrivate } from "@/lib/private";
import { gradeAnswer } from "@/lib/grade";
import { addPassages } from "./helpers";

type Reply = { status?: number; body?: unknown; slow?: boolean; wait?: number; message?: string; /** From the second call on. */ then?: Reply };
let server: Server;
let db: Database;
let calls: { path: string; body: any }[] = [];
let replies: Record<string, Reply> = {};
let ask: typeof import("@/lib/answer").ask;
let forgetBusy: () => void;
const sheet = { id: "chip-a", part: "CHIP-A" };
const MODELS = ["first-model", "second-model"];

const says = (found: boolean, answer: string, sources: number[]): Reply => ({ body: { found, answer, sources } });

beforeAll(async () => {
  server = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    calls.push({ path: req.url!, body });
    if (req.url!.includes("/chat/completions")) { // the backup
      const reply = replies[body.model] ?? {};
      if (reply.slow) return;
      res.writeHead(reply.status ?? 200, { "Content-Type": "application/json", ...(reply.status === 429 && { "retry-after": "60000" }) });
      return res.end(JSON.stringify(reply.status ? { error: { message: reply.message ?? "refused" } }
        : { choices: [{ message: { content: JSON.stringify(reply.body) } }], usage: { prompt_tokens: 900, completion_tokens: 80, completion_tokens_details: { reasoning_tokens: 30 } } }));
    }
    const embedding = req.url!.includes("mbedContent");
    const name = embedding ? "embedding" : body.model;
    const reply = replies[name] ?? {};
    if (reply.then) replies[name] = reply.then;
    if (reply.slow) return; // never answers
    if (reply.wait) await new Promise((done) => setTimeout(done, reply.wait));
    res.writeHead(reply.status ?? 200, { "Content-Type": "application/json" });
    if (reply.status) return res.end(JSON.stringify({ error: { code: reply.status, message: reply.message ?? "refused", status: "ERROR" } }));
    if (embedding) return res.end(JSON.stringify({ embeddings: body.requests.map(() => ({ values: Array(768).fill(0.1) })) }));
    const text = typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body);
    res.end(JSON.stringify({ id: "1", status: "completed", model: body.model, steps: [{ type: "model_output", content: [{ type: "text", text }] }] }));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env.GEMINI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.GEMINI_API_KEY = "test-key";
  process.env.GEMINI_TIMEOUT_MS = "400";
  process.env.GEMINI_HEAD_START_MS = "100";
  process.env.GEMINI_SECOND_OPINION_MS = "150";
  delete process.env.DATABASE_URL;
  const answer = await import("@/lib/answer");
  ask = answer.ask;
  forgetBusy = () => answer.restingUntil.clear();
  const { openDatabase } = await import("@/lib/db");
  db = await openDatabase(":memory:");
  await addPassages(db);
});
afterAll(async () => {
  await db.close();
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  forgetBusy();
  calls = [];
  replies = {};
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const run = (question: string, options = {}) => ask(db, sheet, question, { models: MODELS, useCache: false, ...options });

test("an answer comes back with the page it was found on", async () => {
  replies["first-model"] = says(true, "The maximum supply voltage is 3.6 V.", [1]);
  const result = await run("What is the maximum supply voltage?");
  expect(result).toMatchObject({ status: "answered", answer: "The maximum supply voltage is 3.6 V.", model: "first-model" });
  expect(result.sources[0].page).toBe(8);
  expect(result.notice).toBeUndefined();
  expect(calls[0].path).toContain("gemini-embedding-2:batchEmbedContents");
  expect(calls[0].body.requests[0]).toMatchObject({ outputDimensionality: 768, content: { parts: [{ text: "task: question answering | query: What is the maximum supply voltage?" }] } });
  expect(console.error).not.toHaveBeenCalled();
  const sent = calls.at(-1)!.body;
  expect(sent.input).toContain('page="8"');
  expect(sent.input).not.toContain("6.5 V"); // the other datasheet
  expect(sent.store).toBe(false);
});

test("a question the datasheet does not cover gives not found", async () => {
  replies["first-model"] = says(false, "", []);
  expect(await run("Supply for the FIFO?")).toMatchObject({ status: "not_found", answer: "", sources: [] });
});

test("an answer without a real source is refused", async () => {
  replies["first-model"] = says(true, "It is 3.6 V.", [99]);
  expect((await run("supply voltage?")).status).toBe("not_found");
});

test("an answer with a number that is not in the cited text is not shown", async () => {
  replies["first-model"] = replies["second-model"] = says(true, "The maximum supply voltage is 4.2 V.", [1]);
  const result = await run("What is the maximum supply voltage?");
  expect(result).toMatchObject({ status: "passages", answer: "", refused: true, notice: expect.stringContaining("4.2 is not printed") });
  expect(result.sources.length).toBeGreaterThan(0);
  expect(result.short ?? result.values).toBeUndefined();
  replies["second-model"] = says(true, "The maximum supply voltage is 3.6 V.", [1]);
  expect(await run("What is the maximum supply voltage?")).toMatchObject({ status: "answered", model: "second-model", notice: undefined });
});

test("with no other model left, a refused answer gets one more try and is told why", async () => {
  replies["first-model"] = { ...says(true, "The maximum supply voltage is 4.2 V.", [1]), then: says(true, "The maximum supply voltage is 3.6 V.", [1]) };
  replies["second-model"] = { status: 429 };
  const result = await run("What is the maximum supply voltage?");
  expect(result).toMatchObject({ status: "answered", answer: "The maximum supply voltage is 3.6 V.", model: "first-model", notice: undefined });
  expect(calls.at(-1)!.body.input).toContain("4.2 is not printed in the cited text.");
  // Only once. A second wrong answer is not shown.
  forgetBusy();
  calls = [];
  replies["first-model"] = says(true, "The maximum supply voltage is 4.2 V.", [1]);
  expect(await run("What is the maximum supply voltage?")).toMatchObject({ status: "passages", refused: true });
  expect(calls.filter((c) => c.body.model === "first-model")).toHaveLength(2);
});

test("a model that is used up for the day is asked after one that was only busy", async () => {
  replies["first-model"] = { status: 429, message: "Please retry in 17h11m47s" };
  replies["second-model"] = { status: 503, then: says(true, "The maximum supply voltage is 3.6 V.", [1]) };
  expect((await run("What is the maximum supply voltage?")).model).toBe("second-model");
  calls = [];
  const { timing } = await run("What is the maximum supply voltage?");
  expect(timing!.calls.map((c) => c.model)).toEqual(["second-model"]);
});

test("the backup is asked only when Gemini cannot answer, and is checked in the same way", async () => {
  process.env.GROQ_API_KEY = "groq-key";
  process.env.GROQ_BASE_URL = process.env.GEMINI_BASE_URL;
  try {
    const { chatModels, hasBackup } = await import("@/lib/gemini");
    expect(chatModels().at(-1)).toBe("groq/openai/gpt-oss-120b");
    expect(hasBackup()).toBe(true);
    const models = ["first-model", "groq/open-model"];
    replies["first-model"] = says(true, "The maximum supply voltage is 3.6 V.", [1]);
    replies["open-model"] = says(true, "The maximum supply voltage is 3.6 V.", [1]);
    expect((await run("What is the maximum supply voltage?", { models })).model).toBe("first-model");
    expect(calls.some((c) => c.path.includes("/chat/completions"))).toBe(false);

    replies["first-model"] = { status: 429 };
    const result = await run("What is the maximum supply voltage?", { models });
    expect(result).toMatchObject({ status: "answered", model: "groq/open-model" });
    expect(result.timing!.calls.at(-1)).toMatchObject({ input: 900, output: 80, thought: 30 });
    const sent = calls.at(-1)!.body;
    expect(sent).toMatchObject({ model: "open-model", response_format: { type: "json_schema", json_schema: { strict: true, schema: { additionalProperties: false } } } });
    expect(sent.response_format.json_schema.schema.properties.values.items.additionalProperties).toBe(false);

    forgetBusy();
    replies["open-model"] = says(true, "The maximum supply voltage is 4.2 V.", [1]);
    expect(await run("What is the maximum supply voltage?", { models })).toMatchObject({ status: "passages", refused: true });
    forgetBusy();
    replies["open-model"] = { status: 429 };
    expect(await run("What is the maximum supply voltage?", { models })).toMatchObject({ status: "passages", notice: expect.stringContaining("daily limit") });

    forgetBusy();
    calls = [];
    await setPrivate(db, sheet.id, true);
    replies["open-model"] = says(true, "3.6 V", [1]);
    expect((await run("What is the maximum supply voltage?", { models })).status).toBe("passages");
    expect(calls).toEqual([]); // a private PDF goes to nobody
  } finally {
    await setPrivate(db, sheet.id, false);
    delete process.env.GROQ_API_KEY;
    delete process.env.GROQ_BASE_URL;
  }
});

test("a long question goes to the backup with fewer passages, and is then never 'not found'", async () => {
  const { askWith } = await import("@/lib/answer");
  const { GROQ_ROOM } = await import("@/lib/groq");
  process.env.GROQ_BASE_URL = process.env.GEMINI_BASE_URL;
  const passages = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, page: i + 1, kind: "text" as const, title: "", text: `Passage ${i}. ${"The supply is 3.6 V. ".repeat(120)}`, table: null }));
  replies["open-model"] = says(true, "The supply is 3.6 V.", [1]);
  expect(await askWith("X", "What is the supply?", passages, { models: ["groq/open-model"] })).toMatchObject({ status: "answered" });
  const [system, user] = calls.at(-1)!.body.messages.map((m: { content: string }) => m.content);
  expect(system.length + user.length).toBeLessThanOrEqual(GROQ_ROOM);
  expect(user).toContain('number="1"');
  expect(user).not.toContain('number="12"');
  replies["open-model"] = says(false, "", []);
  expect(await askWith("X", "What is the supply?", passages, { models: ["groq/open-model"] })).toMatchObject({ status: "passages", notice: expect.stringContaining("could not read all") });
  expect(await askWith("X", "What is the supply?", passages.slice(0, 1), { models: ["groq/open-model"] })).toMatchObject({ status: "not_found" });
  delete process.env.GROQ_BASE_URL;
});

test("each answer says where the time and the tokens went", async () => {
  replies["first-model"] = { status: 429 };
  replies["second-model"] = says(true, "3.6 V", [1]);
  const { timing } = await run("maximum supply voltage?");
  expect(timing).toMatchObject({ search: expect.any(Number), prepare: expect.any(Number), model: expect.any(Number), check: expect.any(Number) });
  expect(timing!.calls.map((c) => [c.model, c.outcome])).toEqual([["first-model", "busy"], ["second-model", "answered"]]);
  expect(timing!.total).toBeGreaterThanOrEqual(timing!.model!);
  expect(JSON.stringify(timing)).not.toContain("supply"); // only times and counts
});

test("a short answer and a list of values are checked and passed on", async () => {
  const values = [{ label: "Normal use", value: "3.6 V" }, { label: "Standby time", value: "10 ms" }];
  const reply = (list: object[]) => ({ body: { found: true, short: "3.6 V maximum.", answer: "The supply can be 3.6 V.", values: list, sources: [1, 2] } });
  replies["first-model"] = reply(values);
  expect(await run("What is the maximum supply voltage?")).toMatchObject({ short: "3.6 V maximum", values, notice: undefined });
  replies["first-model"] = replies["second-model"] = reply([values[0], { label: "Absolute maximum", value: "9.9 V" }]);
  expect(await run("What is the maximum supply voltage?")).toMatchObject({ status: "passages", notice: expect.stringContaining("9.9") });
  replies["first-model"] = reply(values.slice(0, 1)); // one value is already in the short answer
  expect((await run("What is the maximum supply voltage?")).values).toBeUndefined();
  replies["first-model"] = { body: { found: true, short: "1.71 V to 3.6 V", answer: "It runs from 1.71 V to 3.6 V.", values: [{ label: "Minimum", value: "1.71 V" }, { label: "Maximum", value: "3.6 V" }], sources: [1] } };
  expect((await run("What is the supply voltage range from 1.71 V?")).values).toBeUndefined();
});

test("the part number in an answer is not taken for an unchecked value", async () => {
  replies["first-model"] = says(true, "The TPS62840 takes 3.6 V at most.", [1]);
  const result = await ask(db, { ...sheet, part: "TPS62840" }, "What is the maximum supply voltage?", { models: MODELS, useCache: false });
  expect(result).toMatchObject({ status: "answered", notice: undefined });
});

test("when one model's free limit is used up, the next one answers", async () => {
  replies["first-model"] = { status: 429 };
  replies["second-model"] = says(true, "3.6 V", [1]);
  expect((await run("maximum supply voltage?")).model).toBe("second-model");
  expect(calls.filter((c) => c.body.model === "first-model")).toHaveLength(1);
});

test("a model that hangs is given up on, and the next one answers", async () => {
  replies["first-model"] = { slow: true };
  replies["second-model"] = says(true, "3.6 V", [1]);
  const start = Date.now();
  expect((await run("maximum supply voltage?")).model).toBe("second-model");
  expect(Date.now() - start).toBeLessThan(3000);
});

test("a slow model gets a short head start, then the next one is asked too", async () => {
  replies["first-model"] = { slow: true };
  replies["second-model"] = says(true, "3.6 V", [1]);
  const start = Date.now();
  expect((await run("maximum supply voltage?")).model).toBe("second-model");
  expect(Date.now() - start).toBeLessThan(350); // before the slow one is given up on
});

test("a quick 'not found' from the next model waits for the better one", async () => {
  replies["first-model"] = { ...says(true, "3.6 V", [1]), wait: 200 };
  replies["second-model"] = says(false, "", []);
  expect(await run("maximum supply voltage?")).toMatchObject({ status: "answered", model: "first-model" });
});

test("a 'not found' does not wait for a model that hangs", async () => {
  replies["first-model"] = { slow: true };
  replies["second-model"] = says(false, "", []);
  const start = Date.now();
  expect((await run("maximum supply voltage?")).status).toBe("not_found");
  expect(Date.now() - start).toBeLessThan(380);
});

test("a 'not found' is not saved, so asking again can find the answer", async () => {
  replies["first-model"] = says(false, "", []);
  expect((await run("What is the maximum supply voltage, again?", { useCache: true })).status).toBe("not_found");
  replies["first-model"] = says(true, "3.6 V", [1]);
  expect((await run("What is the maximum supply voltage, again?", { useCache: true })).status).toBe("answered");
});

test("a busy model is skipped by the next question", async () => {
  replies["first-model"] = { status: 503 };
  replies["second-model"] = says(true, "3.6 V", [1]);
  await run("maximum supply voltage?");
  calls = [];
  expect((await run("maximum supply voltage?")).model).toBe("second-model");
  expect(calls.some((c) => c.body.model === "first-model")).toBe(false);
});

test("when every model is busy, each is tried twice and the message says so", async () => {
  replies["first-model"] = replies["second-model"] = { status: 503 };
  const result = await run("maximum supply voltage?");
  expect(result.status).toBe("passages");
  expect(result.notice).toContain("busy");
  expect(calls.filter((c) => c.body.model === "first-model")).toHaveLength(2);
});

test("when every model is at its limit for the minute, the question waits its turn", async () => {
  const full = { status: 429, message: "Quota exceeded. Please retry in 0.3s." };
  replies["first-model"] = full;
  replies["second-model"] = { ...full, then: says(true, "3.6 V", [1]) };
  const start = Date.now();
  expect(await run("maximum supply voltage?")).toMatchObject({ status: "answered", model: "second-model" });
  expect(Date.now() - start).toBeGreaterThan(290);
});

test("a wait that is too long is not waited for", async () => {
  replies["first-model"] = replies["second-model"] = { status: 429, message: "Quota exceeded. Please retry in 75s." };
  const start = Date.now();
  expect((await run("maximum supply voltage?")).notice).toContain("busy");
  expect(Date.now() - start).toBeLessThan(2000);
});

test("when every limit is used up, the best passages are shown", async () => {
  replies["first-model"] = replies["second-model"] = replies.embedding = { status: 429 };
  const result = await run("maximum supply voltage?");
  expect(result.status).toBe("passages");
  expect(result.notice).toContain("limit");
  expect(result.sources[0].page).toBe(8);
});

test("a wrong key or a broken reply shows passages, not an error page", async () => {
  replies["first-model"] = { status: 400 };
  replies["second-model"] = { body: "not json" };
  const result = await run("maximum supply voltage?");
  expect(result.status).toBe("passages");
  expect(result.notice).toContain("could not write");
});

test("a visitor over the limit costs no Gemini request", async () => {
  const result = await run("maximum supply voltage?", { beforeModel: async () => "limit reached" });
  expect(result).toMatchObject({ status: "passages", notice: "limit reached" });
  expect(calls).toHaveLength(0);
});

test("the same question is answered from memory the second time", async () => {
  replies["first-model"] = says(true, "3.6 V", [1]);
  await run("Maximum supply voltage?", { useCache: true });
  calls = [];
  expect((await run("maximum  supply voltage", { useCache: true })).answer).toBe("3.6 V");
  expect(calls).toHaveLength(0);
});

test("grading needs the right value, not one that looks like it", () => {
  const q = { id: "q", question: "", answer: "0x60", pages: [27], must: ["0x60"], type: "register" };
  const reply = (answer: string) => ({ status: "answered" as const, answer, sources: [{ id: "", page: 27, kind: "text" as const, title: "", text: "", table: null }] });
  expect(gradeAnswer(q, reply("It is 0x60."))).toEqual({ correct: true, page: true });
  expect(gradeAnswer(q, reply("It is 0x601.")).correct).toBe(false);
  expect(gradeAnswer({ ...q, answer: null }, { status: "not_found", answer: "", sources: [] }).correct).toBe(true);
});

test("a follow-up is searched and sent with the question it is about, and a question that stands alone is not", async () => {
  const before = [{ question: "What is the maximum supply voltage?", answer: "3.6 V" }];
  replies["first-model"] = says(true, "The supply voltage is 3.6 V at 85 °C.", [1]);
  const result = await run("and at 85 °C?", { before });
  expect(result).toMatchObject({ status: "answered", follows: [before[0].question], notice: undefined });
  expect(result.sources[0].page).toBe(8);
  expect(calls[0].body.requests[0].content.parts[0].text).toContain("What is the maximum supply voltage? and at 85 °C?");
  expect(calls.at(-1)!.body.input).toMatch(/<earlier>[^]*Answer: 3\.6 V[^]*<question>and at 85 °C\?<\/question>/);
  const alone = await run("What is the standby time?", { before });
  expect(alone.follows).toBeUndefined();
  expect(calls.at(-1)!.body.input).not.toContain("<earlier>");
});

test("a follow-up that changes the subject still finds its own page", async () => {
  replies["first-model"] = says(true, "x", [1]);
  await run("and the standby time?", { before: [{ question: "What is the maximum supply voltage?", answer: "3.6 V" }] });
  expect(calls.at(-1)!.body.input).toContain('page="30"');
});

test("the same follow-up after another question does not get the saved answer of the first", async () => {
  const before = (question: string) => ({ useCache: true, before: [{ question, answer: "a" }] });
  replies["first-model"] = says(true, "The maximum is 3.6 V.", [1]);
  await run("what is the maximum?", before("What is the supply voltage?"));
  calls = [];
  await run("what is the maximum?", before("What is the supply voltage?"));
  expect(calls).toEqual([]);
  await run("what is the maximum?", before("What is the standby time?"));
  expect(calls.length).toBeGreaterThan(0);
});

test("nothing from a private PDF is sent, and an earlier saved answer is not used", async () => {
  replies["first-model"] = says(true, "The maximum supply voltage is 3.6 V.", [1]);
  await run("Maximum supply voltage of it", { useCache: true });
  expect(await setPrivate(db, "chip-a", true)).toBe(true);
  try {
    calls = [];
    const beforeModel = vi.fn();
    const result = await run("Maximum supply voltage of it", { useCache: true, beforeModel });
    expect(result).toMatchObject({ status: "passages", notice: expect.stringContaining("private") });
    expect(result.sources[0].page).toBe(8);
    await run("and at 85 °C?", { before: [{ question: "Supply voltage?", answer: "" }] });
    const { embedDatasheet } = await import("@/lib/embed");
    expect(await embedDatasheet(db, "chip-a")).toBe(true);
    expect(calls).toEqual([]);
    expect(beforeModel).not.toHaveBeenCalled();
    expect([...(await privateIds(db))]).toEqual(["chip-a"]);
  } finally {
    await setPrivate(db, "chip-a", false);
  }
  expect((await run("Maximum supply voltage of it", { useCache: true })).status).toBe("answered");
  expect(await setPrivate(db, "nope", true)).toBe(false);
});

test("a damage limit is not shown first, unless it was asked for", async () => {
  const { limitsLast } = await import("@/lib/find");
  const page = (n: number, title: string) => ({ id: String(n), page: n, kind: "table" as const, title, text: "", table: null });
  const found = [page(29, "4.5 Absolute maximum ratings"), page(24, "4.2 Electrical characteristics")];
  expect(limitsLast("What is the supply voltage range?", found).map((p) => p.page)).toEqual([24, 29]);
  expect(limitsLast("What is the absolute maximum supply voltage?", found).map((p) => p.page)).toEqual([29, 24]);
});

test("after an answer that contradicts the table, the next model is asked", async () => {
  // The table gives 3.6 V as the maximum.
  replies["first-model"] = says(true, "The minimum supply voltage is 3.6 V.", [1]);
  replies["second-model"] = says(true, "The maximum supply voltage is 3.6 V.", [1]);
  const result = await run("How much supply voltage can it take?");
  expect(result).toMatchObject({ status: "answered", model: "second-model" });
  expect(result.unsure).toBeUndefined();
});

test("when no model does better, the wrong answer is not shown and not saved", async () => {
  replies["first-model"] = replies["second-model"] = says(true, "The minimum supply voltage is 3.6 V.", [1]);
  const question = "How much supply voltage can this one take?";
  expect(await run(question, { useCache: true })).toMatchObject({ status: "passages", answer: "", unsure: true, notice: expect.stringContaining("as the maximum, not the minimum") });
  replies["first-model"] = says(true, "The maximum supply voltage is 3.6 V.", [1]);
  expect((await run(question, { useCache: true })).unsure).toBeUndefined();
});

test("a short answer that does not fit its explanation is left out, unless the next model does better", async () => {
  const reply = (short: string) => ({ body: { found: true, short, answer: "The maximum supply voltage is 3.6 V.", values: [], sources: [1] } });
  replies["first-model"] = replies["second-model"] = reply("8 V maximum");
  const result = await run("What is the maximum supply voltage?");
  expect(result).toMatchObject({ status: "answered", answer: "The maximum supply voltage is 3.6 V.", unsure: true, notice: expect.stringContaining("left out") });
  expect(result.short).toBeUndefined();
  replies["second-model"] = reply("3.6 V maximum");
  expect(await run("What is the maximum supply voltage?")).toMatchObject({ short: "3.6 V maximum", model: "second-model", notice: undefined });
});

test("the number in a part name is not checked as a value", async () => {
  replies["first-model"] = says(true, "The supply voltage of the PAM8301 is 3.6 V maximum.", [1]);
  expect((await run("maximum supply voltage?")).notice).toBeUndefined();
});
