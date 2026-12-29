"use client";

import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { linkIn } from "@/lib/links";
import type { Datasheet, Part } from "@/lib/types";

type Choice = { key: string; label: string; detail: string; run: () => void };

/** One box for everything: pick a datasheet that is here, or get one from the internet. */
export function Finder({ datasheets, onPick, onAdd }: { datasheets: Datasheet[]; onPick: (id: string) => void; onAdd: (text: string) => void }) {
  const [text, setText] = useState("");
  const [parts, setParts] = useState<Part[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const list = useId();
  const wanted = text.trim();

  useEffect(() => {
    setActive(0);
    if (wanted.length < 2 || linkIn(wanted)) return setParts([]);
    const stop = new AbortController();
    const wait = setTimeout(() => {
      fetch(`/api/parts?q=${encodeURIComponent(wanted)}`, { signal: stop.signal }).then((r) => r.json()).then(setParts).catch(() => {});
    }, 120);
    return () => {
      clearTimeout(wait);
      stop.abort();
    };
  }, [wanted]);

  const finish = (run: () => void) => () => {
    setText("");
    setParts([]);
    setOpen(false);
    run();
  };

  const choices: Choice[] = [];
  if (wanted) {
    const link = linkIn(wanted);
    const here = datasheets.filter((d) => d.part.toLowerCase().includes(wanted.toLowerCase()));
    if (link) choices.push({ key: "link", label: "Read this PDF", detail: link, run: () => onAdd(link) });
    for (const d of here.slice(0, 3)) choices.push({ key: d.id, label: d.part, detail: "Already here", run: () => onPick(d.id) });
    for (const p of parts) {
      if (here.some((d) => d.url === p.url)) continue;
      choices.push({ key: p.url, label: p.name, detail: p.description || "Get this datasheet", run: () => onAdd(p.name) });
    }
    if (!link && /\d/.test(wanted) && wanted.length >= 4 && !choices.some((c) => c.label.toLowerCase() === wanted.toLowerCase())) {
      choices.push({ key: "try", label: wanted.toUpperCase(), detail: "Not in the list. Try the makers’ websites", run: () => onAdd(wanted) });
    }
  }
  const showing = open && choices.length > 0;

  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") return setOpen(false);
    if (!choices.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActive((n) => (n + (event.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      finish(choices[Math.min(active, choices.length - 1)].run)();
    }
  }

  return (
    <div className="finder">
      <label htmlFor="finder">Find a datasheet by part number</label>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>
      <input id="finder" type="text" role="combobox" aria-expanded={showing} aria-controls={list} aria-autocomplete="list"
        aria-activedescendant={showing ? `${list}-${active}` : undefined} autoComplete="off" spellCheck={false} placeholder="No PDF? Type a part number"
        value={text} onChange={(e) => { setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKey} />
      {showing && (
        <ul id={list} role="listbox" aria-label="Chips">
          {choices.map((c, i) => (
            <li key={c.key} id={`${list}-${i}`} role="option" aria-selected={i === active}
              onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); finish(c.run)(); }}>
              <span><b>{c.label}</b><small>{c.detail}</small></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
