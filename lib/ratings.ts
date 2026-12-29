/** Thumbs up or down on an answer, kept so that wrong answers can be found and fixed. */

import { createHash } from "node:crypto";
import type { Database } from "./db";

export const MOST_ONLINE = 300; // a day, for the site online

export type NewRating = { datasheet: string; question: string; answer: string; pages: number[]; model: string; good: boolean; reason: string; note: string };
export type Rating = NewRating & { id: string; part: string; day: string };

const text = (value: unknown, most: number) => (typeof value === "string" ? value.trim().slice(0, most) : "");

/** Nothing sent by a browser is trusted. Returns null when it makes no sense. */
export function readRating(body: unknown): NewRating | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const rating = {
    datasheet: text(b.datasheet, 200), question: text(b.question, 300), answer: text(b.answer, 1000), model: text(b.model, 100),
    pages: (Array.isArray(b.pages) ? b.pages : []).filter((p): p is number => Number.isInteger(p) && p > 0).slice(0, 10),
    good: b.good === true, reason: text(b.reason, 60), note: text(b.note, 500),
  };
  return typeof b.good === "boolean" && rating.datasheet && rating.question && rating.answer ? rating : null;
}

/** One rating for each answer: a second one replaces the first. */
export async function saveRating(db: Database, r: NewRating): Promise<"saved" | "unknown" | "full"> {
  const [sheet] = await db.query(`select 1 from datasheets where id = $1`, [r.datasheet]);
  if (!sheet) return "unknown";
  if (!db.local) {
    const [{ today }] = await db.query<{ today: number }>(`select count(*)::int as today from ratings where made > now() - interval '1 day'`);
    if (today >= MOST_ONLINE) return "full";
  }
  const id = createHash("sha256").update(JSON.stringify([r.datasheet, r.question, r.answer])).digest("hex").slice(0, 24);
  await db.query(
    `insert into ratings (id, datasheet, question, answer, pages, model, good, reason, note) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict (id) do update set good = excluded.good, reason = excluded.reason, note = excluded.note, made = now()`,
    [id, r.datasheet, r.question, r.answer, JSON.stringify(r.pages), r.model, r.good, r.reason, r.note]);
  return "saved";
}

export async function allRatings(db: Database): Promise<Rating[]> {
  const rows = await db.query<Omit<Rating, "pages"> & { pages: string }>(
    `select r.id, r.datasheet, d.part, r.question, r.answer, r.pages, r.model, r.good, r.reason, r.note, to_char(r.made, 'YYYY-MM-DD') as day
     from ratings r join datasheets d on d.id = r.datasheet order by r.made desc limit 500`);
  return rows.map((r) => ({ ...r, pages: JSON.parse(r.pages) }));
}

export async function removeRating(db: Database, id: string): Promise<void> {
  await db.query(`delete from ratings where id = $1`, [id]);
}
