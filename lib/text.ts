/** Turns text into search terms. Used for both passages and questions, so they always match. */

const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

const STOPWORDS = new Set(
  ("a an and are as at be been by can could do does for from had has have how i if in into is it its me my of on or " +
    "should so than that the their then there these they this to was we what when where which while who why will with " +
    "would you your much many use used using give gives tell show put get").split(" "),
);

/** Datasheets shorten these words, people asking questions often do not. */
const SAME_WORD: Record<string, string> = {
  max: "maximum", min: "minimum", typ: "typical", nom: "nominal", temp: "temperature", freq: "frequency",
  temperatures: "temperature", currents: "current", volts: "v", volt: "v", supplies: "supply",
};

export function normalize(text: string): string {
  return text
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => String(SUPERSCRIPTS.indexOf(c)))
    .replace(/[−–—‐‑]/g, "-")
    .replace(/μ/g, "µ")
    .toLowerCase();
}

function stem(word: string): string {
  if (SAME_WORD[word]) return SAME_WORD[word];
  if (!/^[a-z]{4,}$/.test(word)) return word;
  if (word.endsWith("sses")) return word.slice(0, -2);
  if (word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.length > 6 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 5 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.endsWith("s") && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

export function terms(text: string): string[] {
  const out: string[] = [];
  for (const [token] of normalize(text).matchAll(/[a-zµωθψδ0-9]+(?:[_./][a-zµωθψδ0-9]+)*/g)) {
    const number = /^\d+(\.\d+)?$/.test(token);
    const parts = number ? [token] : token.split(/[_./]/);
    // Part and pin names count whole, joined and in pieces: vdd_io, vddio, vdd, io.
    if (parts.length > 1) out.push(token, parts.join(""));
    for (const part of parts) if (part && !STOPWORDS.has(part)) out.push(stem(part));
  }
  return out;
}

const GROUPS = /(?<![\d.,]|\d )\d{1,3}(?:(?:,\d{3})+|(?:[ \u00a0\u2009\u202f]\d{3})+)(?![\d]|,\d)/g;

/** 20,000 and 1 048 576 without the signs between the thousands. Two table cells next to each other, such as '600 160 ns',
 * look much the same and stay two numbers: a space only counts when a later group could not stand alone. */
export const joinThousands = (text: string) => text.replace(GROUPS, (found) => {
  const [first, ...rest] = found.split(/[^\d]/);
  const bits = rest.every((r) => /^[01]{3}$/.test(r) && r !== "000");
  const sure = found.includes(",") || /[\u00a0\u2009\u202f]/.test(found) || (first !== "0" && !bits && rest.some((r) => r.startsWith("0")));
  return sure ? [first, ...rest].join("") : found;
});

const POWER = /(\d)([⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g;

/** The numbers in a text, written one way: 0x60, 3.6, 20000. A power of ten is one number: 10^5, not 105. */
export function numbers(text: string): string[] {
  const powers = text.replace(POWER, (_, digit: string, power: string) => `${digit}^${power.replace("⁻", "-").replace("⁺", "")}`);
  const plain = joinThousands(normalize(powers)).replace(/\^\s?\(?([-+]?\d+)\)?/g, "^$1").replace(/(?<![a-z\d])(\d+(?:\.\d+)?)e([-+]?\d{1,2})(?![\da-z.])/g, "$1 10^$2");
  return [...plain.matchAll(/0x[0-9a-f]+|(\d+(?:\.\d+)?)(?:\^([-+]?\d+))?/g)].map(([n, base, power]) => {
    if (!base) return n;
    const short = base.includes(".") ? base.replace(/\.?0+$/, "") : base;
    return power ? `${short}^${Number(power)}` : short;
  });
}

const WORDS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen".split(" ");

/** Every number that a printed text can be said to give, also when its spaces can be read in two ways. */
export function printed(text: string): Set<string> {
  const all = [text, text.replace(/(\d)[ \u00a0\u2009\u202f](?=\d{3}(?!\d))/g, "$1"), text.replace(/(\d),(?=\d{3}(?!\d))/g, "$1 ")].flatMap(numbers);
  for (const n of [...all]) {
    const [base, power] = n.split("^");
    if (!power) continue;
    all.push(base); // '5.0²' can point to a note
    if (base === "10" && Number(power) > 0 && Number(power) <= 12) all.push(String(10 ** Number(power)));
  }
  for (const [, times, power] of normalize(text.replace(POWER, "$1^$2")).matchAll(/(\d+(?:\.\d+)?)\s?[x×*·]\s?10\^(\d{1,2})/g)) all.push(String(Math.round(Number(times) * 10 ** Number(power))));
  for (const [word] of normalize(text).matchAll(/[a-z]+/g)) if (WORDS.includes(word)) all.push(String(WORDS.indexOf(word)));
  return new Set(all);
}

/** A number whose minus sign was lost or made up, as it stands in the answer, or undefined. */
export function wrongSign(said: string, source: string): string | undefined {
  const [answer, text] = [said, source].map((t) => joinThousands(normalize(t)));
  const same = (n: string) => numbers(n)[0];
  const minus = new Set([...text.matchAll(/(?:-|±|\+\/-|minus)\s?(\d+(?:\.\d+)?)/g)].map(([, n]) => same(n)));
  const plus = new Set([...text.matchAll(/(?<![\d.])(?<!(?:^|[^\w.)])-\s?)(\d+(?:\.\d+)?)/g)].map(([, n]) => same(n)));
  for (const [found, n] of answer.matchAll(/(?<![\w.)])-(\d+(?:\.\d+)?)/g)) if (!minus.has(same(n)) && plus.has(same(n))) return found;
  if (/below|under zero|minus/.test(answer)) return undefined;
  // In other units a value without its sign is common: a P-channel transistor is a '50 V' part.
  for (const [found, n] of answer.matchAll(/(?<![-±\d.]\s?)(?<!\d)(\d+(?:\.\d+)?)\s?°\s?c\b/g)) if (minus.has(same(n)) && !plus.has(same(n))) return found.replace(/c$/, "C");
  return undefined;
}

/** People ask in everyday words, datasheets answer in their own. Extra words to look for, by what the question says. */
const ALSO: [RegExp, string][] = [
  [/\b(lowest|smallest|least|at least|slowest|shortest)\b/, "min"],
  [/\b(highest|largest|biggest|most|at most|fastest|longest|up to)\b/, "max"],
  [/\b(accurate|precise|precision|error)\b/, "accuracy tolerance"],
  [/\b(draws?|consumes?|consumption|uses?)\b/, "current consumption supply"],
  [/\bhow much .*\bcurrent\b/, "ma µa na"],
  [/\bhow (much|big|large) .*\b(memory|flash|s?ram|storage|rom)\b/, "kb kbytes mb"],
  [/\bhow (long|quickly|soon)\b/, "time ms µs"],
  [/\bhow (fast|quick)\b|\b(speed|fastest)\b/, "frequency clock mhz speed"],
  [/\bfrequency\b/, "clock mhz khz"],
  [/\bhow (big|large|small)\b|\bsize\b/, "dimensions mm"],
  [/\b(erase|write|program) cycles\b|\bwear\b/, "endurance kcycles"],
  [/\b(keeps?|holds?|retains?) (its |the )?data\b/, "retention years"],
  [/\bpower[- ]?up\b|\b(turn|switch|power)(ed)? on\b|\bboot\b/, "start-up startup"],
  [/\bsamples? per second\b|\bsampl(e|ing) rate\b/, "msps ksps conversion rate"],
  [/\bstatic\b|\bdischarge\b/, "esd hbm"],
  [/\b(run|runs|work|works|running) (from|at|in|on)\b/, "operating"],
  [/\bsoldering\b/, "reflow"],
  [/\bshorted\b/, "short circuit"],
  [/\banalog\b/, "analogue adc"],
  [/\bheat\b|\boverheat/, "thermal temperature"],
];

/** Search terms for a question, with how much each one counts. Added words count less than the person's own. */
export function questionTerms(question: string): Map<string, number> {
  const weights = new Map(terms(question).map((t) => [t, 1]));
  const plain = normalize(question);
  for (const [said, also] of ALSO) {
    if (said.test(plain)) for (const t of terms(also)) if (!weights.has(t)) weights.set(t, 0.5);
  }
  return weights;
}
