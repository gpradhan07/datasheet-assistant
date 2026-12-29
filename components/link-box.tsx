"use client";

import { useState, type FormEvent } from "react";
import { linkIn } from "@/lib/links";

/** Online: a link to a PDF instead of a file. */
export function LinkBox({ busy, onLink, onProblem }: { busy: boolean; onLink: (link: string) => void; onProblem: (text: string) => void }) {
  const [text, setText] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !text.trim()) return;
    const link = linkIn(text);
    if (link) onLink(link); else onProblem("Paste the full link to a PDF. It starts with https://");
  }
  return (
    <form className="finder link" onSubmit={submit}>
      <label htmlFor="link">Link to a PDF</label>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3.1-3.1a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3.1 3.1a4 4 0 0 0 5.7 5.7l1-1" /></svg>
      <input id="link" type="text" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={1000} placeholder="Or paste a link to a PDF" value={text} onChange={(e) => setText(e.target.value)} />
      {text.trim() && <button type="submit" disabled={busy}>Open</button>}
    </form>
  );
}
