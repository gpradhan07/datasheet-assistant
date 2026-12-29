/** Checks what a written answer says a number is. A number can be printed in the cited table and still be the
 * wrong one: the minimum instead of the maximum, or mA instead of µA. Only a clear contradiction counts. */

import { normalize, numbers, terms } from "./text";
import type { Passage } from "./types";

type Kind = "minimum" | "typical" | "maximum";
type Claim = { number: string; unit: string; kind?: Kind; /** The answer names the kind itself, and not only the question. */ said: boolean };
/** One table row: what it is about, and its numbers with the column they stand in. */
type Row = { about: Set<string>; label: string; /** Without the conditions. */ name: string; cells: { kinds: Kind[]; numbers: string[]; text: string }[]; unit: string };

const NUMBER = String.raw`(?<![\w.])[-+±]?\d+(?:\.\d+)?(?![\d.]*\d)`;
const UNIT = String.raw`(?:[pnµmkMG]?(?:Hz|V|A|W|F|Ω|s)(?![A-Za-z]))`;
const KIND = String.raw`(?:minimum|min|typical|typically|typ|nominal|maximum|max)\b\.?`;
const kindOf = (word: string): Kind => (/^min/i.test(word) ? "minimum" : /^max/i.test(word) ? "maximum" : "typical");
const plainUnits = (text: string) => text.replace(/μ/g, "µ").replace(/\u2126/g, "Ω").replace(/[−–]/g, "-");

/** 'Min', 'TYP(1)', 'Value Max.' and 'Min to Max', a cell over several columns. */
function kindsOf(column: string): Kind[] {
  const names = column.split(" to ").map((n) => n.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]|\([^)]*\)/g, " ").trim());
  const kinds = names.map((n) => /^(min|typ|nom|max)(imum|ical|inal)?\b/i.exec(n)?.[0] ?? /\b(min|typ|nom|max)\.?$/i.exec(n)?.[1]);
  if (kinds.some((k) => !k)) return [];
  return kinds.length > 1 ? ["minimum", "typical", "maximum"] : [kindOf(kinds[0]!)];
}

function rowsOf(passages: Passage[]): Row[] {
  const rows: Row[] = [];
  for (const { kind, text } of passages) {
    if (kind !== "table" && !/^[^\n:]{1,40}: .*; /m.test(text)) continue;
    for (const line of plainUnits(text).split("\n")) {
      const cells: Row["cells"] = [], label: string[] = [], names: string[] = [];
      let unit = "";
      for (const part of line.split("; ")) {
        const at = part.indexOf(": ");
        const name = at > 0 ? part.slice(0, at) : "", value = at > 0 ? part.slice(at + 2) : part;
        const kinds = kindsOf(name);
        if (kinds.length) cells.push({ kinds, numbers: numbers(value), text: value });
        else if (/^units?\b/i.test(name)) unit = value.trim();
        else {
          label.push(value);
          if (!/condition|note|comment|remark/i.test(name)) names.push(value);
        }
      }
      if (cells.length) rows.push({ about: new Set(terms(label.join(" "))), label: label.join(" "), name: names.join(" "), cells, unit });
    }
  }
  return rows;
}

/** 'maximum supply voltage is 3.6 V' and '3.6 V maximum'. Anything less clear is left out. */
function claimsIn(text: string, asked?: Kind): Claim[] {
  const plain = plainUnits(text).replace(/(\d)[ ,](?=\d{3}\b)/g, "$1");
  const claims: Claim[] = [];
  for (const found of plain.matchAll(new RegExp(`(${NUMBER})\\s?(${UNIT})?`, "g"))) {
    const before = plain.slice(0, found.index), after = plain.slice(found.index + found[0].length);
    const number = numbers(found[1])[0];
    // 'at 10 mA' and 'IF = 10 mA' say when a value holds, and '1/f' is part of a unit.
    if (/(?:\bat|\bwhen|\bif|\bwith|=|≤|≥|<|>)\s*(?:an?\s|the\s)?$/i.test(before) || /^\/[a-zµ]/i.test(after)) continue;
    const range = /(\d\S*( ?[^\s\d]{1,3})?\s(to|and|through)|\d\s?-|between|from)\s*$/i.test(before) || /^\s?(to|and|through|-)\s?[-+±]?\d/i.test(after);
    let kind: Kind | undefined;
    const next = new RegExp(`^[^\\w,;.]{0,3}(?:[a-zµΩ/%°]{1,8}[^\\w,;.]{1,2})?(${KIND})`, "i").exec(after)?.[1];
    if (next) kind = kindOf(next);
    else {
      // The nearest word before the number, with nothing between them that starts another thought.
      const last = [...before.matchAll(new RegExp(KIND, "gi"))].at(-1);
      const between = last ? before.slice(last.index + last[0].length) : "";
      if (last && between.length < 60 && !/[\d,;.]|\b(and|or|at|when|with|from|between|for|while|but|if|than|under|over)\b/i.test(between)) kind = kindOf(last[0]);
    }
    const said = Boolean(kind);
    if (/absolute|\bratings?\b/i.test(before.slice(-90) + after.slice(0, 40)) || (range && kind !== "maximum")) kind = undefined;
    else if (!kind && !range) kind = asked;
    claims.push({ number, unit: found[2] ?? "", kind, said: said && Boolean(kind) });
  }
  return claims;
}

/** What the answer gets wrong about a number, in words for the reader, or undefined. */
export function contradiction(question: string, short: string, others: string[], cited: Passage[]): string | undefined {
  const rows = rowsOf(cited);
  if (!rows.length) return undefined;
  const kinds = new Set([...question.matchAll(new RegExp(`\\b${KIND}`, "gi"))].map(([w]) => kindOf(w)));
  const asked = kinds.size === 1 && !/absolute|\bratings?\b/i.test(question) ? [...kinds][0] : undefined;
  const context = terms([question, short, ...others].join(" "));
  // Sentences outside the tables can say it too, and then it is not wrong.
  const sentences = cited.flatMap((p) => plainUnits(p.text).split("\n")).filter((l) => !/: .*; /.test(l));
  // A number from the question, or from a condition such as 'VF at IF = 10 mA', is not a result.
  const conditions = new Set([question, ...rows.map((r) => r.label)].flatMap(numbers));
  const claims = [...claimsIn(short, numbers(short).length === 1 ? asked : undefined), ...others.flatMap((o) => claimsIn(o))];

  for (const { number, unit, kind, said } of claims) {
    const having = rows.filter((r) => r.cells.some((c) => c.numbers.includes(number)));
    if (!having.length || sentences.some((l) => numbers(l).includes(number))) continue;
    // The number can stand in several rows. The ones that fit the question best decide.
    const score = (r: Row) => new Set(context.filter((t) => r.about.has(t))).size;
    const most = Math.max(...having.map(score));
    const best = having.filter((r) => score(r) === most);
    if (conditions.has(number) && (numbers(question).includes(number) || !kind || best.some((r) => numbers(r.label).includes(number)))) continue;

    if (kind) {
      const own = best.flatMap((r) => r.cells.filter((c) => c.numbers.includes(number)));
      const other = own.find((c) => !c.kinds.includes(kind));
      // 'Maximum output current' is the name of a value that is given as typical.
      const named = best.some((r) => new RegExp(`\\b${KIND}`, "i").test(r.name));
      const right = best.flatMap((r) => r.cells).find((c) => c.kinds.length === 1 && c.kinds[0] === kind && c.numbers.length && !c.numbers.includes(number));
      if (other && !own.some((c) => c.kinds.includes(kind)) && !named && (said || right)) {
        return `The table gives ${number}${unit && ` ${unit}`} as the ${other.kinds[0]}, not the ${kind}.`;
      }
    }
    if (unit) {
      const printed = best.map((r) => new RegExp(`(?:^|[\\d\\s])(${UNIT})$`).exec(r.cells.find((c) => c.numbers.includes(number))!.text.trim())?.[1] ?? new RegExp(`^${UNIT}$`).exec(r.unit)?.[0]);
      const base = (u: string) => /(Hz|V|A|W|F|Ω|s)$/.exec(u)![0];
      if (printed.every((u) => u && u !== unit && base(u) === base(unit))) return `The table gives ${number} in ${printed[0]}, not in ${unit}.`;
    }
  }
  return undefined;
}

/** 10 k and 10,000 are the same value, and so are 0.5 mA and 500 µA. So only the digits are compared. */
const digits = (text: string) => numbers(text).map((n) => (n.startsWith("0x") ? n : n.replace(".", "").replace(/^0+|0+$/g, "")));

/** A number that the short answer gives and the explanation does not, or undefined. One of the two is wrong then. */
export function mismatch(question: string, short: string, others: string[]): string | undefined {
  const explained = new Set(others.flatMap(digits));
  if (!explained.size) return undefined;
  const known = new Set([...explained, ...digits(question)]);
  return numbers(short).find((_, i) => !known.has(digits(short)[i]));
}

export const sameQuestion = (question: string) => normalize(question).replace(/\s+/g, " ").replace(/[?.! ]+$/, "").trim();
