"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { AskResult } from "@/lib/types";
import { Thumb, Thumbs } from "./thumb";

const WRONG = ["Wrong value", "Wrong page", "Something is missing", "Hard to understand"];
const MISSED = ["It is in the PDF", "It misread my question"];

/** Thumbs under an answer, with a small menu. A choice is saved at once. After a thumbs down, the user can say what was wrong. */
export function Rate({ datasheet, question, result, seesAll }: { datasheet: string; question: string; result: AskResult; seesAll: boolean }) {
  const [good, setGood] = useState<boolean | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState("");
  const missed = result.status === "not_found";
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const why = useRef<HTMLFormElement>(null);
  const menuId = useId();
  useEffect(() => { if (asking) why.current?.scrollIntoView({ block: "nearest" }); }, [asking]);
  const [open, setOpen] = useState(false);

  /** Under the button, or above it when there is no room. */
  function place() {
    const at = button.current?.getBoundingClientRect();
    if (!at || !menu.current) return;
    const below = innerHeight - at.bottom > 130;
    Object.assign(menu.current.style, { left: `${Math.max(8, Math.min(at.left - 6, innerWidth - 208))}px`, top: below ? `${at.bottom + 6}px` : "auto", bottom: below ? "auto" : `${innerHeight - at.top + 6}px` });
  }
  // The menu does not move with the chat, so scrolling closes it.
  useEffect(() => {
    if (!open) return;
    const close = () => menu.current?.hidePopover();
    addEventListener("scroll", close, true);
    addEventListener("resize", close);
    return () => { removeEventListener("scroll", close, true); removeEventListener("resize", close); };
  }, [open]);

  async function save(rating: { good: boolean; reason: string; note: string }) {
    try {
      const response = await fetch("/api/ratings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...rating, datasheet, question, model: result.model ?? "",
          answer: missed ? "Not found" : result.short || result.answer, pages: [...new Set(result.sources.map((s) => s.page))],
        }),
      });
      if (response.ok) return true;
      setSaid((await response.json()).error);
    } catch {
      setSaid("It could not be saved.");
    }
    return false;
  }

  async function rate(next: boolean) {
    const before = good;
    setGood(next);
    setAsking(!next);
    setSaid("");
    if (!(await save({ good: next, reason: next ? "" : reason, note: next ? "" : note }))) {
      setGood(before);
      setAsking(false);
    } else if (next) setSaid("Thanks, saved.");
  }
  async function explain(event: FormEvent) {
    event.preventDefault();
    if (await save({ good: false, reason, note })) { setAsking(false); setSaid("Thanks, saved."); }
  }

  return (
    <>
      <button ref={button} type="button" popoverTarget={menuId} data-rated={good !== null || undefined}
        aria-label={good === null ? "Rate this answer" : good ? "Rated good. Change the rating" : "Rated bad. Change the rating"} title="Rate">
        {good === null ? <Thumbs /> : <Thumb up={good} />}
      </button>
      <div ref={menu} id={menuId} popover="auto" className="rate-menu" onBeforeToggle={(e) => { if (e.newState === "open") place(); }} onToggle={(e) => setOpen(e.newState === "open")}>
        {[true, false].map((up) => (
          <button key={String(up)} type="button" aria-pressed={good === up} onClick={() => { menu.current?.hidePopover(); void rate(up); }}><Thumb up={up} />{up ? "Good response" : "Bad response"}</button>
        ))}
      </div>
      <span role="status">{said}{said.startsWith("Thanks") && seesAll && <> <a href="/ratings" target="_blank">See all ratings</a></>}</span>
      {asking && (
        <form className="why" ref={why} onSubmit={(e) => void explain(e)}>
          <p>What was wrong?</p>
          <div role="group" aria-label="What was wrong?">
            {(missed ? MISSED : WRONG).map((r) => <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(reason === r ? "" : r)}>{r}</button>)}
          </div>
          <input aria-label="The right answer or page, if you know it" placeholder="The right answer or page, if you know it" value={note} maxLength={500} autoComplete="off" onChange={(e) => setNote(e.target.value)} />
          <div><button type="button" onClick={() => setAsking(false)}>Skip</button><button className="yes" disabled={!reason && !note.trim()}>Send</button></div>
        </form>
      )}
    </>
  );
}
