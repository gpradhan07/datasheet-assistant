/** PDFs the user marked as private. Nothing from them is sent to Google or Groq.
 * The mark stays when a PDF is deleted, so the same file is still private when it is dropped again. */

import type { Database } from "./db";

export async function isPrivate(db: Database, id: string): Promise<boolean> {
  return (await db.query(`select 1 from private_sheets where datasheet = $1`, [id])).length > 0;
}

export async function privateIds(db: Database): Promise<Set<string>> {
  return new Set((await db.query<{ datasheet: string }>(`select datasheet from private_sheets`)).map((r) => r.datasheet));
}

/** Returns false when there is no such datasheet. */
export async function setPrivate(db: Database, id: string, on: boolean): Promise<boolean> {
  if (!(await db.query(`select 1 from datasheets where id = $1`, [id])).length) return false;
  await db.query(on ? `insert into private_sheets (datasheet) values ($1) on conflict do nothing` : `delete from private_sheets where datasheet = $1`, [id]);
  return true;
}
