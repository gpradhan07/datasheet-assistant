"use client";

import { useEffect, useState } from "react";
import { allMine, markMine, removeMine, type Mine } from "@/lib/mine";
import { stopReading } from "@/lib/read-pdf";
import { PdfRow } from "./pdf-row";

/** The PDFs in this browser. */
export function MyList() {
  const [all, setAll] = useState<Mine[] | null>(null);
  const load = () => void allMine().then(setAll, () => setAll([]));
  useEffect(load, []);
  if (!all) return null;
  if (!all.length) return <p className="none">No PDFs yet. Drop one on the start page, and it shows up here.</p>;
  return (
    <ul>
      {all.map(({ sheet, isPrivate }) => (
        <PdfRow key={sheet.id} sheet={sheet} isPrivate={isPrivate} canDelete canMark href={`/mine/${sheet.id}`}
          own={{ mark: (on) => markMine(sheet.id, on), remove: async () => { stopReading(sheet.id); await removeMine(sheet.id); } }} onDeleted={load} />
      ))}
    </ul>
  );
}
