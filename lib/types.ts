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
  /** The answer did not pass a check: it contradicts its own source, or gives a number that is not printed there. The
   * notice says how. Such an answer is not shown. The reader gets the passages instead. */
  unsure?: true;
  /** The reason is an error, so the answer must not be shown. */
  refused?: true;
  /** The datasheet itself can be read in two ways. The notice gives both. */
  unclear?: true;
  /** Where the time went. */
  timing?: Timing;
  /** For a PDF that was still being read: how many pages were read when it was answered. */
  early?: { page: number; pages: number };
  /** The earlier questions a short one leans on, oldest first. */
  follows?: string[];
};

/** One request to a model. Tokens are missing when it did not finish. */
export type Call = { model: string; start: number; ms?: number; outcome: "answered" | "not_found" | "refused" | "busy" | "failed" | "unfinished"; input?: number; output?: number; thought?: number };

/** Milliseconds for each step of an answer, without any text from it. */
export type Timing = {
  /** Checking the daily limits. */
  limits?: number;
  /** Finding the passages, in the browser or on the server. */
  search?: number;
  /** Putting the passages into words for the model. */
  prepare?: number;
  /** From the first request to a model until an answer was chosen, with all further tries. */
  model?: number;
  /** Checking the replies. */
  check?: number;
  total: number;
  /** For a PDF in the browser: until the reply was back. */
  request?: number;
  /** For a PDF that is still being read: the wait for its pages. */
  reading?: number;
  calls: Call[];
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
