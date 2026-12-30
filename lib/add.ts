/** Adds a datasheet while the website runs: find the PDF, check that it is a datasheet, read it
 * with the Python scripts in prep/, and load it. PDFs are read one at a time, so the computer stays usable. */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { database } from "./db";
import { downloadPdf } from "./download";
import { embedDatasheet } from "./embed";
import { hasKey } from "./gemini";
import { listed, loadDatasheet, passagesFile, pdfFile, readPassages } from "./load";
import { online } from "./online";
import { guesses, makerOf, partFor, searchParts } from "./parts";
import type { Check, Job, Part } from "./types";

export type Request_ = { name: string } | { link: string } | { file: Buffer; filename: string };

const file = (...parts: string[]) => path.join(/*turbopackIgnore: true*/ process.cwd(), ...parts);

/** Reading needs Python and a disk, which a hosted copy of the site does not have. */
export const canAdd = () => !online() && existsSync(file("prep", "add.py")) && existsSync(file("prep", ".venv"));

// Kept across the reloads Next.js does while developing.
type Sheet = Parameters<typeof loadDatasheet>[1];
const shared = globalThis as unknown as { addJobs?: Map<string, Job>; addSheets?: Map<string, Sheet>; addQueue?: Promise<unknown>; embedQueue?: Promise<unknown> };
const jobs = (shared.addJobs ??= new Map());
/** Checked, but not read yet. */
const sheets = (shared.addSheets ??= new Map());

export const jobFor = (id: string): Job | undefined => jobs.get(id);
export const activeJobs = (): Job[] => [...jobs.values()].filter((j) => !["ready", "failed"].includes(j.step));

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "datasheet";

/** 'esp32-s3_datasheet_en.pdf' is about 'esp32-s3'. */
const nameFromFile = (name: string) => {
  const base = decodeURIComponent(name.split("/").pop()!.split("?")[0]).replace(/\.pdf$/i, "");
  return base.replace(/[_-]?(data-?sheet|ds)([_-]?(en|v?[\d.]+))?$/i, "").replace(/[_-]?(data-?sheet)[_-]?/i, "").slice(0, 32) || base.slice(0, 32) || "PDF";
};

/** The part a dropped file is about. Its name is often a document number, so the text of the PDF helps. */
export function partIn(filename: string, printed: string[]): { name: string; part?: Part } {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const exact = (name: string) => searchParts(name, 1).find((p) => plain(p.name) === plain(name) || plain(p.name).startsWith(plain(name)));
  const own = nameFromFile(filename);
  const inFile = printed.filter((p) => plain(filename).includes(plain(p))).sort((a, b) => b.length - a.length)[0];
  const name = inFile ?? (exact(own) && /\d/.test(own) ? own : printed[0] ?? own);
  const part = exact(name);
  return { name: name === own && /\d/.test(name) && /^[a-z0-9-]{3,16}$/.test(name) ? name.toUpperCase() : name, part };
}

/** KiCad ends some names with an x that stands for the packing: STM32F103C8Tx. */
const tidy = (name: string) => name.replace(/(?<=[A-Z0-9])x+$/, "");

/** Starts adding, or returns the job or datasheet that already covers it. */
export async function addDatasheet(request: Request_): Promise<Job> {
  let part: Part | undefined;
  let name: string;
  if ("name" in request) {
    const [best] = searchParts(request.name, 1);
    const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    // Only a real match counts. A word found in a description is not a part number.
    if (best && plain(request.name).length >= 4 && (plain(best.name).startsWith(plain(request.name)) || plain(request.name).startsWith(plain(best.name)))) part = best;
    name = part ? tidy(part.name) : request.name.trim().toUpperCase();
  } else {
    name = nameFromFile("link" in request ? request.link : request.filename);
    // The parts list knows what INA219 is, wherever its PDF comes from.
    const same = searchParts(name, 1).find((p) => p.name.toLowerCase() === name.toLowerCase());
    part = ("link" in request && partFor(request.link)) || same;
    if (part) name = tidy(part.name);
    else if (/\d/.test(name) && /^[a-z0-9-]{3,16}$/.test(name)) name = name.toUpperCase();
  }

  const link = "link" in request ? request.link : "name" in request ? part?.url ?? "" : "";
  const hash = "file" in request ? createHash("sha256").update(request.file).digest("hex") : "";
  // A dropped file is only the same datasheet when it is the same file. It may be another version.
  const known = listed().find((d) => (hash ? d.sha256 === hash : (link && d.url === link) || d.part.toLowerCase() === name.toLowerCase()));
  if (known) {
    const db = await database();
    const [loaded] = await db.query<{ pages: number }>(`select pages from datasheets where id = $1`, [known.id]);
    if (loaded) return { id: known.id, part: known.part, maker: known.maker, package: known.package, step: "ready", page: loaded.pages, pages: loaded.pages };
  }

  let id = known?.id ?? slug(name);
  if (hash && !known) id = `${slug(name)}-${hash.slice(0, 6)}`;
  const running = jobs.get(id);
  if (running && !["ready", "failed", "doubtful"].includes(running.step)) return running;

  const job: Job = { id, part: name, maker: link ? makerOf(link) : "", package: part?.package ?? "", step: "finding", page: 0, pages: 0 };
  jobs.set(id, job);
  void run(job, request, part, link).catch((error) => {
    console.error(`Adding ${name} failed:`, error);
    Object.assign(job, { step: "failed", problem: "Something went wrong while reading this PDF. The server log says what." });
  });
  return job;
}

const fail = (job: Job, problem: string, link?: string) => void Object.assign(job, { step: "failed", problem, link });

async function findPdf(job: Job, name: string, link: string): Promise<{ data: Buffer; url: string } | null> {
  if (link) {
    const direct = await downloadPdf(link, 60_000);
    if ("data" in direct) return { data: direct.data, url: link };
    // Many links in the parts list are old. The Internet Archive often has the same file.
    const archived = await downloadPdf(`https://web.archive.org/web/2025id_/${link}`, 25_000);
    if ("data" in archived) return { data: archived.data, url: `https://web.archive.org/web/2025/${link}` };
    if (!name) {
      fail(job, `That link did not work: ${direct.problem}. Download the PDF yourself, then drop it here.`, link);
      return null;
    }
  }
  if (name) {
    const found = await Promise.all(guesses(name).map((url) => downloadPdf(url, 20_000)));
    for (const result of found) if ("data" in result) return result;
  }
  fail(job, link
    ? `The datasheet for ${job.part} is listed, but its site did not let the app download it. Open it in your browser, save the PDF, then drop it here.`
    : `No datasheet found for “${job.part}”. Check the part number, or paste a link to the PDF.`, link || undefined);
  return null;
}

async function run(job: Job, request: Request_, part: Part | undefined, link: string): Promise<void> {
  const own = listed().some((d) => d.id === job.id) && !existsSync(file("data", "added", `${job.id}.json`));
  if (own) return fail(job, `${job.part} is a built-in datasheet, but it is not loaded yet. Stop the website, run "npm run prepare-data", then start it again.`);
  const found = "file" in request ? { data: request.file, url: "" } : await findPdf(job, "name" in request ? request.name.trim() : "", link);
  if (!found) return;
  if (!job.maker && found.url) job.maker = makerOf(found.url);

  mkdirSync(file("data", "pdfs"), { recursive: true });
  writeFileSync(pdfFile(job.id), found.data);

  job.step = "checking";
  const { error, names = [], maker = "", ...check } = await checkPdf(job.id);
  if (error) {
    removeFiles(job.id);
    return fail(job, error);
  }
  job.check = check as Check;
  job.pages = job.check.pages;
  if ("file" in request) {
    // Another kind of document only mentions chips, so it keeps the name of its file.
    const better = partIn(request.filename, job.check.ok || job.check.brief ? names : []);
    part ??= better.part;
    Object.assign(job, { part: better.name, package: part?.package ?? "", maker: maker || "Your file" });
  }
  sheets.set(job.id, {
    id: job.id, part: job.part, maker: job.maker, package: job.package, revision: "",
    title: part?.description || `${job.part} datasheet`, url: found.url,
    sha256: createHash("sha256").update(found.data).digest("hex"),
  });
  if (job.check.ok) await readInTurn(job);
  else {
    if ("file" in request && part) job.full = part.name;
    job.step = "doubtful";
  }
}

/** Reads a PDF that does not look like a datasheet, because the user said so. */
export function readAnyway(id: string): Job | undefined {
  const job = jobs.get(id);
  if (job?.step === "doubtful") {
    void readInTurn(job).catch((error) => {
      console.error(`Adding ${job.part} failed:`, error);
      fail(job, "Something went wrong while reading this PDF. The server log says what.");
    });
  }
  return job;
}

async function readInTurn(job: Job): Promise<void> {
  const sheet = sheets.get(job.id)!;
  sheets.delete(job.id);
  mkdirSync(file("data", "added"), { recursive: true });
  writeFileSync(file("data", "added", `${job.id}.json`), JSON.stringify(sheet, null, 2));
  job.step = "waiting";
  const turn = (shared.addQueue ?? Promise.resolve()).then(() => readAndLoad(job, sheet));
  shared.addQueue = turn.catch(() => {}); // one bad PDF must not stop the next
  await turn;
}

async function readAndLoad(job: Job, sheet: Sheet): Promise<void> {
  job.step = "reading";
  try {
    await read(job);
  } catch (error) {
    removeFiles(job.id);
    throw error;
  }
  job.step = "saving";
  const db = await database();
  const { passages } = await loadDatasheet(db, sheet);
  if (!passages) {
    await removeDatasheet(job.id);
    return fail(job, "No readable text was found in this PDF.");
  }
  job.step = "ready";
  // Questions already work by keyword. Search by meaning follows in the background.
  if (hasKey() && isPublic(sheet)) embedLater(job.id);
}

type Said = Partial<Check> & { error?: string; names?: string[]; maker?: string; page?: number; done?: boolean };

async function checkPdf(id: string): Promise<Said> {
  let result: Said = {};
  await python("check.py", id, 2 * 60_000, (said) => (result = said));
  return result;
}

/** Runs the Python reader, and shows how far it is. */
async function read(job: Job): Promise<void> {
  let done = false;
  await python("add.py", job.id, 15 * 60_000, (said) => {
    if (said.done) done = true;
    if (said.pages) Object.assign(job, { page: said.page ?? 0, pages: said.pages });
  });
  if (!done) throw new Error("add.py stopped before the end");
}

/** Runs a script from prep/, which prints one JSON object per line. */
function python(script: string, id: string, timeout: number, onLine: (said: Said) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const program = file("prep", ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
    const child = spawn(program, [script, id], { cwd: file("prep"), stdio: ["ignore", "pipe", "pipe"], timeout });
    let errors = "";
    child.stderr.on("data", (text) => (errors = (errors + text).slice(-4000)));
    const lines = createInterface({ input: child.stdout }).on("line", (line) => {
      if (line.startsWith("{")) onLine(JSON.parse(line) as Said);
    });
    const read = new Promise((end) => lines.on("close", end));
    child.on("error", reject);
    child.on("close", (code) => void read.then(() => (code === 0 ? resolve() : reject(new Error(`${script} stopped with code ${code}\n${errors}`)))));
  });
}

/** Search by meaning sends every page to Google. A dropped file has no public link and may be private,
 * so that never happens by itself. A question still sends the few passages that match it. */
const isPublic = (sheet: { url: string }) => Boolean(sheet.url);

/** Adds search by meaning in the background, one datasheet at a time. */
function embedLater(id: string): void {
  shared.embedQueue = (shared.embedQueue ?? Promise.resolve())
    .then(async () => {
      if (!existsSync(passagesFile(id)) || (await embedDatasheet(await database(), id))) return;
      setTimeout(() => embedLater(id), 3 * 60 * 60_000).unref(); // the daily limit is used up
    })
    .catch((error) => console.error(`Embedding ${id} failed:`, error));
}

const LARGE = 1000; // passages. Larger ones need more than a day's free limit of 1,000: npm run embed

/** Once after each start, continue with the datasheets that still lack search by meaning. */
export function continueEmbedding(): void {
  if (shared.embedQueue || !hasKey() || !canAdd()) return;
  shared.embedQueue = Promise.resolve();
  for (const { id, url } of listed()) {
    if (isPublic({ url }) && existsSync(passagesFile(id)) && readPassages(id).chunks.length < LARGE) embedLater(id);
  }
}

function removeFiles(id: string): void {
  for (const [dir, end] of [["added", "json"], ["pdfs", "pdf"], ["extracted", "json"], ["chunks", "json"]]) rmSync(file("data", dir, `${id}.${end}`), { force: true });
}

/** Removes a datasheet that was added on the website. The built-in ones stay. */
export async function removeDatasheet(id: string): Promise<boolean> {
  if (jobs.get(id)?.step === "doubtful") {
    removeFiles(id);
    sheets.delete(id);
    return jobs.delete(id);
  }
  if (!/^[a-z0-9-]+$/.test(id) || !existsSync(file("data", "added", `${id}.json`))) return false;
  const db = await database();
  await db.query(`delete from datasheets where id = $1`, [id]);
  await db.query(`delete from terms where datasheet = $1`, [id]);
  await db.query(`delete from answers where datasheet = $1`, [id]);
  await db.query(`delete from ratings where datasheet = $1`, [id]);
  removeFiles(id);
  jobs.delete(id);
  return true;
}
