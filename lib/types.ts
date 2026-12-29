export type Datasheet = {
  id: string;
  part: string;
  maker: string;
  title: string;
  revision: string;
  url: string;
  /** Such as LQFP-64. Used to draw the chip. */
  package: string;
  pages: number;
};

export type Table = { columns: string[]; rows: string[][] };

export type Passage = {
  id: string;
  page: number;
  kind: "text" | "table";
  title: string;
  text: string;
  table: Table | null;
};

export type Value = { label: string; value: string };

export type AskResult = {
  /** answered: written answer. not_found: not in the datasheet. passages: no LLM available, so only search results. */
  status: "answered" | "not_found" | "passages";
  answer: string;
  /** The answer in a few words, shown large. */
  short?: string;
  /** One line for each value, when the answer has several. */
  values?: Value[];
  /** Cited passages for an answer, best matches otherwise. */
  sources: Passage[];
  /** Why there is no written answer, or what the reader should double-check. */
  notice?: string;
  model?: string;
  /** The answer contradicts its own source, such as a minimum given as the maximum. The notice says how. */
  unsure?: true;
  /** For a PDF that was still being read: how many pages were read when it was answered. */
  early?: { page: number; pages: number };
  /** The earlier questions a short one leans on, oldest first. */
  follows?: string[];
};

/** A chip that can be added by name. */
export type Part = { name: string; package: string; description: string; url: string };

/** What was found when a new PDF was checked. */
export type Check = {
  /** It looks like a datasheet. */
  ok: boolean;
  /** A short product brief, which leaves out most of the values. */
  brief: boolean;
  pages: number;
  /** What datasheets contain, and the page where this one has it. */
  found: { name: string; page: number }[];
};

/** A datasheet that is being added. */
export type Job = {
  id: string;
  part: string;
  maker: string;
  package: string;
  /** doubtful: the PDF does not look like a datasheet, and the user has to say if it should be used. */
  step: "finding" | "checking" | "doubtful" | "waiting" | "reading" | "saving" | "ready" | "failed";
  page: number;
  pages: number;
  check?: Check;
  /** The chip is in the parts list, so its full datasheet can be found by name. */
  full?: string;
  /** Why it failed, and what to do. */
  problem?: string;
  /** Where the maker keeps the PDF, when the app could not download it. */
  link?: string;
};
