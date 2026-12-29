import type { Database } from "@/lib/db";
import { terms } from "@/lib/text";

const PASSAGES = [
  { id: "a1", sheet: "chip-a", page: 8, title: "Electrical specification", text: "Parameter: Supply voltage; Max: 3.6 V", cells: { columns: ["Parameter", "Max"], rows: [["Supply voltage", "3.6 V"]] } },
  { id: "a2", sheet: "chip-a", page: 30, title: "Standby time", text: "Writing 110 to t_sb sets a standby time of 10 ms." },
  { id: "a3", sheet: "chip-a", page: 42, title: "Outline", text: "The body measures 2.5 by 2.5 millimetres." },
  { id: "b1", sheet: "chip-b", page: 1, title: "Features", text: "Maximum supply voltage 6.5 V" },
];

/** Two small datasheets. Passage n points along axis n, so search by meaning can be tested. */
export async function addPassages(db: Database): Promise<void> {
  for (const [i, id] of ["chip-a", "chip-b"].entries()) {
    await db.query(`insert into datasheets values ($1, $2, 'Maker', 'Title', '1', 'https://example.com/a.pdf', 50, $3)`, [id, id.toUpperCase(), i]);
  }
  for (const [i, p] of PASSAGES.entries()) {
    const words = terms(`${p.title} ${p.text}`);
    const vector = JSON.stringify(Array.from({ length: 768 }, (_, k) => (k === i ? 1 : 0)));
    const [{ num }] = await db.query<{ num: number }>(
      `insert into chunks (id, datasheet, page, kind, title, body, cells, length, embedding) values ($1,$2,$3,$4,$5,$6,$7,$8,$9::vector) returning num`,
      [p.id, p.sheet, p.page, p.cells ? "table" : "text", p.title, p.text, p.cells ? JSON.stringify(p.cells) : null, words.length, vector]);
    for (const w of new Set(words)) {
      await db.query(`insert into terms values ($1,$2,$3,$4)`, [p.sheet, w, num, words.filter((x) => x === w).length]);
    }
  }
}
