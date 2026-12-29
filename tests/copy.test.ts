import { expect, test } from "vitest";
import { answerText } from "@/lib/copy";
import type { Passage } from "@/lib/types";

const passage = (page: number): Passage => ({ id: String(page), page, kind: "text", title: "", text: "", table: null });
const sheet = { part: "LSM6DSL", maker: "STMicroelectronics", revision: "" };

test("a copied answer carries its values and its pages, each page once", () => {
  const text = answerText("What is the supply voltage?", {
    status: "answered", short: "1.71 V to 3.6 V", answer: "It runs from 1.71 V to 3.6 V.",
    values: [{ label: "Min.", value: "1.71 V" }, { label: "Max.", value: "3.6 V" }], sources: [passage(24), passage(24), passage(1)],
  }, sheet);
  expect(text).toBe("What is the supply voltage?\n\n1.71 V to 3.6 V\nIt runs from 1.71 V to 3.6 V.\n\nMin.: 1.71 V\nMax.: 3.6 V\n\nSource: LSM6DSL datasheet, STMicroelectronics, pages 24, 1");
});

test("a warning about an unchecked number is copied too", () => {
  const text = answerText("Q?", { status: "answered", answer: "9 V.", sources: [passage(3)], notice: "Check this one: 9 is not printed in the cited text." }, sheet);
  expect(text).toContain("Check this one");
  expect(text).toMatch(/page 3$/);
});
