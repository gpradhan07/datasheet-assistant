/** Score the assistant on the questions in questions/: npm run eval [-- --search | --unseen] [-- bme280]
 * --search measures search only and spends no chat quota.
 * --unseen does the same with questions that were written after search was tuned.
 * Answers are saved as they arrive, so a run stopped by the free limit continues next time. */

import "../lib/env";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { ask } from "../lib/answer";
import { openDatabase } from "../lib/db";
import { chatModels, embedQuestion, hasKey, LimitError } from "../lib/gemini";
import { listed, loadDatasheet, passagesFile } from "../lib/load";
import { meaningReady, search } from "../lib/search";
import { gradeAnswer, type Question } from "../lib/grade";
import type { AskResult } from "../lib/types";

const args = process.argv.slice(2);
const unseen = args.includes("--unseen");
const searchOnly = unseen || args.includes("--search") || !hasKey();
const wanted = args.filter((a) => !a.startsWith("--"));
const percent = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)}% (${n}/${of})` : "none");

// A copy in memory, so the website can stay on.
delete process.env.DATABASE_URL;
const db = await openDatabase(":memory:");
for (const sheet of listed()) {
  if (existsSync(`questions/${sheet.id}.json`) && existsSync(passagesFile(sheet.id))) await loadDatasheet(db, sheet);
}
const sheets = (await db.query<{ id: string; part: string }>(`select id, part from datasheets order by position`))
  .filter((s) => existsSync(`questions/${s.id}.json`) && (!wanted.length || wanted.includes(s.id)));
const model = chatModels()[0];

// Saved answers count only for the same code and data, so a change is always measured again.
const version = createHash("sha256");
for (const f of ["lib/answer.ts", "lib/search.ts", "lib/text.ts", ...sheets.map((s) => `data/chunks/${s.id}.json`)]) version.update(readFileSync(f));
const [{ embedded }] = await db.query<{ embedded: string }>(`select count(embedding)::text as embedded from chunks`);
const saveFile = `data/eval/${model}-${version.update(embedded).digest("hex").slice(0, 10)}.json`;
const saved: Record<string, AskResult> = existsSync(saveFile) ? JSON.parse(readFileSync(saveFile, "utf8")) : {};

const total = { answerable: 0, hits: 0, graded: 0, correct: 0, pages: 0, impossible: 0, refused: 0 };
let limited = false;

for (const sheet of sheets) {
  const files = unseen ? ["unseen/"] : searchOnly ? ["", "search/"] : [""];
  const questions = files.flatMap((dir) => JSON.parse(readFileSync(`questions/${dir}${sheet.id}.json`, "utf8")) as Question[]);
  const local = { answerable: 0, hits: 0 };
  const meaning = hasKey() && (await meaningReady(db, sheet.id));
  console.log(`\n${sheet.part} (search by ${meaning ? "keyword and meaning" : "keyword only"})`);
  for (const q of questions) {
    if (q.pages.length) {
      let vector: number[] | null = null;
      if (meaning) vector = await embedQuestion(q.question).catch((e) => { if (e instanceof LimitError) return null; throw e; });
      const pages = (await search(db, sheet.id, q.question, vector, 5)).map((p) => p.page);
      const hit = q.pages.some((p) => pages.includes(p));
      local.answerable++;
      if (hit) local.hits++;
      else console.log(`  search missed: ${q.question}\n    wanted page ${q.pages.join(" or ")}, got ${pages.join(", ")}`);
    }
    if (searchOnly || limited) continue;
    let result = saved[q.id];
    if (!result) {
      // Gemini is often busy for a moment. Only a refusal that lasts means the limit is reached.
      for (const pause of [0, 15, 45]) {
        await new Promise((done) => setTimeout(done, pause * 1000));
        result = await ask(db, sheet, q.question, { models: [model], useCache: false });
        if (result.status !== "passages") break;
      }
      if (result.status === "passages") {
        console.log(`\nStopped: ${result.notice}`);
        limited = true;
        continue;
      }
      saved[q.id] = result;
      mkdirSync("data/eval", { recursive: true });
      writeFileSync(saveFile, JSON.stringify(saved, null, 1));
      await new Promise((done) => setTimeout(done, Number(process.env.EVAL_PAUSE_MS || 6000)));
    }
    const grade = gradeAnswer(q, result);
    if (q.answer) {
      total.graded++;
      if (grade.correct) total.correct++;
      if (grade.page) total.pages++;
    } else {
      total.impossible++;
      if (grade.correct) total.refused++;
    }
    if (!grade.correct || (q.answer && !grade.page)) {
      console.log(`  ${grade.correct ? "wrong page" : "wrong answer"}: ${q.question}\n    expected ${q.answer ?? "Not found"} (page ${q.pages.join(" or ") || "none"})\n    got ${[result.short, result.answer].filter(Boolean).join(" | ") || "Not found"} (page ${result.sources.map((s) => s.page).join(", ") || "none"})`);
    }
  }
  total.answerable += local.answerable;
  total.hits += local.hits;
  console.log(`  right page in the top 5: ${percent(local.hits, local.answerable)}`);
}

console.log(`\nRight page in the top 5   ${percent(total.hits, total.answerable)}   target 90%`);
if (!searchOnly) {
  console.log(`Correct answers           ${percent(total.correct, total.graded)}   target 85%`);
  console.log(`Correct pages             ${percent(total.pages, total.graded)}   target 95%`);
  console.log(`Correct "Not found"       ${percent(total.refused, total.impossible)}   target 90%`);
  console.log(`Model: ${model}`);
  if (limited) console.log("\nThese scores cover only part of the questions. Run the same command later to finish.");
} else if (!hasKey()) {
  console.log("Add GEMINI_API_KEY to .env.local to score the written answers too.");
}
await db.close();
