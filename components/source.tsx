import { numbers, questionTerms, terms } from "@/lib/text";
import type { AskResult, Datasheet, Passage } from "@/lib/types";

/** The table row or line of text to highlight: the one sharing the most numbers with the answer,
 * or without an answer, the one sharing the most telling words with the question. */
export function matchingRow(rows: string[][], answer: string, question: string): number {
  // Digits inside a name such as LSM6DSL or CTRL4_C are not values. A number the reader typed is a condition, not the answer.
  const given = new Set(numbers(question));
  const wanted = answer ? new Map(numbers(answer.replace(/\b(?!0x)[a-z_]+\d\w*/gi, " ")).map((n) => [n, given.has(n) ? 0.2 : 1])) : questionTerms(question);
  const words = rows.map((row) => new Set((answer ? numbers : terms)(row.join(" ; ")))); // 25 and 300 side by side are not 25 300
  const scores = words.map((row) => {
    let score = 0;
    // A word found in every row says nothing about which row is meant.
    for (const [w, weight] of wanted) if (row.has(w)) score += weight / words.filter((other) => other.has(w)).length;
    return score;
  });
  if (answer && Math.max(...scores) > 0) {
    // 1.8 can be a voltage in one row and a frequency in another. The words around the number decide.
    const about = questionTerms(`${question} ${answer}`);
    const said = rows.map((row) => new Set(terms(row.join(" ; "))));
    said.forEach((row, i) => {
      if (scores[i] > 0) for (const [w, weight] of about) if (row.has(w)) scores[i] += (0.1 * weight) / said.filter((other) => other.has(w)).length;
    });
  }
  const best = Math.max(0, ...scores);
  return best > 0 ? scores.indexOf(best) : -1;
}

/** The row or line of a passage to point at, or -1. */
export const markedIn = (passage: Passage, answer: string, question: string) =>
  matchingRow(passage.table?.rows ?? passage.text.split("\n").map((line) => [line]), answer, question);

/** One line for each value of the answer, or else the one that fits best. */
export function markedLines(passage: Passage, result: AskResult, question: string): number[] {
  const each = (result.values ?? []).map((v) => markedIn(passage, `${v.label} ${v.value}`, v.label)).filter((n) => n >= 0);
  if (each.length) return each;
  const answer = `${result.short ?? ""} ${result.answer}`.trim();
  const byNumber = markedIn(passage, answer, question);
  // An answer without numbers, such as "Yes, it has a sleep mode", is matched by its words.
  return [byNumber < 0 && answer ? markedIn(passage, "", `${question} ${result.short ?? ""}`) : byNumber];
}

/** What the PDF viewer should mark on the page: the rows or lines an answer comes from. */
export function markedTexts(passages: Passage[], result: AskResult, question: string): string[] {
  const texts = passages.flatMap((p) => {
    const rows = p.table?.rows ?? p.text.split("\n").map((line) => [line]);
    return markedLines(p, result, question).filter((n) => n >= 0).map((n) => [...new Set(rows[n])].join(" "));
  });
  return [...new Set(texts)];
}

/** Passages from the same page belong together. The most important page stays first. */
export function byPage(sources: Passage[]): Passage[][] {
  const pages = new Map<number, Passage[]>();
  for (const s of sources) pages.set(s.page, [...(pages.get(s.page) ?? []), s]);
  return [...pages.values()];
}

/** Scrolls the text box, not the page, so the highlighted line is in view. */
function showInBox(line: HTMLElement | null) {
  const box = line?.closest<HTMLElement>(".sheet");
  if (line && box) box.scrollTop += line.getBoundingClientRect().top - box.getBoundingClientRect().top - 90;
}

/** A cell that is merged in the PDF is stored once for each column. Show it as one cell again.
 * Equal numbers next to each other can be real values, so they stay apart. */
export function mergeCells(row: string[]): { text: string; span: number }[] {
  const cells: { text: string; span: number }[] = [];
  for (const text of row) {
    const last = cells.at(-1);
    if (last && last.text === text && /[a-z]{3}/i.test(text)) last.span++;
    else cells.push({ text, span: 1 });
  }
  return cells;
}

function Text({ passage, marked, first }: { passage: Passage; marked: number[]; first: boolean }) {
  const start = first ? Math.min(...marked) : -1;
  if (!passage.table) {
    return (
      <div className="passage">
        {passage.text.split("\n").map((line, i) => (marked.includes(i) ? <mark key={i} ref={i === start ? showInBox : undefined}>{line}</mark> : <span key={i}>{line}</span>))}
      </div>
    );
  }
  const { columns, rows } = passage.table;
  const named = columns.some(Boolean);
  return (
    <table className={named ? undefined : "list"}>
      {named && <thead><tr>{mergeCells(columns).map((c, i) => <th key={i} scope="col" colSpan={c.span}>{c.text}</th>)}</tr></thead>}
      <tbody>
        {rows.map((row, i) => (
          <tr key={i} ref={i === start ? showInBox : undefined} className={marked.includes(i) ? "marked" : undefined}>{mergeCells(row).map((c, k) => <td key={k} colSpan={c.span}>{c.text}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

type Props = { pages: Passage[][]; open: number; onOpen: (n: number) => void; sheet: Datasheet; result: AskResult; question: string };

export function Source({ pages, open, onOpen, sheet, result, question }: Props) {
  const passages = pages[open] ?? pages[0];
  const { page } = passages[0];
  return (
    <section className="source" aria-label={`From page ${page} of the datasheet`}>
      <header>
        <div className="pages" role="group" aria-label="Pages">
          {pages.map(([p], i) => (
            <button key={p.page} type="button" className="plain" aria-pressed={p.page === page} onClick={() => onOpen(i)}>Page {p.page}</button>
          ))}
        </div>
        {sheet.url && <a href={`${sheet.url}#page=${page}`} target="_blank" rel="noreferrer">Open page {page} in the PDF</a>}
      </header>
      <div className="sheet" key={page} tabIndex={0}>
        {passages.map((p, i) => (
          <div key={p.id}>
            {p.title && p.title !== passages[i - 1]?.title && <h3>{p.title}</h3>}
            <Text passage={p} marked={markedLines(p, result, question)} first={i === 0} />
          </div>
        ))}
      </div>
    </section>
  );
}
