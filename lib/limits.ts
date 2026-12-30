/** Daily limits, so one visitor cannot use up the free quota for everyone.
 * They are for the site online. On your own computer there are none, unless you set them. */

import { createHash } from "node:crypto";
import type { Database } from "./db";
import { online } from "./online";

const limit = (name: string, normal: number) => Number(process.env[name] || (online() ? normal : Infinity));
const perVisitor = () => limit("QUESTIONS_PER_VISITOR", 20);
/** People in one school or office share an address, so it gets more than one person does. */
const perNetwork = () => limit("QUESTIONS_PER_NETWORK", 200);
const perDay = () => limit("QUESTIONS_PER_DAY", 400);

/** Adds one for each of them, or for none when one has reached its limit, and says which. It is one request, because the
 * database can be far away, and the visitor waits for it. */
async function countUp(db: Database, limits: [who: string, most: number][]): Promise<number> {
  const day = new Date().toISOString().slice(0, 10);
  // Neither is stored as it is. The hash changes every day.
  const hidden = (who: string) => createHash("sha256").update(`${day}|${process.env.DATABASE_URL ?? ""}|${who}`).digest("hex").slice(0, 24);
  const names = limits.map(([who]) => (who.includes(" ") ? hidden(who) : who));
  const most = limits.map(([, n]) => (Number.isFinite(n) ? n : 2_000_000_000));
  const counted = await db.query<{ visitor: string }>(
    `with asked as (select * from unnest($2::text[], $3::int[]) as t(visitor, most)),
          over as (select 1 from asked a join usage u on u.day = $1 and u.visitor = a.visitor where u.count >= a.most
                   union all select 1 from asked where most < 1)
     insert into usage (day, visitor, count) select $1, visitor, 1 from asked where not exists (select 1 from over)
     on conflict (day, visitor) do update set count = usage.count + 1 returning visitor`, [day, names, most]);
  if (counted.length) return -1;
  const rows = await db.query<{ visitor: string; count: number }>(`select visitor, count from usage where day = $1 and visitor = any($2::text[])`, [day, names]);
  const at = names.findIndex((name, i) => (Number(rows.find((r) => r.visitor === name)?.count) || 0) >= most[i]);
  return Math.max(0, at);
}

/** Counts one question. Returns a message when a limit is reached, otherwise null. */
export async function countQuestion(db: Database, visitor: string, network: string): Promise<string | null> {
  const over = await countUp(db, [[`visitor ${visitor}`, perVisitor()], [`network ${network}`, perNetwork()], ["everyone", perDay()]]);
  if (over === 0) return `You have used today's ${perVisitor()} written answers. These passages match best.`;
  if (over === 1) return "Your network has used today's written answers. These passages match best.";
  if (over === 2) return "Today's written answers are used up. These passages match best.";
  return null;
}

/** Counts one PDF from a link. The server downloads it, so nobody may use it as their own downloader. */
export async function countLink(db: Database, visitor: string, network: string): Promise<string | null> {
  const over = await countUp(db, [[`links visitor ${visitor}`, limit("LINKS_PER_VISITOR", 20)], [`links network ${network}`, limit("LINKS_PER_NETWORK", 60)], ["links", limit("LINKS_PER_DAY", 300)]]);
  return over < 0 ? null : "No more links can be opened today. Download the PDF yourself, then drop it here.";
}
