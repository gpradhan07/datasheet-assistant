/** Create the missing embeddings with the free Gemini API: npm run embed [-- bme280 ...]
 * Safe to stop and run again. It continues where it left off.
 * This sends every page to Google. A PDF that was dropped has no public link, so it is left out unless you name it. */

import "../lib/env";
import { existsSync } from "node:fs";
import { openDatabase } from "../lib/db";
import { embedDatasheet } from "../lib/embed";
import { hasKey } from "../lib/gemini";
import { listed, passagesFile, readPassages } from "../lib/load";

if (!hasKey()) throw new Error("Add GEMINI_API_KEY to .env.local first.");
const wanted = process.argv.slice(2);
const db = await openDatabase();
// Small datasheets first, so most of them are ready soon.
const sheets = listed().filter((d) => existsSync(passagesFile(d.id)) && (wanted.length ? wanted.includes(d.id) : d.url))
  .sort((a, b) => readPassages(a.id).chunks.length - readPassages(b.id).chunks.length);
for (const { id, part } of sheets) {
  if (await embedDatasheet(db, id, (line) => console.log(`${part}: ${line}`))) continue;
  console.log("\nThe free limit is used up for now. Everything so far is saved. Run this again tomorrow.\nUntil then, passages without embeddings are still found by keyword.");
  break;
}
await db.close();
