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
    .replace(/[−–—]/g, "-")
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

/** The numbers in a text, written one way: 0x60, 3.6, 20000. */
export function numbers(text: string): string[] {
  const plain = normalize(text).replace(/(\d)[ ,](?=\d{3}\b)/g, "$1");
  return [...plain.matchAll(/0x[0-9a-f]+|\d+(?:\.\d+)?/g)].map(([n]) => (n.includes(".") ? n.replace(/\.?0+$/, "") : n));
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
