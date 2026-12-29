"use client";

import { useEffect, useState } from "react";

export function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"" | "Copied" | "Could not copy">("");
  useEffect(() => {
    if (!state) return;
    const timer = setTimeout(() => setState(""), 1800);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("Copied");
    } catch {
      setState("Could not copy");
    }
  }
  return (
    <>
      <button type="button" aria-label="Copy the answer" title="Copy" onClick={() => void copy()}>
        <svg viewBox="0 0 20 20" aria-hidden="true">
          {state === "Copied" ? <path d="M4.5 10.5l3.5 3.5 7.5-8" /> : <path d="M5 7.5h7a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 16V9A1.5 1.5 0 0 1 5 7.5zM7 5V4a1.5 1.5 0 0 1 1.5-1.5H15A1.5 1.5 0 0 1 16.5 4v7a1.5 1.5 0 0 1-1.5 1.5h-1" />}
        </svg>
      </button>
      <span role="status">{state}</span>
    </>
  );
}
