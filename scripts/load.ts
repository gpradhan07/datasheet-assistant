/** Put prepared passages into the database: npm run load [bme280 ...]
 * For the public site: npm run load -- --online [bme280 ...]
 * Online go only datasheets with a public link. A PDF you dropped, or marked as private, never does. */

import { online } from "../lib/online";
import "../lib/env";
import { existsSync } from "node:fs";
import { openDatabase } from "../lib/db";
import { listed, loadDatasheet, passagesFile } from "../lib/load";
import { privateIds } from "../lib/private";

const wanted = process.argv.slice(2).filter((a) => a !== "--online");
const publish = process.argv.includes("--online") || online();
let sheets = listed().filter((d) => existsSync(passagesFile(d.id)) && (!wanted.length || wanted.includes(d.id)));
if (publish) {
  delete process.env.ONLINE; // the private marks are in the database of this computer
  const own = await openDatabase();
  const locked = await privateIds(own);
  await own.close();
  for (const d of sheets.filter((d) => !d.url || locked.has(d.id))) console.log(`Left out: ${d.part}. ${d.url ? "It is marked as private." : "You dropped this file, and it has no public link."}`);
  sheets = sheets.filter((d) => d.url && !locked.has(d.id));
  process.env.ONLINE = "1";
}
if (!sheets.length) throw new Error("Nothing to load. Run: npm run prepare-data");

const db = await openDatabase();
for (const sheet of sheets) {
  const { passages, embedded } = await loadDatasheet(db, sheet);
  console.log(`${sheet.part}: ${passages} passages loaded, ${embedded} with embeddings`);
}
console.log(!db.local ? "Saved in Neon, for the public site." : publish ? "Saved for a trial on this computer (data/db-online). Set DATABASE_URL to publish." : "Saved in the local database (data/db).");
await db.close();
