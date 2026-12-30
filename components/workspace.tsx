"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { readChat, saveChat, type Entry } from "@/lib/chat";
import { UNREACHABLE } from "@/lib/client";
import { answerText, fullQuestion } from "@/lib/copy";
import type { Step } from "@/lib/ask-mine";
import type { Earlier } from "@/lib/follow";
import type { Progress } from "@/lib/read-pdf";
import type { AskResult, Datasheet } from "@/lib/types";
import { Asked } from "./asked";
import { BestMatch } from "./best-match";
import { CopyButton } from "./copy-button";
import { DeleteButton } from "./delete-button";
import { Divider, NORMAL } from "./divider";
import { PdfView, type Target } from "./pdf-view";
import { PrivateSwitch } from "./private-switch";
import { Rate } from "./rate";
import { byPage, markedTexts, Source } from "./source";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** With what it follows, so "and at 85 °C?" still finds the right line. */
const wordsOf = ({ question, result }: Entry) => [...(result?.follows ?? []), question].join(" ");

/** A PDF that is only in this browser: where it is, and what can be done with it. */
export type Own = { url: string; ask: (question: string, before: Earlier[], signal: AbortSignal, tell: (step: Step) => void) => Promise<AskResult>; mark: (on: boolean) => Promise<void>; remove: () => Promise<void> };

/** The PDF on the left, questions on the right. An answer moves the PDF to the place it came from. */
export function Workspace({ sheet, questions, pdf, writesAnswers, backup, canDelete, canMark, isPrivate, seesRatings, own, reading = null }: { sheet: Datasheet; questions: string[]; pdf: string | null; own?: Own; reading?: Progress | null; writesAnswers: boolean; backup: boolean; canDelete: boolean; canMark: boolean; isPrivate: boolean; seesRatings: boolean }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [ready, setReady] = useState(false); // the saved chat has been read
  const [cleared, setCleared] = useState<Entry[]>([]); // the chat before "New chat", for Undo
  const [locked, setLocked] = useState(isPrivate);
  const [question, setQuestion] = useState("");
  const [shown, setShown] = useState<{ entry: number; open: number } | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [side, setSide] = useState<"pdf" | "ask">("ask"); // on a phone, one at a time
  const [split, setSplit] = useState(NORMAL);
  const openPdf = () => { if (split.cards) setSplit({ ...split, cards: false }); };
  const last = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLDivElement>(null);
  const middle = useRef(0); // where the question box stood before the first question
  const request = useRef<AbortController>(null);
  const [step, setStep] = useState<Step>("first"); // for a question about a PDF that is still being read
  const [below, setBelow] = useState(false); // there is more under the part of the chat that shows
  const busy = entries.some((e) => !e.result && !e.problem);

  // The chat from an earlier visit is put back before the page is drawn, and the PDF opens where it was left.
  useLayoutEffect(() => bringBack(readChat(sheet.id)), [sheet.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ready) saveChat(sheet.id, entries); }, [ready, entries, sheet.id]);

  function bringBack(saved: Entry[]) {
    setEntries(saved);
    setReady(true);
    setCleared([]);
    if (saved.length) show(saved.at(-1)!, 0);
  }
  function startOver() {
    setCleared(entries.filter((e) => e.result).map((e, id) => ({ ...e, id, old: true })));
    setEntries([]);
    setShown(null);
    input.current?.focus();
  }

  // A new question goes to the top of the list, so its answer has room below it.
  useEffect(() => {
    if (last.current) thread.current?.scrollTo({ top: last.current.offsetTop - 24, behavior: calm() || entries.at(-1)?.old ? "auto" : "smooth" });
  }, [entries.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // With the first question, the question box glides from the middle to the bottom.
  useLayoutEffect(() => {
    if (entries.length !== 1 || entries[0].old || !composer.current || calm()) return;
    const way = middle.current - composer.current.getBoundingClientRect().top;
    composer.current.animate([{ transform: `translateY(${way}px)` }, { transform: "none" }], { duration: 450, easing: "cubic-bezier(.2, .7, .2, 1)" });
  }, [entries.length]);

  const look = () => { const t = thread.current; if (t) setBelow(t.scrollHeight - t.scrollTop - t.clientHeight > 60); };
  useEffect(look, [entries]);

  function show(entry: Entry, open: number) {
    const passages = byPage(entry.result?.sources ?? [])[open];
    if (!passages) return;
    setShown({ entry: entry.id, open });
    setTarget({ page: passages[0].page, texts: markedTexts(passages, entry.result!, wordsOf(entry)) });
  }

  /** With an entry, its question was edited: the new answer takes the place of the old one. */
  async function send(text: string, edited?: Entry) {
    const asked = text.trim();
    if (asked.length < 3 || busy) return;
    const entry: Entry = { id: edited?.id ?? entries.length, question: asked };
    middle.current = composer.current?.getBoundingClientRect().top ?? 0;
    request.current = new AbortController();
    const { signal } = request.current;
    // Only the server decides if this question leans on the ones before it.
    const before = entries.filter((e) => e.id < entry.id && e.result).slice(-6).map((e) => ({ question: e.question, answer: e.result!.short || e.result!.answer }));
    if (edited) {
      setEntries((all) => all.map((e) => (e.id === entry.id ? entry : e)));
      if (shown?.entry === entry.id) setShown(null);
    } else {
      setEntries((all) => [...all, entry]);
      setQuestion("");
      setCleared([]);
    }
    const finish = (more: Partial<Entry>) => setEntries((all) => all.map((e) => (e.id === entry.id ? { ...e, ...more } : e)));
    try {
      if (own) {
        const result = await own.ask(asked, before, signal, setStep);
        finish({ result });
        return show({ ...entry, result }, 0);
      }
      const response = await fetch("/api/ask", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ datasheet: sheet.id, question: asked, before }),
      });
      const data = await response.json();
      if (!response.ok) return finish({ problem: data.error });
      finish({ result: data });
      show({ ...entry, result: data }, 0);
    } catch (error) {
      const said = error instanceof Error && !(error instanceof TypeError || error instanceof SyntaxError) ? error.message : "";
      finish({ problem: signal.aborted ? "You stopped this answer." : (own && said) || UNREACHABLE });
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(question);
  };

  const source = shown && entries[shown.entry]?.result ? { ...entries[shown.entry], pages: byPage(entries[shown.entry].result!.sources) } : null;

  return (
    <div className="work" data-side={side} data-cards={split.cards || undefined} style={{ "--split": split.split } as CSSProperties}>
      <header className="bar">
        <Link href="/" aria-label="New PDF"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4.5L6.5 10l5.5 5.5" /></svg><span>New PDF</span></Link>
        <h1>{sheet.part}</h1>
        <p>{[sheet.maker, sheet.revision].filter(Boolean).join(", ")}</p>
        {sheet.url && <a href={sheet.url} target="_blank" rel="noreferrer">{own ? "Original PDF" : "Maker’s PDF"}</a>}
        {canMark && <PrivateSwitch id={sheet.id} part={sheet.part} on={locked} onChange={setLocked} mark={own?.mark} />}
        {entries.length > 0 && <button type="button" className="new" aria-label="New chat" title="New chat" disabled={busy} onClick={startOver}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5H5A1.5 1.5 0 0 0 3.5 6v9A1.5 1.5 0 0 0 5 16.5h9a1.5 1.5 0 0 0 1.5-1.5v-5M8 12l.5-2.5 6-6 2 2-6 6z" /></svg><span>New chat</span></button>}
        {!entries.length && cleared.length > 0 && <button type="button" className="new" onClick={() => bringBack(cleared)}>Undo new chat</button>}
        {canDelete && <DeleteButton sheet={sheet} remove={own?.remove} />}
        <div className="switch" role="group" aria-label="Show">
          <button type="button" aria-pressed={side === "pdf"} onClick={() => setSide("pdf")}>PDF</button>
          <button type="button" aria-pressed={side === "ask"} onClick={() => setSide("ask")}>Questions</button>
        </div>
      </header>

      <div className="left">
        {pdf && <PdfView url={pdf} target={target} cards={split.cards} onOpen={openPdf} />}
        {!pdf && (source
          ? <Source pages={source.pages} open={shown!.open} onOpen={(n) => show(source, n)} sheet={sheet} result={source.result!} question={wordsOf(source)} />
          : <p className="wait">The text behind each answer appears here.</p>)}
      </div>

      <Divider value={split} onChange={setSplit} hasCards={Boolean(pdf)} />

      <section className="talk" data-empty={!entries.length || undefined} aria-label="Questions">
        <div className="thread" ref={thread} onScroll={look} aria-live="polite" aria-busy={busy}>
          {!entries.length && <h2 className="hello">What do you want to know about the {sheet.part}?</h2>}
          {entries.map((entry, i) => (
            <article key={entry.id} data-old={entry.old} ref={i === entries.length - 1 ? last : undefined}>
              <Asked question={entry.question} busy={busy} onAsk={(text) => void send(text, entry)} />
              {entry.result?.follows && <p className="follows">About: {entry.result.follows[0]}</p>}
              {!entry.result && !entry.problem && <p className="reading rise"><i /><i /><i />{reading ? (step === "first" ? "Reading the pages that fit your question first" : `${step === "rest" ? "Not in those pages. Reading the rest" : "Reading all pages first"}: page ${reading.page} of ${reading.pages}`) : <Searching pages={sheet.pages} />}</p>}
              {entry.problem && <p className="problem" role="alert">{entry.problem}</p>}
              {entry.result && <Answer entry={entry} sheet={sheet} seesRatings={seesRatings} rates={!own} open={shown?.entry === entry.id ? shown.open : -1} onOpen={(n) => { show(entry, n); setSide("pdf"); openPdf(); }} />}
            </article>
          ))}
        </div>
        <div className="composer" ref={composer}>
          {below && <button type="button" className="down" aria-label="Go to the latest answer" onClick={() => thread.current?.scrollTo({ top: thread.current.scrollHeight, behavior: calm() ? "auto" : "smooth" })}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v11.5M5 10.5l5 5 5-5" /></svg></button>}
          <form onSubmit={submit}>
            <label htmlFor="question">Ask about the {sheet.part}</label>
            <input id="question" ref={input} value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={300} autoComplete="off" enterKeyHint="send" placeholder={`Ask about the ${sheet.part}`} />
            {busy
              ? <button type="button" key="stop" aria-label="Stop" onClick={() => request.current?.abort()}><svg viewBox="0 0 20 20" aria-hidden="true"><rect className="full" x="5" y="5" width="10" height="10" rx="1.5" /></svg></button>
              : <button key="send" aria-label="Send" disabled={question.trim().length < 3}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4.5M5 9.5l5-5 5 5" /></svg></button>}
          </form>
        </div>
        {reading && !entries.length && (
          <div className="still" role="status">
            {reading.problem ? <p className="problem">{reading.problem}</p>
              : <><progress max={reading.pages} value={reading.page} aria-label="Reading the PDF" /><p>Reading page {reading.page} of {reading.pages}. You can already ask.</p></>}
          </div>
        )}
        {!entries.length && !reading && (
          <ul className="ideas" aria-label="Suggested questions">
            {questions.map((q) => <li key={q}><button type="button" onClick={() => void send(q)}><Sign question={q} />{q}</button></li>)}
          </ul>
        )}
        <p className="care">{locked
          ? "This PDF is private. Nothing from it goes to an AI service, so you see the matching pages instead of a written answer."
          : writesAnswers
          ? `Check the page before you build. Questions go to Google Gemini’s free tier${backup ? ", or to Groq when Gemini is busy" : ""}, so don’t enter anything confidential.`
          : "Check the page before you build. No Gemini key is set, so nothing is sent to an AI service."}</p>
      </section>
    </div>
  );
}

const SIGNS: [RegExp, string][] = [
  [/temperature|thermal/i, "M8 11.5V4.5a2 2 0 0 1 4 0v7a3.5 3.5 0 1 1-4 0zM10 8v6"],
  [/voltage|current|power|supply/i, "M11 2.5L4.5 11.5H10L9 17.5l6.5-9H10z"],
  [/flash|ram\b|memory|storage|package/i, "M5.5 5.5h9v9h-9zM8 5.5v-3M12 5.5v-3M8 17.5v-3M12 17.5v-3M5.5 8h-3M5.5 12h-3M17.5 8h-3M17.5 12h-3"],
  [/clock|frequency|time/i, "M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM10 6v4l2.8 1.8"],
  [/wireless/i, "M2.5 8a11 11 0 0 1 15 0M5 11a7.2 7.2 0 0 1 10 0M7.6 13.8a3.5 3.5 0 0 1 4.8 0M10 16.4v.1"],
  [/interface|address|gpio|\bpins?\b/i, "M7 2.5v4M13 2.5v4M4.5 6.5h11v3a5.5 5.5 0 0 1-11 0zM10 15v2.5"],
];
const LENS = "M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM13 13l4 4";

function Sign({ question }: { question: string }) {
  return <svg viewBox="0 0 20 20" aria-hidden="true"><path d={SIGNS.find(([about]) => about.test(question))?.[1] ?? LENS} /></svg>;
}

const after = (ms: number) => ({ animationDelay: `${Math.round(ms)}ms` });

/** Text that appears word by word. A long text does not take longer than a second. */
function Words({ text, from = 0 }: { text: string; from?: number }) {
  const words = text.split(/(?<=\s)/);
  return words.map((word, i) => <span key={i} className="word" style={after(from + i * paceOf(words.length))}>{word}</span>);
}
const paceOf = (words: number) => Math.min(35, 900 / words);
const timeOf = (text = "") => { const { length } = text.split(/(?<=\s)/); return length * paceOf(length); };

function Answer({ entry, sheet, seesRatings, rates, open, onOpen }: { entry: Entry; sheet: Datasheet; seesRatings: boolean; rates: boolean; open: number; onOpen: (n: number) => void }) {
  const { question, result } = entry;
  if (!result) return null;
  const pages = byPage(result.sources);
  // One after the other: short answer, explanation, values, page buttons.
  const explain = result.short ? timeOf(result.short) + 80 : 0;
  const values = result.status === "answered" ? explain + timeOf(result.answer) + 80 : 0;
  const end = values + (result.values?.length ?? 0) * 60;
  return (
    <>
      {result.status === "answered" && (
        <>
          {result.short && <p className="text"><Words text={result.short} /></p>}
          <p className="explain"><Words text={result.answer} from={explain} /></p>
          {result.values && (
            <dl className="values rise" style={after(values)}>
              {result.values.map((v, i) => <div key={i} className="rise" style={after(values + i * 60)}><dt>{v.label}</dt><dd>{v.value}</dd></div>)}
            </dl>
          )}
        </>
      )}
      {result.status === "not_found" && (
        <>
          <p className="text rise">Not found in this datasheet</p>
          <p className="hint rise" style={after(120)}>The {sheet.part} datasheet doesn’t seem to state this. Try the words the datasheet would use{sheet.url ? `, or check with ${sheet.maker}` : ""}.</p>
        </>
      )}
      {result.status === "passages" && pages[0] && <div className="rise"><BestMatch passage={pages[Math.max(0, open)][0]} question={wordsOf(entry)} /></div>}
      {pages.length > 0 && (
        <div className="pages rise" style={after(end)} role="group" aria-label="Show in the PDF">
          <span>{pages.length > 1 ? "Sources" : "Source"}</span>
          {pages.map(([p], i) => <button key={p.page} type="button" aria-pressed={i === open} onClick={() => onOpen(i)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5h6.5L15 6v11.5H5zM11.5 2.5V6H15M7.5 10h5M7.5 13h5" /></svg>Page {p.page}</button>)}
        </div>
      )}
      {result.early && <p className="notice rise" style={after(end + 100)}>Found after reading {result.early.page} of {result.early.pages.toLocaleString("en")} pages. A later page may say more, so ask again when all are read.</p>}
      {result.notice && <p className="notice rise" style={after(end + 100)}>{result.notice}</p>}
      {result.status !== "passages" && (
        <div className="acts rise" style={after(end + 100)}>
          {result.status === "answered" && <CopyButton text={answerText(question, result, sheet)} />}
          {rates && <Rate datasheet={sheet.id} question={fullQuestion(question, result)} result={result} seesAll={seesRatings} />}
        </div>
      )}
    </>
  );
}

/** An answer mostly takes a few seconds. When many people ask at once it can take most of a minute, so the page says that it still works. */
function Searching({ pages }: { pages: number }) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(setLong, 10_000, true);
    return () => clearTimeout(timer);
  }, []);
  return long ? "Still working. When many people ask, it can take a minute" : `Searching ${pages.toLocaleString("en")} pages`;
}
