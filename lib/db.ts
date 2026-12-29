/** One set of SQL for two databases: Neon for the public site, otherwise a
 * Postgres that runs inside Node and keeps its files in data/db. */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { online } from "./online";

type Row = Record<string, unknown>;
type Query = <T = Row>(sql: string, params?: unknown[]) => Promise<T[]>;
export type Database = { query: Query; close: () => Promise<void>; local: boolean };

export const DIMENSIONS = 768;

const RATINGS = `create table if not exists ratings (
     id text primary key, datasheet text not null, question text not null, answer text not null, pages text not null,
     model text not null, good boolean not null, reason text not null, note text not null, made timestamptz not null default now())`;

const PRIVATE = `create table if not exists private_sheets (datasheet text primary key)`;

const SCHEMA = [
  `create extension if not exists vector`,
  `create table if not exists datasheets (
     id text primary key, part text not null, maker text not null, title text not null,
     revision text not null, url text not null, pages int not null, position int not null,
     package text not null default '')`,
  `create table if not exists chunks (
     num int generated always as identity primary key,
     id text not null unique,
     datasheet text not null references datasheets(id) on delete cascade,
     page int not null, kind text not null, title text not null, body text not null, cells text,
     length int not null, embedding vector(${DIMENSIONS}))`,
  `create index if not exists chunks_datasheet on chunks (datasheet)`,
  `create table if not exists terms (
     datasheet text not null, term text not null,
     chunk int not null references chunks(num) on delete cascade, count int not null,
     primary key (datasheet, term, chunk))`,
  `create index if not exists terms_chunk on terms (chunk)`,
  `create table if not exists answers (
     datasheet text not null, question text not null, model text not null, result text not null,
     primary key (datasheet, question, model))`,
  `create table if not exists usage (
     day date not null, visitor text not null, count int not null, primary key (day, visitor))`,
];

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** The local database allows one program at a time. Two would damage its files. */
function lock(file: string): () => void {
  const owner = existsSync(file) ? Number(readFileSync(file, "utf8")) : 0;
  if (owner && owner !== process.pid && running(owner)) {
    throw new Error("The local database is in use. Stop the website (Ctrl+C) before running this command.");
  }
  writeFileSync(file, String(process.pid));
  const release = () => {
    if (existsSync(file) && readFileSync(file, "utf8") === String(process.pid)) rmSync(file);
  };
  process.once("exit", release);
  return release;
}

async function openLocal(dir: string): Promise<Database> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  const memory = dir === ":memory:";
  if (!memory) mkdirSync(path.dirname(dir), { recursive: true });
  const release = memory ? () => {} : lock(`${dir}.lock`);
  const db = await PGlite.create({ dataDir: memory ? undefined : dir, extensions: { vector } });
  return {
    local: true,
    query: async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params as never[])).rows,
    close: async () => {
      await db.close();
      release();
    },
  };
}

async function openRemote(url: string): Promise<Database> {
  const { default: postgres } = await import("postgres");
  // Neon's pooled address does not keep prepared statements between queries.
  const sql = postgres(url, { prepare: false, max: 1, idle_timeout: 20, onnotice: () => {} });
  return {
    local: false,
    query: async <T>(text: string, params: unknown[] = []) => (await sql.unsafe(text, params as never[])) as unknown as T[],
    close: () => sql.end(),
  };
}

export async function openDatabase(localDir = path.join(process.cwd(), "data", online() ? "db-online" : "db")): Promise<Database> {
  // Your own computer keeps its own database, so a PDF you drop never lands online by accident.
  const url = online() ? process.env.DATABASE_URL : undefined;
  if (!url && process.env.VERCEL) throw new Error("DATABASE_URL is not set in the Vercel project settings.");
  const db = url ? await openRemote(url) : await openLocal(localDir);
  // "usage" is created last, so when it exists the rest does too.
  const [{ ready }] = await db.query<{ ready: boolean }>(`select to_regclass('usage') is not null as ready`);
  if (!ready) for (const statement of SCHEMA) await db.query(statement);
  // Databases made before there were ratings or private PDFs, or before datasheets had a package.
  const [{ rated }] = await db.query<{ rated: boolean }>(`select to_regclass('ratings') is not null as rated`);
  if (!rated) await db.query(RATINGS);
  const [{ marked }] = await db.query<{ marked: boolean }>(`select to_regclass('private_sheets') is not null as marked`);
  if (!marked) await db.query(PRIVATE);
  const [{ old }] = await db.query<{ old: boolean }>(
    `select not exists (select 1 from information_schema.columns where table_name = 'datasheets' and column_name = 'package') as old`);
  if (old) await db.query(`alter table datasheets add column if not exists package text not null default ''`);
  return db;
}

// Next.js reloads modules while developing. Keep one connection across reloads.
const shared = globalThis as unknown as { datasheetDb?: Promise<Database> };

export function database(): Promise<Database> {
  shared.datasheetDb ??= openDatabase().catch((error) => {
    shared.datasheetDb = undefined;
    throw error;
  });
  return shared.datasheetDb;
}
