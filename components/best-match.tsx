import type { Passage } from "@/lib/types";
import { markedIn } from "./source";

const VALUE = /^(min|typ|max|nom|minimum|typical|maximum|nominal|value|values|rating|ratings|limit)\b/i;
const UNIT = /^units?$/i;

/** The marked line and what follows it, up to the end of the sentence. */
export function sentenceAt(lines: string[], at: number): string {
  let text = lines[at];
  for (let i = at + 1; i < lines.length && i < at + 4 && !/[.:;]$/.test(text) && !/^\s*[•–—◦-]\s/.test(lines[i]); i++) text += ` ${lines[i]}`;
  return text.replace(/^\s*[•–—◦-]\s*/, "");
}

/** Without a written answer, show the closest table row large, so its number can be read at once. */
export function BestMatch({ passage, question }: { passage: Passage; question: string }) {
  const { table } = passage;
  const at = markedIn(passage, "", question);
  if (at < 0) return <p className="text">These pages match best</p>;
  if (!table) return <blockquote className="quote">{sentenceAt(passage.text.split("\n"), at)}</blockquote>;

  const cells = table.columns.map((name, i) => ({ name: name.trim(), value: (table.rows[at][i] ?? "").trim() })).filter((c) => c.value && c.value !== "-" && c.value !== "—");
  const unit = cells.find((c) => UNIT.test(c.name))?.value ?? "";
  const values = cells.filter((c) => VALUE.test(c.name) && /\d/.test(c.value) && c.value.length < 22);
  const words = [...new Set(cells.filter((c) => !values.includes(c) && !UNIT.test(c.name)).map((c) => c.value))];
  if (!values.length) return <blockquote className="quote">{[...new Set(cells.map((c) => c.value))].join(", ")}</blockquote>;
  return (
    <div className="match">
      {passage.title && <small>{passage.title}</small>}
      <p>{words.slice(0, 2).join(", ")}{words.length > 2 && <small>{words.slice(2).join(", ")}</small>}</p>
      <dl>
        {values.map((v, i) => (
          <div key={i}><dt>{v.name}</dt><dd>{v.value}{unit && <span> {unit}</span>}</dd></div>
        ))}
      </dl>
    </div>
  );
}
