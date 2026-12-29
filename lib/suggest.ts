/** Questions to click, made from what this PDF really contains. No AI is involved, so nothing leaves the computer. */

import type { Passage } from "./types";

type Source = Pick<Passage, "title" | "text" | "table">;

const VALUE = /^(min|typ|nom|max|value)/i;
const NAME = /param|rating|characteristic|description|metric|specification/i;
/** VIN, IO, TJ: signs that stand next to a name. */
const SIGN = /^[VIRCTPQf][A-Z][A-Za-z]{0,4}$/;
/** Words of the parameters people look up most. */
const COMMON = /current|voltage|accuracy|resolution|range|frequency|sensitivity|gain|resistance|power|capacitance|bandwidth|noise|speed|efficiency|delay|temperature|time/i;

/** The subject has to stand at the end of the name. 'Power consumption' is a value, a 'power method' is not. */
const ENDS = /(current|voltage|accuracy|resolution|range|frequency|sensitivity|gain|resistance|power|capacitance|bandwidth|noise|speed|efficiency|delay|temperature|time)s?( (range|offset|drift|coefficient|stability|tolerance|constant|consumption|dissipation|ratio|error|density|product|rejection|regulation|limit|threshold))?$/i;
/** A value has the unit of its kind. So 'High frequency: 1 sample/second' is no frequency, and 'vibration resistance: 20 g' no resistance. */
const UNITS: [name: RegExp, unit: RegExp][] = [
  [/frequency$|bandwidth$/i, /hz\b/i], [/voltage$/i, /\b[mkµμ]?V|VDD|VCC/], [/current$/i, /\d\s?[mnpµμk]?A|\b[mnpµμk]?A\b/], [/temperature$/i, /°|℃|\bK\b|\bC\b/],
  [/resistance$/i, /[Ωω]|ohm|\/\s?W\b/i], [/capacitance$/i, /[mnpµμ]?F\b/], [/power$|consumption$|dissipation$/i, /W\b|A\b|dBm/], [/time$|delay$/i, /\b[mnpµμ]?s\b|\d\s?[mnpµμ]?s\b|sec|min|hour|\bh\b|cycle/i],
];
const fits = (name: string, line: string) => UNITS.every(([kind, unit]) => !kind.test(name) || unit.test(line));

/** A processor: people ask about its memory and its clock first. */
const PROCESSOR = /cortex|risc-v|xtensa|\bmcu\b|\bsoc\b/i;

/** A question, and the text that proves this PDF can answer it. The more special a subject is, the earlier it stands. */
const SUBJECTS: [question: string, proof: RegExp][] = [
  ["Which wireless standards does it support?", /\b(bluetooth|wi-?fi|zigbee|802\.\d+|lora)\b/i],
  ["What is the I²C address?", /(slave|device|i.?c)[^.]{0,40}address[^.]{0,80}(0x[0-9a-f]{2}\b|\b[01]{6,7}[01x]?b?\b)/i],
  ["How much flash memory does it have?", /\d+\s?[km]i?b(ytes?)?\s+(of\s+)?(embedded |on-chip |internal )?flash/i],
  ["How much RAM does it have?", /\d+\s?[km]i?b(ytes?)?\s+(of\s+)?(\S+ )?s?ram\b/i],
  ["What is the maximum clock frequency?", /(clock|cpu|core|processor)[^.]{0,60}\d\s?mhz/i],
  ["How many GPIO pins does it have?", /\b\d+\s+(x\s+)?(gpios?\b|general[- ]purpose i)/i],
  ["Which interfaces does it have?", /\b(SPI|I[²2]C|UART|USART|USB|CAN)\b[^.]{0,60}\b(SPI|I[²2]C|UART|USART|USB|CAN)\b/],
  ["What is the output voltage range?", /output voltage range|output voltages? (from|between)/i],
  ["What are its main applications?", /^\W*(\d\s+)?(typical |target )?applications\b/im],
  ["What is the supply voltage range?", /(supply|input) voltage[^.]{0,60}\d\s?v\b|\d\s?v\s+to\s+\d[\d.]*\s?v\b/i],
  ["What is the operating temperature range?", /operating[^.]{0,40}temperature[^.]{0,80}\d\s?°?\s?c\b/i],
  ["Which packages does it come in?", /\b(qf[np]|soic|bga|lga|sot|dfn|csp|tssop|dip)-?\d*\b/i],
];

/** For a finished product, such as a camera or a meter. Its datasheet has few tables with minimum and maximum. */
const PRODUCT: typeof SUBJECTS = [
  ["What is the maximum power consumption?", /max(imum|\.)?\s+power\s+consumption[^.\n]{0,60}\d|power\s+consumption[^\n]{0,40}max[^\n]{0,20}\d/i],
  ["What is the measuring range?", /measur(ing|ement)\s+range[^.]{0,60}\d/i],
  ["How accurate is it?", /^\W*([a-z]+\s)?accuracy\b[^\n]{0,60}(±|\d\s?%)/im],
  ["How much does it weigh?", /\bweight\b[^.]{0,60}\d[\d.,]*\s?(g|kg|lbs?|oz)\b/i],
  ["What is the operating temperature range?", /operating[^.]{0,40}temperature[^.]{0,80}\d\s?°?\s?c\b|operating conditions\s+temperature[^.]{0,20}\d/i],
  ["How long does the battery last?", /battery life[^.]{0,60}\d+\s?(h|hours|hrs)\b/i],
  ["What is the IP rating?", /\bIP\s?[2-6]\d\b/],
  ["What are the dimensions?", /(dimensions?|size)[^.]{0,80}\d[\d.,]*\s?(mm|cm|in|")?\s?[x×*]\s?\d/i],
  ["How long is the warranty?", /\d+[- ]years?[^.]{0,20}warranty|warranty[^.]{0,30}\d+[- ]years?/i],
];
/** When there is little else. */
const FEATURES: (typeof SUBJECTS)[number] = ["What are its main features?", /\bfeatures\b/i];

/** 'Operating quiescent current(¹)' can be asked about. 'VIH' and 'see note 3' can not. */
function askable(cell: string): string | null {
  const name = cell.replace(/\([^)]*\)|[⁰¹²³⁴⁵⁶⁷⁸⁹⁽⁾]/g, " ").replace(/[,;:].*$/, "").replace(/\s+/g, " ").trim();
  let words = name.split(" ");
  // 'VS supply voltage' and 'Supply voltage VIN' both ask for the supply voltage.
  if (words.length > 2) words = words.filter((w, i) => !(SIGN.test(w) && (i === 0 || i === words.length - 1)));
  if (words.length < 2 || words.length > 6 || name.length > 48 || !COMMON.test(name)) return null;
  if (!ENDS.test(words.join(" ")) || /^((ac|dc|test|medium|max|min) \w+|(high|low) .*|center frequency)$/i.test(words.join(" "))) return null;
  // Only plain words, and at most one name such as VOS or I/O.
  if (!words.every((w) => /^[A-Za-z][A-Za-z/-]*\d?$/.test(w)) || words.filter((w) => /[A-Z/].*[A-Z\d]/.test(w)).length > 1) return null;
  if (/\b(of|to|in|at|for|and|or|with|from|the|vs|per|by|on|into|under)$/i.test(name) || /\b(note|see|table|figure|section|reserved|register|bit|vs|versus|pin|pins)\b/i.test(name)) return null;
  return words.map((w) => (/^[A-Z][a-z]+(-[A-Z]?[a-z]+)*$/.test(w) ? w.toLowerCase() : w)).join(" ");
}

/** Tables with their real column names. Some have one title over all columns, and the names in the first row. */
function* tables(passages: Source[]) {
  let title = "", names: string[] = [];
  for (const [at, passage] of passages.entries()) {
    if (!passage.table) continue;
    const { columns, rows } = passage.table;
    if (columns.length < 3 || new Set(columns).size > 1) { yield { title: passage.title, columns, rows, at }; continue; }
    // A long table goes on in the next passage, without the row of names.
    const own = rows[0]?.some((c) => NAME.test(c)) && !rows[0].some((c) => /^\W*\d/.test(c));
    if (own) [title, names] = [columns[0], rows[0]];
    if (own || (title === columns[0] && names.length === columns.length)) yield { title: columns[0], columns: names, rows: own ? rows.slice(1) : rows, at };
  }
}

/** The parameters this PDF gives a number for, best first. */
function parameters(passages: Source[]): string[] {
  const found = new Map<string, { score: number; table: string }>();
  for (const { title, columns, rows, at } of tables(passages)) {
    const named = columns.findIndex((c) => NAME.test(c));
    let values = columns.flatMap((c, i) => (VALUE.test(c.trim()) ? [i] : []));
    // One column for each version of the chip.
    if (!values.length && named >= 0 && (columns.some((c) => /^units?$/i.test(c.trim())) || /specification/i.test(title))) values = columns.flatMap((_, i) => (i === named ? [] : [i]));
    if (!values.length || /register|address map|ordering|revision/i.test(title)) continue;
    for (const row of rows) {
      if (!values.some((i) => /\d/.test(row[i] ?? "")) || new Set(row).size < 3) continue;
      const cells = named >= 0 ? [row[named]] : row.filter((_, i) => !values.includes(i));
      const name = cells.map((c) => askable(c ?? "")).find(Boolean);
      if (!name || found.has(name) || !fits(name, [title, ...columns, ...row].join(" "))) continue;
      // The electrical characteristics say the most about a chip. Limits and soldering say little.
      const score = (/electrical|characteristic|specification|parameter/i.test(title) ? 2 : 0) - (/maximum rating|thermal|solder|package|esd/i.test(title) ? 2 : 0)
        - (/storage|lead|solder|human body|esd|electrostatic/i.test(name) ? 3 : 0) - name.split(" ").length * 0.2 - at / passages.length;
      found.set(name, { score, table: title });
    }
  }
  // Simple parts have lines such as 'Capacitance range: 1 pF to 56 nF'.
  for (const [at, { text }] of passages.entries()) {
    for (const [line, cell] of text.matchAll(/^([A-Z][A-Za-z ()-]{6,48}):\s*[-±≤<+]?\s?\d.*/gm)) {
      const name = askable(cell);
      if (name && !found.has(name) && fits(name, line.slice(cell.length))) found.set(name, { score: -1 - at / passages.length, table: name });
    }
  }
  // One from each table first, so the questions differ.
  const sorted = [...found].sort((a, b) => b[1].score - a[1].score);
  const seen = new Set<string>();
  const first = sorted.filter(([, { table }]) => !seen.has(table) && seen.add(table));
  return [...first, ...sorted.filter((s) => !first.includes(s))].map(([name]) => name);
}

const last = (text: string) => text.toLowerCase().match(/[a-z]+(?=\W*$)/)?.[0] ?? "";

export function suggestions(passages: Source[], count = 4): string[] {
  // A camera has a processor inside too, but no pins to program.
  const processor = passages.slice(0, 6).some((p) => PROCESSOR.test(p.text)) && passages.some((p) => /\bGPIOs?\b|general[- ]purpose i/i.test(p.text));
  const product = !processor && !passages.some((p) => p.table && p.table.columns.filter((c) => VALUE.test(c.trim())).length > 1);
  const known = product ? [...SUBJECTS.slice(0, 1), ...PRODUCT, ...SUBJECTS.slice(1).filter(([q]) => !PRODUCT.some(([same]) => same === q))] : SUBJECTS;
  const provable = ([question, proof]: (typeof SUBJECTS)[number]) => {
    if (processor && question.includes("address")) return false; // it talks to many addresses, and has none itself
    const proofs = passages.filter((p) => proof.test(p.text)).length;
    // A power chip that is 'good for Bluetooth headsets' has no radio.
    return question.includes("wireless") ? proofs > passages.length * 0.03 : proofs > 0;
  };
  const subjects = known.filter(provable).map(([question]) => question);
  const names: string[] = [];
  for (const name of parameters(passages)) {
    // Not two about the same thing, such as input offset voltage and output offset voltage.
    if (subjects.some((s) => (/consumption/.test(s) && /consumption/i.test(name)) || (/accurate/.test(s) && /accuracy/i.test(name))) || (/temperature/i.test(name) && subjects.some((s) => /temperature/.test(s)))) continue;
    const kind = (n: string) => n.split(" ").slice(-2).join(" ");
    if (names.some((n) => kind(n) === kind(name) || last(n) === last(name)) || subjects.some((s) => s.toLowerCase().includes(name.toLowerCase()))) continue;
    names.push(name);
  }
  const asked = names.map((n) => (/[^s]s$/.test(n) ? `What are the ${n}?` : `What is the ${n}?`));
  const wanted = processor || product ? 1 : Math.ceil(count / 2);
  const named = asked.slice(0, Math.max(wanted, count - subjects.length));
  const picked = processor ? [...subjects.slice(0, count - named.length), ...named] : [...named, ...subjects].slice(0, count);
  if (picked.length < count && provable(FEATURES)) picked.push(FEATURES[0]);
  return picked.length ? picked : ["What is it used for?"];
}
