/** Ask from the terminal: npm run ask -- bme280 "What is the maximum supply voltage?" */

import "../lib/env";
import { ask } from "../lib/answer";
import { openDatabase } from "../lib/db";

const [id, ...words] = process.argv.slice(2);
const db = await openDatabase();
const [sheet] = await db.query<{ id: string; part: string }>(`select id, part from datasheets where id = $1`, [id ?? ""]);
if (!sheet || !words.length) {
  const all = await db.query<{ id: string }>(`select id from datasheets order by position`);
  console.log(`Use: npm run ask -- <datasheet> "<question>"\nDatasheets: ${all.map((d) => d.id).join(", ") || "none loaded, run npm run load"}`);
} else {
  const result = await ask(db, sheet, words.join(" "));
  console.log(result.status === "answered" ? `\n${result.short ? `${result.short}\n\n` : ""}${result.answer}${(result.values ?? []).map((v) => `\n  ${v.label}: ${v.value}`).join("")}` : result.status === "not_found" ? "\nNot found in this datasheet." : "");
  if (result.notice) console.log(`\n${result.notice}`);
  for (const s of result.sources) console.log(`\n[page ${s.page}] ${s.title}\n${s.text.slice(0, 400)}`);
}
await db.close();
