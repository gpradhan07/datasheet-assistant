import type { AskResult, Datasheet } from "./types";

/** A follow-up such as "and at 85 °C?" says little by itself, so what it is about comes with it. */
export const fullQuestion = (question: string, { follows }: AskResult) => (follows ? `${question} (about: ${follows[0]})` : question);

/** An answer as plain text, with the place it comes from, ready to paste. */
export function answerText(question: string, result: AskResult, sheet: Pick<Datasheet, "part" | "maker" | "revision">): string {
  const pages = [...new Set(result.sources.map((s) => s.page))];
  const document = [`${sheet.part} datasheet`, sheet.maker, sheet.revision].filter(Boolean).join(", ");
  return [
    fullQuestion(question, result),
    [result.short, result.answer].filter(Boolean).join("\n"),
    result.values?.map((v) => `${v.label}: ${v.value}`).join("\n"),
    result.notice,
    `Source: ${document}, page${pages.length > 1 ? "s" : ""} ${pages.join(", ")}`,
  ].filter(Boolean).join("\n\n");
}
