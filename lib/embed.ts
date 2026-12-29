/** Creates the missing embeddings of one datasheet, slowly enough for the free tier. */

import type { Database } from "./db";
import { embeddingKey, readSavedEmbeddings, saveEmbeddings } from "./embeddings";
import { embedPassages, LimitError } from "./gemini";
import { readPassages } from "./load";
import { isPrivate } from "./private";

const BATCH = Number(process.env.EMBED_BATCH || 20);
const PAUSE = Number(process.env.EMBED_PAUSE_MS || 12_000); // keeps under about 100 texts a minute
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

const store = (db: Database, ids: string[], vectors: number[][]) => db.query(
  `update chunks set embedding = t.v::vector from unnest($1::text[], $2::text[]) as t(id, v) where chunks.id = t.id`,
  [ids, vectors.map((v) => JSON.stringify(v))]);

/** Returns false when the free limit is used up. Everything done so far is saved. */
export async function embedDatasheet(db: Database, id: string, say: (line: string) => void = () => {}): Promise<boolean> {
  if (await isPrivate(db, id)) { say("private, so nothing is sent"); return true; }
  const { chunks } = readPassages(id);
  const saved = readSavedEmbeddings();
  const missing = chunks.filter((c) => !saved.has(embeddingKey(c)));
  // Stopping at a bad moment can leave some saved in the file but not in the database.
  const empty = new Set((await db.query<{ id: string }>(`select id from chunks where datasheet = $1 and embedding is null`, [id])).map((r) => r.id));
  const forgotten = chunks.filter((c) => empty.has(c.id) && saved.has(embeddingKey(c)));
  for (let start = 0; start < forgotten.length; start += 200) {
    const batch = forgotten.slice(start, start + 200);
    await store(db, batch.map((c) => c.id), batch.map((c) => saved.get(embeddingKey(c))!));
  }
  say(`${chunks.length - missing.length} of ${chunks.length} done`);
  for (let start = 0, failures = 0; start < missing.length; ) {
    const batch = missing.slice(start, start + BATCH);
    if (await isPrivate(db, id)) return true; // it was marked while this was running
    try {
      const vectors = await embedPassages(batch);
      saveEmbeddings(batch.map((c, i) => [embeddingKey(c), vectors[i]]));
      await store(db, batch.map((c) => c.id), vectors);
      start += BATCH;
      failures = 0;
      say(`${Math.min(start, missing.length)} of ${missing.length} new`);
      if (start < missing.length) await wait(PAUSE);
    } catch (error) {
      if (!(error instanceof LimitError)) throw error;
      if (++failures > 3) return false;
      say(`Limit reached. Waiting ${failures} min, then trying again.`);
      await wait(60_000 * failures);
    }
  }
  // Saved answers were found without the new embeddings.
  if (missing.length || forgotten.length) await db.query(`delete from answers where datasheet = $1`, [id]);
  return true;
}
