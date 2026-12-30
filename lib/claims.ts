/** Checks what a written answer says a number is. A number can be printed in the cited table and still be the
 * wrong one: the minimum instead of the maximum, or mA instead of µA. Only a clear contradiction counts. */

import { joinThousands, normalize, numbers, terms } from "./text";
import type { Passage } from "./types";

type Kind = "minimum" | "typical" | "maximum";
type Claim = { number: string; unit: string; kind?: Kind; /** The answer names the kind itself, and not only the question. */ said: boolean };
/** One table row: what it is about, and its numbers with the column they stand in. */
type Row = { line: string; about: Set<string>; label: string; /** Without the conditions. */ name: string; cells: { kinds: Kind[]; numbers: string[]; text: string }[]; unit: string };

const NUMBER = String.raw`(?<![\w.])[-+±]?\d+(?:\.\d+)?(?![\d.]*\d)`;
const UNIT = String.raw`(?:[pnµmkMG]?(?:Hz|V|A|W|F|Ω|s)(?![A-Za-z]))`;
const KIND = String.raw`(?:minimum|min|typical|typically|typ|nominal|maximum|max)\b\.?`;
const kindOf = (word: string): Kind => (/^min/i.test(word) ? "minimum" : /^max/i.test(word) ? "maximum" : "typical");
const plainUnits = (text: string) => text.replace(/μ/g, "µ").replace(/\u2126/g, "Ω").replace(/[−–]/g, "-");

/** 'Min', 'TYP(1)', 'Value Max.' and 'Min to Max', a cell over several columns. */
function kindsOf(column: string): Kind[] {
  // 'mm / Min.': the name of the column itself stands last.
  const own = column.slice(column.lastIndexOf(" / ") + 1).replace(/^\/ /, "").replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]|\([^)]*\)/g, " ").trim();
  // 'MIN TYP MAX' over one column, when the table has no lines between them.
  if (new RegExp(`^${KIND}(?:\\s+${KIND})+$`, "i").test(own)) return own.split(/\s+/).map(kindOf);
  const kinds = own.split(" to ").map((n) => n.trim()).map((n) => /^(min|typ|nom|max)(imum|ical|inal)?\b/i.exec(n)?.[0] ?? /\b(min|typ|nom|max)\.?$/i.exec(n)?.[1]);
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
        // '±35' as a limit is the lower and the upper one.
        const kinds = /^±/.test(value.trim()) && ["minimum", "maximum"].includes(kindsOf(name).join()) ? (["minimum", "maximum"] as Kind[]) : kindsOf(name);
        // '1.5 4.7' below 'MIN MAX': as many values as names, so each one has its own.
        const each = value.trim().split(/\s+/);
        if (kinds.length > 1 && !value.includes("±") && each.length === kinds.length && each.every((v) => numbers(v).length === 1)) each.forEach((v, k) => cells.push({ kinds: [kinds[k]], numbers: numbers(v), text: v }));
        else if (kinds.length) cells.push({ kinds, numbers: numbers(value), text: value });
        else if (/^units?\b/i.test(name)) unit = value.trim();
        else {
          label.push(value);
          if (!/condition|note|comment|remark/i.test(name)) names.push(value);
        }
      }
      if (cells.length) rows.push({ line, about: new Set(terms(label.join(" "))), label: label.join(" "), name: names.join(" "), cells, unit });
    }
  }
  return rows;
}

const SAYS_KIND = /(?:^|[(,;]\s?)(min|max|typ)(?:imum|ical)?\.?\s+(?:at|over|for|across)\b|\b(min|max|typ)(?:imum|ical)?\.?\s+(?:value|figure|limit)s?\b/i;

/** A value in the column for one kind, with a condition that calls it another, such as 'Typ: 714' with 'Max value at −40 °C'.
 * With a value of its own in the other column, the condition can be about that one. */
function unclearIn(row: Row): { kinds: Kind[]; numbers: string[]; text: string; condition: string } | undefined {
  const cells = row.cells.filter((c) => c.numbers.length);
  if (!cells.length || cells.some((c) => c.kinds.length !== 1)) return undefined;
  for (const part of row.line.split("; ")) {
    const at = part.indexOf(": "), name = at > 0 ? part.slice(0, at) : "", value = at > 0 ? part.slice(at + 2) : part;
    const found = kindsOf(name).length ? null : SAYS_KIND.exec(value);
    if (!found) continue;
    const said = kindOf(found[1] ?? found[2]);
    if (cells.some((c) => c.kinds[0] === said)) continue;
    return { kinds: [cells[0].kinds[0], said], numbers: cells.flatMap((c) => c.numbers), text: `${cells[0].text}${row.unit && !cells[0].text.includes(row.unit) ? ` ${row.unit}` : ""}`, condition: value };
  }
  return undefined;
}

/** Where the datasheet itself can be read in two ways: the numbers, and what to say about them. */
export function unclear(question: string, passages: Passage[]): { numbers: string[]; says: string }[] {
  const asked = new Set(terms(question));
  return rowsOf(passages).flatMap((row) => {
    const found = [...asked].filter((t) => row.about.has(t)).length >= 2 ? unclearIn(row) : undefined;
    return found ? [{ numbers: found.numbers, says: `The datasheet prints ${found.text} in the ${found.kinds[0]} column, but the condition beside it says “${found.condition}”. It gives no separate ${found.kinds[1]} value.` }] : [];
  });
}

/** 'maximum supply voltage is 3.6 V' and '3.6 V maximum'. Anything less clear is left out. */
function claimsIn(text: string, asked?: Kind): Claim[] {
  const plain = joinThousands(plainUnits(text));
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

/** The one kind that the question asks for, or undefined. */
export function askedKind(question: string): Kind | undefined {
  const kinds = new Set([...question.matchAll(new RegExp(`\\b${KIND}`, "gi"))].map(([w]) => kindOf(w)));
  return kinds.size === 1 && !/absolute|\bratings?\b/i.test(question) ? [...kinds][0] : undefined;
}

/** 'What is the typical …?' answered with '9.25 Ω maximum'. When the row with that value has nothing typical, `none` is true:
 * then the answer is that the maker does not give it. */
export function otherKind(question: string, short: string, cited: Passage[]): { says: string; asked: Kind; none: boolean } | undefined {
  const asked = askedKind(question);
  const said = numbers(short);
  if (!asked || /^(yes|no)\b/i.test(short) || !said.length) return undefined;
  const given = [...new Set([...short.matchAll(new RegExp(`\\b${KIND}`, "gi"))].map(([w]) => kindOf(w)))];
  if (!given.length || given.includes(asked)) return undefined;
  const rows = rowsOf(cited);
  const has = (r: Row) => r.cells.some((c) => c.kinds.includes(asked) && c.numbers.length);
  const having = rows.filter((r) => r.cells.some((c) => c.kinds.some((k) => given.includes(k)) && c.numbers.some((n) => said.includes(n))));
  // Another row can give it for another condition. Then only a condition in the question tells that this row is meant.
  const meant = having.some((r) => numbers(r.label).some((n) => numbers(question).includes(n)));
  const none = having.length > 0 && !having.some(has) && (meant || !rows.some((r) => has(r) && having.some((h) => h.name === r.name)));
  return { says: `You asked for the ${asked} value. This is the ${given.join(" and ")}.`, asked, none };
}

const SAYS: Record<Kind, RegExp> = { minimum: /\bmin/i, typical: /\btyp|\bnom(?:inal)?\b/i, maximum: /\bmax/i };
/** Other words for it. They only count next to the value, because every datasheet has a 'limit' or a 'range' somewhere. */
const MEANS: Record<Kind, RegExp> = {
  minimum: /\bleast\b|\blow(?:er|est)\b|\bfrom\b|\blimit|\brating|\brange|\bshort(?:er|est)\b|\bbelow\b|[≥>±]|\d\D{0,6}\s?(?:to|-|\.\.\.?|…)\s?[-+]?\d/i,
  typical: /\bapprox|\babout\b|\baverage\b|[~≈]/i,
  maximum: /\bmost\b|\bup\s?to\b|\bupper\b|\bhigh(?:er|est)\b|\blimit|\brat(?:ed|ing)|\brange|\blong(?:er|est)\b|\bless\b|\bwithin\b|\bexceed|\babove\b|[≤<±]|\d\D{0,6}\s?(?:to|-|\.\.\.?|…)\s?[-+]?\d/i,
};

/** 'Maximum' or 'typical' in the short answer when the cited text says nothing of the kind, such as '0.5 µA in System OFF'. */
export function unsaid(question: string, short: string, cited: Passage[]): { kind: Kind; without: string } | undefined {
  const said = numbers(short);
  if (!said.length || !cited.length) return undefined;
  const all = plainUnits([question, ...cited.flatMap((p) => [p.title, p.text])].join("\n"));
  const near = [question, ...cited.flatMap((p) => [p.title, ...p.text.split("\n").filter((l) => /^For the whole table/.test(l) || numbers(l).some((n) => said.includes(n)))])].join("\n");
  for (const [word] of short.matchAll(new RegExp(`\\b${KIND}`, "gi"))) {
    const kind = kindOf(word);
    if (!SAYS[kind].test(all) && !MEANS[kind].test(plainUnits(near))) return { kind, without: short.replace(word, " ").replace(/\s+/g, " ").replace(/ ([,;.])/g, "$1").trim() };
  }
  return undefined;
}

/** What the answer gets wrong about a number, in words for the reader, or undefined. */
export function contradiction(question: string, short: string, others: string[], cited: Passage[]): string | undefined {
  const rows = rowsOf(cited);
  if (!rows.length) return undefined;
  const asked = askedKind(question);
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
      // The column says one thing and the condition another. Both are printed, so neither is wrong.
      if (best.some((r) => unclearIn(r)?.kinds.includes(kind))) continue;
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

type Cell = { name: string; value: string; numbers: string[] };
const cellsOf = (line: string): Cell[] => plainUnits(line).split("; ").map((part) => {
  const at = part.indexOf(": ");
  const value = at > 0 ? part.slice(at + 2) : part;
  return { name: at > 0 ? part.slice(0, at) : "", value, numbers: numbers(value) };
});
const above = (name: string) => name.slice(0, Math.max(0, name.lastIndexOf(" / ")));
const under = (name: string) => name.slice(above(name) ? name.lastIndexOf(" / ") + 3 : 0);
const isQuantity = (name: string) => /^[-+±]?\d/.test(name) || /=\s?[-+±]?\d/.test(name);
/** What has to be in the question to mean this column: the numbers of '±2.048 V' and '25 °C', else the words. */
const signs = (name: string) => (isQuantity(name) ? numbers(name) : terms(name));

/** A value from the right table but the wrong place: the column for ±0.512 V when ±2.048 V was asked, or the row for 475
 * samples per second when it was 860. It only counts when the right place is there too, and the answer does not give its value. */
export function misplaced(question: string, main: string, all: string[], cited: Passage[]): string | undefined {
  const words = new Set([...terms(question), ...numbers(question)]), given = new Set(numbers(question));
  const said = new Set(all.flatMap(numbers));
  // In 'VCC = 5 V / Max' the condition stands above, in 'FSR / ±2.048 V' below. The other part has to be the same for both columns.
  const isKind = (name: string) => above(name) !== "" && kindsOf(under(name)).length > 0;
  const condition = (name: string) => (isKind(name) ? above(name) : under(name));
  const shared = (name: string) => (isKind(name) ? kindsOf(name).join() : above(name));
  const asked = (name: string) => { const s = signs(condition(name)); return s.length > 0 && s.every((t) => words.has(t)); };
  const tables = cited.filter((p) => p.kind === "table" || /^[^\n:]{1,60}: .*; /m.test(p.text)).map((p) => p.text.split("\n").filter((l) => /: .*; /.test(l)).map(cellsOf));
  // 'Data rate / (SPS)' alone under its heading names the row. Several columns under one heading hold values.
  const isValue = (c: Cell, row: Cell[]) => kindsOf(c.name).length > 0 || isQuantity(under(c.name)) || (above(c.name) !== "" && row.filter((o) => above(o.name) === above(c.name)).length > 1);
  const free = (c: Cell) => c.numbers.length > 0 && !c.numbers.some((n) => said.has(n));

  for (const number of new Set(numbers(main))) {
    if (given.has(number)) continue;
    const places = tables.flatMap((rows) => rows.flatMap((row) => row.filter((c) => isValue(c, row) && c.numbers.includes(number)).map((cell) => ({ rows, row, cell }))));
    if (!places.length) continue;

    // Columns that share a heading, or are named after a quantity, give the same thing under different conditions.
    const columns = places.map(({ row, cell }) => {
      if (asked(cell.name) || (!above(cell.name) && !isQuantity(cell.name)) || / to /.test(cell.name)) return undefined;
      const right = row.filter((c) => c !== cell && isKind(c.name) === isKind(cell.name) && shared(c.name) === shared(cell.name) && isQuantity(condition(c.name)) === isQuantity(condition(cell.name)) && asked(c.name));
      return right.length === 1 && free(right[0]) ? { wrong: condition(cell.name), right: condition(right[0].name) } : undefined;
    });
    if (columns.every(Boolean)) return `The table gives ${number} under ${columns[0]!.wrong}, not under ${columns[0]!.right}.`;

    // Rows about the same thing that differ only in the numbers of their conditions.
    const lines = places.map(({ rows, row, cell }) => {
      const keys = (r: Cell[]) => r.filter((c) => !isValue(c, r) && !/^(units?|notes?|comments?|remarks?)\b/i.test(c.name));
      const numbersOf = (r: Cell[]) => new Set(keys(r).flatMap((c) => c.numbers));
      const plain = (r: Cell[]) => [...new Set(keys(r).flatMap((c) => terms(c.value.replace(/[-+±]?\d+(?:\.\d+)?/g, " "))))].sort().join(" ");
      const own = numbersOf(row);
      const wanted = (r: Set<string>) => [...given].filter((n) => r.has(n)).length;
      const right = rows.filter((r) => r !== row && plain(r) === plain(row) && wanted(numbersOf(r)) > wanted(own) && r.some((c) => c.name === cell.name && free(c)));
      if (!own.size || right.length !== 1) return undefined;
      const differs = (a: Set<string>, b: Set<string>) => [...a].filter((n) => !b.has(n)).join(" and ");
      return { wrong: differs(own, numbersOf(right[0])), right: differs(numbersOf(right[0]), own) };
    });
    if (lines.every((l) => l?.wrong && l.right)) return `The table gives ${number} in the row for ${lines[0]!.wrong}, not for ${lines[0]!.right}.`;
  }
  return undefined;
}

/** 10 k and 10,000 are the same value, and so are 0.5 mA and 500 µA. So only the digits are compared. */
const digits = (text: string) => numbers(text).map((n) => (/^0x|\^/.test(n) ? n : n.replace(".", "").replace(/^0+|0+$/g, "")));

/** A number that the short answer gives and the explanation does not, or undefined. One of the two is wrong then. */
export function mismatch(question: string, short: string, others: string[]): string | undefined {
  const explained = new Set(others.flatMap(digits));
  if (!explained.size) return undefined;
  const known = new Set([...explained, ...digits(question)]);
  return numbers(short).find((_, i) => !known.has(digits(short)[i]));
}

export const sameQuestion = (question: string) => normalize(question).replace(/\s+/g, " ").replace(/[?.! ]+$/, "").trim();
