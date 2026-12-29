"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { UNREACHABLE } from "@/lib/client";
import { forgetChat } from "@/lib/chat";
import type { Datasheet } from "@/lib/types";

/** Removes a datasheet the user added, after asking. */
export function DeleteButton({ sheet, after, remove: removeOwn }: { sheet: Datasheet; after?: () => void; /** For a PDF that is only in this browser. */ remove?: () => Promise<void> }) {
  const title = useId();
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function remove() {
    setBusy(true);
    setProblem("");
    try {
      const removed = removeOwn ? await removeOwn().then(() => true, () => false) : (await fetch(`/api/datasheets?id=${sheet.id}`, { method: "DELETE" })).ok;
      if (removed) {
        forgetChat(sheet.id);
        return after ? after() : router.push("/");
      }
      setProblem("It could not be deleted. Try again.");
    } catch {
      setProblem(UNREACHABLE);
    }
    setBusy(false);
  }

  return (
    <>
      <button type="button" className="delete" aria-label={`Delete ${sheet.part}`} onClick={() => { setProblem(""); box.current?.showModal(); }}>Delete</button>
      {/* A click next to the box closes it. Cancel comes first, so Enter does not delete by accident. */}
      <dialog ref={box} className="ask" aria-labelledby={title} onClick={(e) => { if (e.target === e.currentTarget && !busy) { const r = e.currentTarget.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.currentTarget.close(); } }}>
        <h2 id={title}>Delete {sheet.part}?</h2>
        <p>{removeOwn ? "It is removed from this browser with its chat." : "It is removed from this app with its chat, saved answers and ratings."} Your own PDF file stays where it is.</p>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div>
          <button type="button" disabled={busy} onClick={() => box.current?.close()}>Cancel</button>
          <button type="button" className="yes" disabled={busy} onClick={() => void remove()}>{busy ? "Deleting" : "Delete"}</button>
        </div>
      </dialog>
    </>
  );
}
