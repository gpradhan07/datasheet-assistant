/** Puts the prepared passages of one datasheet into the database. */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Database } from "./db";
import { embeddingKey, readSavedEmbeddings } from "./embeddings";
import { terms } from "./text";
import type { Datasheet, Passage } from "./types";

const file = (...parts: string[]) => path.join(/*turbopackIgnore: true*/ process.cwd(), ...parts);
type Listed = Omit<Datasheet, "pages"> & { sha256?: string };

/** The datasheets that come with the project, then the ones added on the website. */
export function listed(): Listed[] {
  const own = JSON.parse(readFileSync(file("datasheets.json"), "utf8")) as Listed[];
  const dir = file("data", "added");
  const added = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : [];
  return [...own, ...added.map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")) as Listed)];
}

export const pdfFile = (id: string) => file("data", "pdfs", `${id}.pdf`);
export const passagesFile = (id: string) => file("data", "chunks", `${id}.json`);

export function readPassages(id: string): { datasheet: Datasheet; chunks: Passage[] } {
  return JSON.parse(readFileSync(passagesFile(id), "utf8"));
}

export async function loadDatasheet(db: Database, sheet: Listed): Promise<{ passages: number; embedded: number }> {
  const { id } = sheet;
  const { datasheet: extracted, chunks } = readPassages(id);
  const datasheet = { ...extracted, ...sheet };
  const saved = readSavedEmbeddings();
  let embedded = 0;
  await db.query("begin");
  try {
    const [old] = await db.query<{ position: number }>(`select position from datasheets where id = $1`, [id]);
    const [{ next }] = await db.query<{ next: number }>(`select coalesce(max(position) + 1, 0)::int as next from datasheets`);
    await db.query(`delete from datasheets where id = $1`, [id]);
    await db.query(`delete from terms where datasheet = $1`, [id]);
    await db.query(`delete from answers where datasheet = $1`, [id]);
    await db.query(
      `insert into datasheets (id, part, maker, title, revision, url, pages, position, package) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, datasheet.part, datasheet.maker, datasheet.title, datasheet.revision, datasheet.url, datasheet.pages, old?.position ?? next, datasheet.package ?? ""]);

    for (let start = 0; start < chunks.length; start += 200) {
      const batch = chunks.slice(start, start + 200).map((c) => {
        // The title says what a passage is about, so its words count twice.
        const words = [...terms(c.title), ...terms(c.title), ...terms(c.text)];
        const vector = saved.get(embeddingKey(c));
        if (vector) embedded++;
        return { ...c, words, vector };
      });
      const rows = await db.query<{ num: number; id: string }>(
        `insert into chunks (id, datasheet, page, kind, title, body, cells, length, embedding)
         select id, $1, page, kind, title, body, cells, length, embedding::vector
         from unnest($2::text[], $3::int[], $4::text[], $5::text[], $6::text[], $7::text[], $8::int[], $9::text[])
           as t(id, page, kind, title, body, cells, length, embedding) returning num, id`,
        [id, batch.map((c) => c.id), batch.map((c) => c.page), batch.map((c) => c.kind), batch.map((c) => c.title), batch.map((c) => c.text),
          batch.map((c) => (c.table ? JSON.stringify(c.table) : null)), batch.map((c) => c.words.length),
          batch.map((c) => (c.vector ? JSON.stringify(c.vector) : null))]);
      const num = new Map(rows.map((r) => [r.id, r.num]));
      const counts = batch.flatMap((c) => {
        const tally = new Map<string, number>();
        for (const w of c.words) tally.set(w, (tally.get(w) ?? 0) + 1);
        return [...tally].map(([term, count]) => ({ term, count, chunk: num.get(c.id)! }));
      });
      await db.query(
        `insert into terms (datasheet, term, chunk, count) select $1, * from unnest($2::text[], $3::int[], $4::int[])`,
        [id, counts.map((c) => c.term), counts.map((c) => c.chunk), counts.map((c) => c.count)]);
    }
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
  return { passages: chunks.length, embedded };
}
