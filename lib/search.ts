/** Finds the passages most likely to answer a question. Two searches run and their
 * rankings are combined: by keyword, for pin names and register addresses, and by
 * meaning, for questions worded differently from the datasheet. */

import type { Database } from "./db";
import { tableOf } from "./find";
import { questionTerms } from "./text";
import type { Passage } from "./types";

type Hit = { num: number };
type ChunkRow = Omit<Passage, "text" | "table"> & { num: number; body: string; cells: string | null };

const CANDIDATES = 40;

/** BM25: rare words count more, repeats count less and less, long passages are not favoured. */
async function byKeyword(db: Database, datasheet: string, question: string): Promise<number[]> {
  const words = questionTerms(question);
  if (!words.size) return [];
  const rows = await db.query<Hit>(
    `with size as (select count(*)::float as n, avg(length)::float as average from chunks where datasheet = $1),
          asked as (select * from unnest($2::text[], $3::float[]) as t(term, wanted)),
          hits as (select t.term, chunk, count, wanted from terms t join asked a on a.term = t.term where datasheet = $1),
          rarity as (select term, wanted * ln(1 + (size.n - count(*) + 0.5) / (count(*) + 0.5)) as weight
                     from hits, size group by term, wanted, size.n)
     select h.chunk as num
     from hits h join rarity r on r.term = h.term join chunks c on c.num = h.chunk cross join size s
     group by h.chunk
     order by sum(r.weight * h.count * 2.2 / (h.count + 1.2 * (0.4 + 0.6 * c.length / s.average))) desc, h.chunk
     limit ${CANDIDATES}`,
    [datasheet, [...words.keys()], [...words.values()]],
  );
  return rows.map((r) => r.num);
}

/** Passages with an embedding would push out better ones that have none yet, so it is all or nothing. */
export async function meaningReady(db: Database, datasheet: string): Promise<boolean> {
  const [row] = await db.query<{ ready: boolean }>(
    `select count(*) > 0 and count(*) = count(embedding) as ready from chunks where datasheet = $1`, [datasheet]);
  return row.ready;
}

async function byMeaning(db: Database, datasheet: string, vector: number[]): Promise<number[]> {
  // One datasheet has a few thousand passages at most, so an exact scan is fast enough without an index.
  const rows = await db.query<Hit>(
    `select num from chunks where datasheet = $1 and embedding is not null
     order by embedding <=> $2::vector limit ${CANDIDATES}`,
    [datasheet, JSON.stringify(vector)],
  );
  return rows.map((r) => r.num);
}

/** Reciprocal rank fusion: a passage ranked high in either list comes out high. */
export function combine(...rankings: number[][]): number[] {
  const score = new Map<number, number>();
  for (const ranking of rankings) ranking.forEach((num, i) => score.set(num, (score.get(num) ?? 0) + 1 / (30 + i)));
  return [...score].sort((a, b) => b[1] - a[1]).map(([num]) => num);
}

/** All passages from the tables with these numbers. */
export async function tablesNamed(db: Database, datasheet: string, wanted: string[]): Promise<Passage[]> {
  const rows = await db.query<ChunkRow>(
    `select num, id, page, kind, title, body, cells from chunks where datasheet = $1 and kind = 'table' and title ~* '^tables?\\s' order by num`, [datasheet]);
  return rows.filter((r) => wanted.includes(tableOf(r.title) ?? "")).map(passageOf);
}

const passageOf = (r: ChunkRow): Passage => ({ id: r.id, page: r.page, kind: r.kind, title: r.title, text: r.body, table: r.cells ? JSON.parse(r.cells) : null });

export async function search(
  db: Database, datasheet: string, question: string, vector: number[] | null, limit: number,
): Promise<Passage[]> {
  const rankings = [await byKeyword(db, datasheet, question)];
  if (vector && (await meaningReady(db, datasheet))) rankings.push(await byMeaning(db, datasheet, vector));
  const best = combine(...rankings).slice(0, limit);
  if (!best.length) return [];
  const rows = await db.query<ChunkRow>(
    `select num, id, page, kind, title, body, cells from chunks where num = any($1::int[])`, [best]);
  const byNum = new Map(rows.map((r) => [r.num, r]));
  return best.flatMap((num) => {
    const r = byNum.get(num);
    return r ? [passageOf(r)] : [];
  });
}
