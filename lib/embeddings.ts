/** Embeddings are kept in a file, so the free quota is never spent twice on the same text. */

import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { DIMENSIONS } from "./db";
import { EMBEDDING_MODEL } from "./gemini";

const DIR = "data/embeddings";
const FILE = `${DIR}/${EMBEDDING_MODEL}-${DIMENSIONS}.jsonl`;

export const embeddingKey = (c: { title: string; text: string }) =>
  createHash("sha256").update(`${c.title}\n${c.text}`).digest("hex").slice(0, 32);

export function readSavedEmbeddings(): Map<string, number[]> {
  const saved = new Map<string, number[]>();
  if (!existsSync(FILE)) return saved;
  for (const line of readFileSync(FILE, "utf8").split("\n")) {
    if (!line) continue;
    const [key, vector] = JSON.parse(line) as [string, number[]];
    saved.set(key, vector);
  }
  return saved;
}

export function saveEmbeddings(items: [string, number[]][]): void {
  mkdirSync(DIR, { recursive: true });
  appendFileSync(FILE, items.map(([key, v]) => JSON.stringify([key, v.map((x) => Number(x.toFixed(6)))]) + "\n").join(""));
}
