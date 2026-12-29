"use client";

import { useRef, useState } from "react";

/** A question in the chat, with a pencil to change it and ask again. */
export function Asked({ question, busy, onAsk }: { question: string; busy: boolean; onAsk: (text: string) => void }) {
  const [text, setText] = useState<string | null>(null); // null: not being edited
  const pencil = useRef<HTMLButtonElement>(null);
  const ready = !busy && (text ?? "").trim().length >= 3;
  const close = () => { setText(null); requestAnimationFrame(() => pencil.current?.focus()); };
  const send = () => { if (ready) { onAsk(text!); setText(null); } };

  if (text === null) {
    return (
      <div className="asked rise">
        <button ref={pencil} type="button" aria-label={`Edit the question: ${question}`} title="Edit" disabled={busy} onClick={() => setText(question)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.8 4.2l3 3L7.3 15.7l-3.8.8.8-3.8zM11 6l3 3" /></svg>
        </button>
        <h3>{question}</h3>
      </div>
    );
  }
  return (
    <form className="edit" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <textarea aria-label="Edit the question" value={text} maxLength={300} rows={2} autoFocus onFocus={(e) => e.target.setSelectionRange(text.length, text.length)}
        onChange={(e) => setText(e.target.value.replace(/\n/g, " "))}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
          if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
        }} />
      <div>
        <button type="button" onClick={close}>Cancel</button>
        <button className="yes" disabled={!ready}>Ask again</button>
      </div>
    </form>
  );
}
