/** Finds out if a question only makes sense after the one before it, such as "and at 85 °C?".
 * Rules do this, not a model, so it costs no time and no free requests. */

import { normalize, terms } from "./text";

/** An earlier question in the chat, with its answer in short. */
export type Earlier = { question: string; answer: string };

const MOST = 6;

/** Words that say which value is meant, but not of what. */
const WHICH = new Set(terms("maximum minimum typical nominal average absolute lowest highest lower higher value values unit units limit limits range exact exactly page number mean means meaning else more less detail details explain example condition conditions guaranteed normal happens reason both other others only still really sure correct v mv kv a ma µa ua na w mw µw uw hz khz mhz ghz s ms µs us ns c °c k ω kω mω ohm kb mb kbytes bit bits percent degrees celsius"));

const THE_CHIP = "(chip|part|device|sensor|ic|component|datasheet|board|module|microcontroller|mcu|controller|product|pdf|document|regulator|amplifier|converter)";
const JOINED = /^(and|or|but|also|plus|what about|how about|what else|why not)\b/;
const POINTS_BACK = [
  new RegExp(`\\b(is|are|was|were|do|does|did|can|could|for|at|in|with|without|of|about|on|to|from|by|like|than|after|before|during|why|if|explain|using|change|set) (that|those|these)\\b(?! ${THE_CHIP}s?\\b)`),
  /\b(this|that) (mode|value|pin|voltage|current|temperature|range|register|limit|setting|case|condition|number|frequency|feature|state|interface|address|function|rating|one|figure|speed|time)s?\b/,
  /\bthe same\b(?! (time|bus|pins?|package|board|line)\b)/,
  /\b(they|them)\b/,
  /\b(is|was) it$/,
];
const BEGINS_WITH_CONDITION = /^(at|in|with|for|without|during|below|above|over|under|from|on|per|between|when|if|while|until|after|before)\b/;
const ASKS = /\b(what|which|how|where|who|is|are|does|do|can|could|will|should|has|have)\b/;

export function isFollowUp(question: string): boolean {
  const plain = normalize(question).replace(/\s+/g, " ").replace(/[?.! ]+$/, "").trim();
  if (JOINED.test(plain) || POINTS_BACK.some((rule) => rule.test(plain))) return true;
  if (BEGINS_WITH_CONDITION.test(plain) && !ASKS.test(plain) && plain.split(" ").length <= 8) return true;
  // Nothing is left that says what the question is about: "What is the maximum?", "in µA?", "why?"
  return terms(plain).every((t) => WHICH.has(t) || /^\d/.test(t));
}

/** The earlier questions this one needs, oldest first: back to the last one that stands alone. */
export function followed(question: string, before: Earlier[]): Earlier[] {
  const needed: Earlier[] = [];
  for (let i = before.length - 1, now = question; i >= 0 && needed.length < MOST && isFollowUp(now); i--) {
    needed.unshift(before[i]);
    now = before[i].question;
  }
  return needed;
}

/** What a browser sends is not trusted. */
export function readEarlier(value: unknown): Earlier[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-MOST).flatMap((e) => {
    const { question, answer } = (e ?? {}) as Record<string, unknown>;
    if (typeof question !== "string" || question.trim().length < 3) return [];
    return [{ question: question.trim().slice(0, 300), answer: typeof answer === "string" ? answer.trim().slice(0, 300) : "" }];
  });
}
