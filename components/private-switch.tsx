"use client";

import { useState } from "react";

/** Marks a PDF as private: nothing from it is sent to Google or Groq. The mark is checked again for every question. */
export function PrivateSwitch({ id, part, on, onChange, mark }: { id: string; part: string; on: boolean; onChange: (on: boolean) => void; /** For a PDF that is only in this browser. */ mark?: (on: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  async function change() {
    setBusy(true);
    const saved = mark ? await mark(!on).then(() => true, () => false)
      : await fetch(`/api/datasheets?id=${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ private: !on }) }).then((r) => r.ok, () => false);
    setProblem(!saved);
    if (saved) onChange(!on);
    setBusy(false);
  }
  return (
    <button type="button" role="switch" className="private" aria-checked={on} aria-label={`Keep ${part} private`} disabled={busy} onClick={() => void change()}
      title={on ? "Private: nothing from this PDF is sent to an AI service" : "Turn on to send nothing from this PDF to an AI service"}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d={on ? "M5 9h10v7.5H5zM7 9V6.5a3 3 0 0 1 6 0V9" : "M5 9h10v7.5H5zM7 9V6.5a3 3 0 0 1 5.8-1"} /></svg>
      <span role={problem ? "alert" : undefined}>{problem ? "Not changed, try again" : "Private"}</span>
      <i aria-hidden="true" />
    </button>
  );
}
