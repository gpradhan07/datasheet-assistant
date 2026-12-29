import { expect, test } from "vitest";
import { followed, isFollowUp, readEarlier } from "@/lib/follow";

test.each([
  "And at 85 °C?", "at 85 °C?", "in sleep mode?", "What about the minimum?", "What is the maximum?", "and the package?", "Why?", "in µA?", "3.3 V?",
  "Is that guaranteed?", "What does that mean?", "How many of them are 5 V tolerant?", "What is the unit?", "How accurate is it?", "Is it the same for SPI?", "What is the current in this mode?", "or with I2C",
])("follows the question before it: %s", (q) => expect(isFollowUp(q)).toBe(true));

test.each([
  "What is the supply voltage range?", "Which interfaces does it have?", "I2C address", "What are the absolute maximum ratings?", "Does this chip support SPI?", "Which pins are 5 V tolerant?",
  "In which package does it come?", "At what voltage does the chip start?", "Is this sensor calibrated?", "Which pins have functions that support PWM?", "Can I use I2C and SPI at the same time?", "What is the maximum supply current?", "Operating temperature",
])("stands alone: %s", (q) => expect(isFollowUp(q)).toBe(false));

test("the chain goes back to the last question that stands alone", () => {
  const chat = ["I2C address", "Supply current?", "And the maximum?"].map((question) => ({ question, answer: "x" }));
  expect(followed("at 85 °C?", chat).map((e) => e.question)).toEqual(["Supply current?", "And the maximum?"]);
  expect(followed("What is the supply voltage range?", chat)).toEqual([]);
  expect(followed("at 85 °C?", [])).toEqual([]);
});

test("a chat from a browser is cleaned", () => {
  expect(readEarlier("x")).toEqual([]);
  expect(readEarlier([null, { question: 5 }, { question: " Why so? ", answer: 3 }, { question: "x".repeat(900), answer: "y".repeat(900) }]))
    .toEqual([{ question: "Why so?", answer: "" }, { question: "x".repeat(300), answer: "y".repeat(300) }]);
  expect(readEarlier(Array(50).fill({ question: "Why so?", answer: "" }))).toHaveLength(6);
});
