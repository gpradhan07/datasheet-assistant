"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { stepText, UNREACHABLE, working } from "@/lib/client";
import { fileNameOf, pdfFromLink } from "@/lib/from-link";
import { checkPdf, Problem, type Checked } from "@/lib/read-pdf";
import type { Datasheet, Job } from "@/lib/types";
import { Circuit } from "./circuit";
import { Finder } from "./finder";
import { LinkBox } from "./link-box";

type Props = { datasheets: Datasheet[]; jobs: Job[]; writesAnswers: boolean; backup: boolean; canAdd: boolean; visiting: boolean; counts: { label: string; count: number }[] };
const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** Drop a PDF. It is checked, read, and then opened on its own page. */
export function Home({ datasheets, jobs: running, writesAnswers, backup, canAdd, visiting, counts }: Props) {
  const checked = useRef<Checked>(null); // online, the PDF stays in this browser
  const router = useRouter();
  const [jobs, setJobs] = useState<Job[]>(running);
  const [followed, setFollowed] = useState(running.filter(working).at(-1)?.id ?? ""); // the one to open when it is ready
  const [sending, setSending] = useState("");
  const [problem, setProblem] = useState("");
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const job = jobs.find((j) => j.id === followed);

  function update(next: Job) {
    setJobs((all) => (all.some((j) => j.id === next.id) ? all.map((j) => (j.id === next.id ? next : j)) : [...all, next]));
  }

  // Ask how far each PDF is until none is left.
  const waiting = visiting ? "" : jobs.filter(working).map((j) => j.id).join(" ");
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      for (const one of waiting.split(" ")) {
        void fetch(`/api/datasheets?id=${one}`).then(async (response) => {
          const data = await response.json();
          if (response.ok) update(data.job);
          else setJobs((all) => all.map((j) => (j.id === one ? { ...j, step: "failed", problem: data.error } : j)));
        }).catch(() => {});
      }
    }, 500);
    return () => clearInterval(timer);
  }, [waiting]);

  const ready = job?.step === "ready";
  useEffect(() => {
    if (!ready) return;
    const page = visiting ? `/mine/${followed}` : `/sheet/${followed}`;
    router.prefetch(page);
    const timer = setTimeout(() => router.push(page), 700); // long enough to see that all is well
    return () => clearTimeout(timer);
  }, [ready, followed, router, visiting]);

  async function add(body: string | File) {
    setProblem("");
    if (typeof body !== "string" && !isPdf(body)) return setProblem(`“${body.name}” is not a PDF. Drop the datasheet as a PDF file.`);
    setFollowed("");
    setSending(typeof body === "string" ? (visiting ? `Getting ${fileNameOf(body)}` : body) : body.name);
    if (visiting) return readHere(body);
    try {
      const response = await fetch("/api/datasheets", typeof body === "string"
        ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: body }) }
        : { method: "POST", headers: { "Content-Type": "application/pdf", "X-Filename": encodeURIComponent(body.name) }, body });
      const data = await response.json();
      if (!response.ok) return setProblem(data.error);
      update(data.job);
      setFollowed(data.job.id);
    } catch {
      setProblem(UNREACHABLE);
    } finally {
      setSending("");
    }
  }

  /** Checks the PDF in this browser. It is read there too, while its page is already open. */
  async function readHere(from: File | string) {
    let last: Job | null = null;
    const show = (next: Job) => { last = next; update(next); setFollowed(next.id); setSending(""); };
    await reported(async () => {
      const link = typeof from === "string" ? from : "";
      checked.current = await checkPdf(typeof from === "string" ? await pdfFromLink(from) : from, show, link);
    }, () => last);
  }
  async function reported(work: () => Promise<void>, now: () => Job | null) {
    try {
      await work();
    } catch (error) {
      if (!(error instanceof Problem)) console.error(error);
      const said = error instanceof Problem ? error.message : "Your browser could not read this PDF. Reload the page and try again, or use a current Chrome, Edge, Firefox or Safari.";
      const at = now();
      if (at) update({ ...at, step: "failed", problem: said }); else setProblem(said);
    } finally {
      setSending("");
    }
  }

  async function useAnyway(id: string) {
    if (visiting) return reported(async () => checked.current?.use(), () => jobsNow.current.find((j) => j.id === id) ?? null);
    const response = await fetch(`/api/datasheets?id=${id}`, { method: "PUT" }).catch(() => null);
    if (!response) return setProblem(UNREACHABLE);
    const data = await response.json();
    if (response.ok) update(data.job);
    else setProblem(data.error);
  }

  /** Back to the empty page. The file of a PDF that was not used is deleted. */
  function leave() {
    if (visiting) checked.current?.stop();
    else if (job?.step === "doubtful") void fetch(`/api/datasheets?id=${job.id}`, { method: "DELETE" }).catch(() => {});
    setJobs((all) => all.filter((j) => j.id !== followed || working(j)));
    setFollowed("");
  }

  // Dropping works anywhere on the page. Without this the browser would open the PDF itself.
  const jobsNow = useRef(jobs);
  jobsNow.current = jobs;
  const drops = canAdd || visiting;
  const latest = useRef(add);
  latest.current = add;
  useEffect(() => {
    if (!drops) return;
    let depth = 0; // the pointer enters and leaves every element it passes
    const files = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => { if (files(e)) { depth++; setOver(true); } };
    const leave = (e: DragEvent) => { if (files(e) && --depth <= 0) { depth = 0; setOver(false); } };
    const move = (e: DragEvent) => { if (files(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      const file = e.dataTransfer?.files[0];
      if (file) void latest.current(file);
    };
    addEventListener("dragenter", enter); addEventListener("dragleave", leave); addEventListener("dragover", move); addEventListener("drop", drop);
    return () => { removeEventListener("dragenter", enter); removeEventListener("dragleave", leave); removeEventListener("dragover", move); removeEventListener("drop", drop); };
  }, [drops]);

  const choose = () => picker.current?.click();
  const pick = (id: string) => router.push(`/sheet/${id}`);

  return (
    <div className="home">
      <header>Datasheet Assistant{drops && <nav><Link href="/pdfs">My PDFs</Link>{canAdd && <Link href="/ratings">Ratings</Link>}</nav>}</header>
      <main>
        {job ? (
          <section className="panel" aria-label="Checking your PDF">
            <Circuit live={working(job)} />
            <Steps job={job} onFull={(name) => { leave(); void add(name); }} onUse={() => void useAnyway(job.id)} onOther={() => { leave(); if (job.step !== "failed") choose(); }} />
          </section>
        ) : (
          <>
            <h1>Ask any chip datasheet</h1>
            <p className="lead">Short answers in plain English, each marked on its page in the PDF.</p>
            <div className="box">
              <Circuit live={over || Boolean(sending)} />
              {drops ? (
                <>
                  <button type="button" className={over ? "drop over" : "drop"} onClick={choose} disabled={Boolean(sending)}>
                    <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M12 3h16l12 12v27a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z" /><path className="cut" d="M28 3v9a3 3 0 0 0 3 3h9M15.5 19h9M15.5 38h13" /><path className="line" d="M17 28.5h15" /></svg>
                    <span><b>{sending ? "Opening your PDF" : over ? "Let go to check it" : "Drop your PDF here"}</b><small>{sending || "A chip datasheet, up to 60 MB"}</small></span>
                    {!sending && <i>Choose a file</i>}
                  </button>
                  {canAdd ? <Finder datasheets={datasheets} onPick={pick} onAdd={(text) => void add(text)} />
                    : <><LinkBox busy={Boolean(sending)} onLink={(link) => void add(link)} onProblem={setProblem} />{datasheets.length > 0 && <p className="samples"><span>No PDF? Try one of these</span>{datasheets.map((d) => <Link key={d.id} href={`/sheet/${d.id}`}>{d.part}</Link>)}</p>}</>}
                </>
              ) : (
                <ul className="choices">{datasheets.map((d) => <li key={d.id}><button type="button" onClick={() => pick(d.id)}>{d.part}</button></li>)}</ul>
              )}
            </div>
          </>
        )}
        {problem && <p className="add-problem" role="alert">{problem}</p>}
        {!job && canAdd && (
          <ul className="counts" aria-label="Chips this app can find by part number">
            {counts.map((c) => <li key={c.label}><b>{c.count.toLocaleString("en")}+</b> {c.label}</li>)}
          </ul>
        )}
        <input ref={picker} type="file" accept="application/pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void add(f); e.target.value = ""; }} />
      </main>
      <footer>
        <p>{visiting ? "A PDF you drop is read in your browser and never uploaded. " : "Use public datasheets only. "}{writesAnswers
          ? `Your questions and the matching parts of the PDF go to Google Gemini’s free tier, and Google may use them to improve its products.${backup ? " When Gemini is busy, they go to Groq instead." : ""}`
          : "No Gemini key is set, so nothing is sent to any AI service."} This site is not affiliated with the chip makers.</p>
      </footer>
    </div>
  );
}

type State = "done" | "now" | "note" | "bad" | "later"; // note: usable, but there is something to know

/** What has been checked so far, and what was found. */
function Steps({ job, onUse, onOther, onFull }: { job: Job; onUse: () => void; onOther: () => void; onFull: (name: string) => void }) {
  const { check, step } = job;
  const failed = step === "failed";
  const opened: State = check ? "done" : failed ? "bad" : "now";
  const kind: State = !check ? "later" : check.ok ? "done" : check.brief ? "note" : "bad";
  const read: State = !check || step === "doubtful" ? "later" : failed ? "bad" : step === "ready" ? "done" : "now";
  return (
    <>
      <h1>{job.part}</h1>
      <ol className="steps" role="status">
        <li data-state={opened}><Tick state={opened} />
          <div><b>{check ? "The PDF opens and its text can be read" : failed ? "This PDF can’t be used" : stepText(job)}</b>{check && <small>{check.pages.toLocaleString("en")} {check.pages === 1 ? "page" : "pages"}</small>}</div>
        </li>
        {(check || !failed) && (
          <li data-state={kind}><Tick state={kind} />
            <div>
              <b>{!check ? "Is it a datasheet?" : check.ok ? "It is a datasheet" : check.brief ? "This is a product brief, not the full datasheet" : "This doesn’t look like a datasheet"}</b>
              {check && check.found.length > 0 && <ul>{check.found.slice(0, check.ok ? 5 : 3).map((f) => <li key={f.name}>{f.name}<span>page {f.page}</span></li>)}</ul>}
              {check && !check.ok && <small>{check.brief ? "You can ask about it, but most of the exact values are missing." : check.found.length ? "That is all it has in common with one." : "It has no ratings, characteristics or pin tables."}</small>}
            </div>
          </li>
        )}
        {step === "doubtful" ? (
          <li className="choice">
            {check?.brief && <button type="button" onClick={onUse}>Use this PDF</button>}
            {job.full && <button type="button" onClick={() => onFull(job.full!)}>Get the full datasheet</button>}
            <button type="button" onClick={onOther}>Choose another PDF</button>
            {!check?.brief && <button type="button" onClick={onUse}>Use it anyway</button>}
          </li>
        ) : (check || !failed) && (
          <li data-state={read}><Tick state={read} />
            <div>
              <b>{!check ? "Read every page" : failed ? "Reading stopped" : step === "ready" ? (job.page < job.pages ? "Opening it. Its pages are read while you look at it" : "Ready. Opening it now") : stepText(job)}</b>
              {read === "now" && <progress max={1} value={step === "saving" ? 1 : job.pages ? job.page / job.pages : 0} aria-label={`Reading ${job.part}`} />}
            </div>
          </li>
        )}
      </ol>
      {failed && (
        <div className="failed" role="alert">
          <p>{job.problem}</p>
          {job.link && <a href={job.link} target="_blank" rel="noreferrer">Open the maker’s link</a>}
          <div className="choice"><button type="button" onClick={onOther}>Start again</button></div>
        </div>
      )}
    </>
  );
}

function Tick({ state }: { state: State }) {
  return (
    <svg viewBox="0 0 24 24" className="tick" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      {state === "done" && <path d="M7.5 12.5l3 3 6-6.5" />}
      {state === "note" && <path d="M12 7v6M12 16.8v.1" />}
      {state === "bad" && <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" />}
    </svg>
  );
}
