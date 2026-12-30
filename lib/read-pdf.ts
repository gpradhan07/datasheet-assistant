/** Checks and reads a PDF in the visitor's browser. The file is never sent anywhere.
 * The reading is done by the Python code in prep/, which runs in a few workers at once. */

import type { PDFDocumentProxy } from "pdfjs-dist";
import { find, pointsTo, tableOf } from "./find";
import type { Earlier } from "./follow";
import { finishMine, getMine, keepMine, type Mine } from "./mine";
import { indexOf, rank } from "./rank";
import { isContents, secondLook } from "./second-look";
import type { Check, Datasheet, Job, Passage } from "./types";

const MOST_BYTES = 60_000_000;
const MOST_PAGES = 1500;
const FIRST = 150, LAST = 100; // the pages to check, as in prep/check.py
const FILE = "/tmp/sheet.pdf"; // where the worker keeps the file

/** Something the visitor can do something about. The text is shown. */
export class Problem extends Error {}

type Reply = { id: number; result?: string; error?: string };
type Task = { call: string; args: unknown[]; only?: Worker; /** Goes before the others. */ now?: boolean; ok: (done: { result: string; worker: Worker }) => void; no: (error: Error) => void };

/** Workers that each take the next task when they are free. */
class Readers {
  private workers: Worker[] = [];
  private tasks: Task[] = [];
  private idle: Worker[] = [];
  private busy = new Map<Worker, Task>();
  private broken: Error | null = null;

  constructor(base: string, file: ArrayBuffer, count: number) {
    for (let i = 0; i < count; i++) {
      const worker = new Worker(`${base}worker.mjs`, { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        const task = this.busy.get(worker);
        this.busy.delete(worker);
        if (data.error !== undefined) {
          const error = new Error(data.error);
          if (!task) return this.stop(error); // Python did not start
          task.no(error); // an early question that failed does not end the reading
        } else task?.ok({ result: data.result ?? "", worker });
        this.idle.push(worker);
        this.next();
      };
      worker.onerror = (e) => this.stop(new Error(e.message || "The reader stopped."));
      worker.postMessage({ id: 0, file });
      this.workers.push(worker);
    }
  }

  run = async (call: string, ...args: unknown[]) => (await this.give(call, args)).result;

  /** With `only`, that worker does it, because it has kept what it needs. */
  give(call: string, args: unknown[], only?: Worker, now = false): Promise<{ result: string; worker: Worker }> {
    if (this.broken) return Promise.reject(this.broken);
    return new Promise((ok, no) => { this.tasks[now ? "unshift" : "push"]({ call, args, only, now, ok, no }); this.next(); });
  }

  /** These groups of pages come first. */
  prefer(firsts: Set<number>) {
    const early = (t: Task) => t.now || (t.call === "look" && firsts.has(t.args[1] as number));
    this.tasks = [...this.tasks.filter(early), ...this.tasks.filter((t) => !early(t))];
  }

  private next() {
    for (const worker of [...this.idle]) {
      const at = this.tasks.findIndex((t) => !t.only || t.only === worker);
      if (at < 0) continue;
      const [task] = this.tasks.splice(at, 1);
      this.idle.splice(this.idle.indexOf(worker), 1);
      this.busy.set(worker, task);
      worker.postMessage({ id: 1, call: task.call, args: task.args });
    }
  }

  stop(error = new Error("Stopped")) {
    this.broken ??= error;
    this.workers.forEach((w) => w.terminate());
    for (const task of [...this.busy.values(), ...this.tasks]) task.no(error);
    this.busy.clear();
    this.tasks = [];
  }
}

/** One core stays free for the page itself. Phones get two workers, because each one needs about 150 MB of memory. */
function workersHere(pages: number): number {
  const phone = matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600;
  return Math.max(1, Math.min(phone ? 2 : 4, (navigator.hardwareConcurrency || 2) - 1, Math.ceil(pages / 4)));
}

async function openPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  try {
    return await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), cMapUrl: "/pdfjs/cmaps/", standardFontDataUrl: "/pdfjs/standard_fonts/", wasmUrl: "/pdfjs/wasm/", iccUrl: "/pdfjs/iccs/" }).promise;
  } catch {
    throw new Problem("This PDF is damaged or needs a password.");
  }
}

/** The plain text of each page, line by line. It has no tables, but it is there in seconds. */
type Quick = { texts: string[]; done: Promise<void> };

const isChecked = (n: number, total: number) => n <= FIRST || n > total - LAST;

/** Fills in the text of some pages. */
async function textsOf(doc: PDFDocumentProxy, texts: string[], wanted: (n: number) => boolean): Promise<void> {
  for (let n = 1; n <= doc.numPages; n++) {
    if (!wanted(n)) continue;
    const page = await doc.getPage(n);
    const { items } = await page.getTextContent();
    let text = "", y = NaN, end = NaN;
    for (const item of items) {
      if (!("str" in item)) continue;
      const [, , , , x, at] = item.transform as number[];
      if (item.str) {
        if (text && !text.endsWith("\n") && Math.abs(at - y) > Math.max(2, item.height * 0.5)) text += "\n";
        else if (text && !/\s$/.test(text) && x - end > 1) text += " ";
        text += item.str;
        y = at;
        end = x + item.width;
      }
      if (item.hasEOL) text += "\n";
    }
    texts[n - 1] = text;
    page.cleanup();
  }
}

/** How far a PDF is that is being read right now. */
export type Progress = { page: number; pages: number; problem?: string };
export type First = { passages: Passage[]; page: number; pages: number };
type Running = { now: Progress; done: Promise<void>; stop: () => void; told: Set<(now: Progress) => void>; first: (question: string, earlier: Earlier[]) => Promise<First | null> };
const running = new Map<string, Running>(); // stays while the visitor goes from one page of the site to the next

const FAILED = "Your browser could not read this PDF. Reload the page to try again, or use a current Chrome, Edge, Firefox or Safari.";

function readOn(id: string, pages: number, readers: Readers, quick: Quick): Running {
  const told: Running["told"] = new Set();
  const one: Running = { now: { page: 0, pages }, told, stop: () => { running.delete(id); readers.stop(); }, done: Promise.resolve(), first: async () => null };
  const tell = (more: Partial<Progress>) => { one.now = { ...one.now, ...more }; told.forEach((f) => f(one.now)); };
  running.set(id, one);
  one.done = (async () => {
    const awake = await navigator.wakeLock?.request("screen").catch(() => null); // a phone that goes to sleep would stop reading
    try {
      const reading = readAll(readers, id, pages, quick, (page) => tell({ page }));
      one.first = reading.first;
      // When our reader fails, the plain text is still there.
      const read = await reading.all.catch((error) => { if (running.get(id) !== one) throw error; console.error(error); return [] as Passage[]; });
      await quick.done.catch((error) => console.error(error));
      const passages = secondLook(id, read, quick.texts);
      if (!passages.length) throw new Problem("No readable text was found in this PDF.");
      await finishMine(id, passages);
      running.delete(id);
    } catch (error) {
      if (running.get(id) !== one) return; // deleted, or replaced
      if (!(error instanceof Problem)) console.error(error);
      tell({ problem: error instanceof Problem ? error.message : FAILED });
      running.delete(id);
      throw error instanceof Problem ? error : new Problem(FAILED);
    } finally {
      readers.stop();
      void awake?.release();
    }
  })();
  one.done.catch(() => {}); // whoever waits for it gets the error too
  return one;
}

/** Follows the reading of a PDF, or starts it again when the page was closed too early. */
export async function follow(mine: Mine, file: Blob, tell: (now: Progress) => void): Promise<{ done: Promise<void>; first: Running["first"]; leave: () => void }> {
  let one = running.get(mine.sheet.id);
  if (!one) {
    const data = await file.arrayBuffer();
    const base = await readerFiles();
    one = running.get(mine.sheet.id);
    if (!one) {
      const texts: string[] = [];
      const quick = { texts, done: openPdf(data).then((doc) => textsOf(doc, texts, () => true).finally(() => void doc.loadingTask.destroy())) };
      one = readOn(mine.sheet.id, mine.sheet.pages, new Readers(base, data, workersHere(mine.sheet.pages)), quick);
    }
  }
  const { told } = one, now = one;
  told.add(tell);
  tell(one.now);
  return { done: one.done, first: (question, earlier) => now.first(question, earlier), leave: () => void told.delete(tell) };
}

export const stopReading = (id: string) => running.get(id)?.stop();

const readerFiles = async () => ((await (await fetch("/reader/version.json", { cache: "no-cache" })).json()) as { base: string }).base;

export type Checked = { use: () => Promise<void>; stop: () => void };

/** Checks the PDF. `use` keeps it in this browser and starts reading, by itself when it is a datasheet, or when the visitor says so. */
export async function checkPdf(file: File, update: (job: Job) => void, link = ""): Promise<Checked | null> {
  if (file.size > MOST_BYTES) throw new Problem("This PDF is larger than 60 MB.");
  const data = await file.arrayBuffer().catch(() => { throw new Problem("This file could not be opened. Try dropping it again."); });
  if (!new TextDecoder("latin1").decode(data.slice(0, 1024)).includes("%PDF-")) throw new Problem("That file is not a PDF.");
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const id = `mine-${hash.slice(0, 16)}`;

  let job: Job = { id, part: file.name.replace(/\.pdf$/i, "").slice(0, 40), maker: "", package: "", step: "checking", page: 0, pages: 0 };
  const set = (more: Partial<Job>) => { job = { ...job, ...more }; update(job); };
  const known = await getMine(id).catch(() => undefined);
  if (known) { set({ part: known.sheet.part, step: "ready", page: known.sheet.pages, pages: known.sheet.pages }); return null; }
  set({});

  const doc = await openPdf(data);
  const total = doc.numPages;
  if (total > MOST_PAGES) { void doc.loadingTask.destroy(); throw new Problem(`This PDF has ${total.toLocaleString("en")} pages. The most this app reads is ${MOST_PAGES.toLocaleString("en")}.`); }
  const readers = new Readers(await readerFiles(), data, workersHere(total));
  try {
    const texts = Array<string>(total).fill("");
    const [, meta] = await Promise.all([textsOf(doc, texts, (n) => isChecked(n, total)), doc.getMetadata().catch(() => null)]);
    const title = String((meta?.info as { Title?: unknown } | undefined)?.Title ?? "");
    const { error, names = [], maker = "", ...check } = JSON.parse(await readers.run("check", JSON.stringify(texts), title)) as Check & { error?: string; names?: string[]; maker?: string };
    if (error) throw new Problem(error);
    // Another kind of document only mentions chips, so it keeps the name of its file.
    const named = await fetch("/api/name", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filename: file.name, names: check.ok || check.brief ? names : [] }),
    }).then((r) => (r.ok ? r.json() as Promise<{ part: string; package: string; title: string }> : null)).catch(() => null);
    const sheet: Datasheet = { id, part: named?.part ?? job.part, maker: maker || (link ? new URL(link).hostname.replace(/^www\./, "") : "Your file"), title: named?.title ?? "", package: named?.package ?? "", revision: "", url: link, pages: total };
    set({ part: sheet.part, maker: sheet.maker, package: sheet.package, pages: total, check });

    const use = async () => {
      try {
        await keepMine({ sheet, isPrivate: false, added: Date.now(), ready: false }, new Blob([data], { type: "application/pdf" }));
      } catch {
        readers.stop();
        throw new Problem("Your browser did not let this site keep the PDF. A private window or a full disk can cause this.");
      }
      const done = textsOf(doc, texts, (n) => !isChecked(n, total)).finally(() => void doc.loadingTask.destroy());
      readOn(id, total, readers, { texts, done });
      set({ step: "ready" });
    };
    if (check.ok) await use(); else set({ step: "doubtful" });
    return { use, stop: () => { readers.stop(); void doc.loadingTask.destroy(); } };
  } catch (error) {
    readers.stop();
    void doc.loadingTask.destroy();
    throw error;
  }
}

const LIKELY = 8; // pages that are read first for an early question
const SOON = 8_000; // when all pages are read by then, an early question waits for them

function readAll(readers: Readers, id: string, total: number, quick: Quick, progress: (pages: number) => void): { all: Promise<Passage[]>; first: Running["first"] } {
  // Each page is looked at once. Then it is known which lines are headers and footers, and the text is made without them.
  const size = 2;
  const start = Date.now();
  type Looked = { first: number; edges: string; worker: Worker };
  const ready = new Map<number, Looked>();
  let done = 0, ending = false;
  const groups = Array.from({ length: Math.ceil(total / size) }, async (_, i): Promise<Looked> => {
    const first = i * size + 1, last = Math.min(total, first + size - 1);
    const { result, worker } = await readers.give("look", [FILE, first, last, total]);
    const looked = { first, edges: result, worker };
    ready.set(i, looked);
    progress((done += last - first + 1));
    return looked;
  });
  quick.done.catch(() => {}); // without it, an early question waits for all pages

  const repeatedIn = async (looked: Looked[], now = false) => (await readers.give("repeated", [`[${looked.map((l) => l.edges).join(",")}]`], undefined, now)).result;
  const join = async (looked: Looked[], repeated: string, now = false) => {
    const pages = await Promise.all(looked.map(({ first, worker }) => readers.give("read", [first, repeated, now], worker, now)));
    return JSON.parse((await readers.give("finish", [id, `[${pages.map((p) => p.result).join(",")}]`], undefined, now)).result) as Passage[];
  };

  const all = (async () => {
    const looked = await Promise.all(groups);
    const repeated = await repeatedIn(looked);
    ending = true;
    return join(looked, repeated);
  })();

  const soon = () => ending || done === total || (done > 0 ? ((Date.now() - start) / done) * (total - done) < SOON : total < 40);
  async function first(question: string, earlier: Earlier[]): Promise<First | null> {
    if (soon()) return null;
    await Promise.race([quick.done, new Promise((ok) => setTimeout(ok, 15_000))]).catch(() => {});
    const plain = quick.texts.flatMap((text, i): Passage[] => (text && !isContents(text) ? [{ id: `${i + 1}`, page: i + 1, kind: "text", title: "", text, table: null }] : []));
    if (!plain.length) return null;
    const index = indexOf(plain);
    const likely = await find((text, limit) => rank(index, text, limit), question, earlier, LIKELY);
    if (!likely.length) return null;
    // 'See Table 7-1': the page with that table is read too.
    const named = new Set(likely.slice(0, 4).flatMap((p) => pointsTo(p.text)));
    const captions = rank(index, question, plain.length).filter((p) => !likely.includes(p) && p.text.split("\n").some((l) => named.has(tableOf(l.trim()) ?? "")));
    // A table can start on the page before.
    const wanted = [...new Set([...likely.flatMap(({ page }) => [page, Math.max(1, page - 1)]), ...captions.slice(0, 2).map((p) => p.page)].map((page) => Math.floor((page - 1) / size)))].sort((a, b) => a - b);
    readers.prefer(new Set(wanted.map((i) => i * size + 1)));
    const looked = await Promise.all(wanted.map((i) => groups[i]));
    if (soon()) return null;
    const repeated = await repeatedIn([...ready.values()], true);
    if (ending) return null; // the pages are given away by now
    const page = done;
    return { passages: await join(looked, repeated, true), page, pages: total };
  }
  return { all, first };
}
