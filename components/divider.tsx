"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";

const PDF = 400; // the least a PDF needs, with its cards
const CHAT = 380;

/** Split: the part of the width the PDF gets. Cards: no room for the PDF, so only the small pages show. */
export type Split = { split: number; cards: boolean };

/** How the page opens, every time. */
export const NORMAL: Split = { split: 0.42, cards: false };

/** The line between the PDF and the chat. Drag it, use the arrow keys, or double-click for the normal size. */
export function Divider({ value, onChange, hasCards }: { value: Split; onChange: (next: Split) => void; hasCards: boolean }) {
  const [from, setFrom] = useState<number | null>(null);

  function moveTo(x: number, before: number) {
    // Well below what the PDF needs, it closes. Its size is kept for when it opens again.
    if (hasCards && x < PDF * 0.66) return onChange({ split: before, cards: true });
    onChange({ split: Math.min(innerWidth - CHAT, Math.max(PDF, x)) / innerWidth, cards: false });
  }
  const move = (e: PointerEvent) => { if (from !== null) moveTo(e.clientX, from); };
  const key = (e: KeyboardEvent) => {
    const step = e.key === "ArrowLeft" ? -40 : e.key === "ArrowRight" ? 40 : 0;
    if (!step) return;
    e.preventDefault();
    if (value.cards) return void (step > 0 && onChange({ split: PDF / innerWidth, cards: false }));
    const x = value.split * innerWidth;
    moveTo(x <= PDF && step < 0 ? 0 : x + step, value.split);
  };

  return (
    <div className="divider" role="separator" aria-orientation="vertical" aria-label="Width of the PDF and the chat" tabIndex={0}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={value.cards ? 0 : Math.round(value.split * 100)} title="Drag to resize"
      data-drag={from !== null || undefined}
      onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setFrom(value.split); }}
      onPointerMove={move} onPointerUp={() => setFrom(null)} onPointerCancel={() => setFrom(null)} onLostPointerCapture={() => setFrom(null)}
      onDoubleClick={() => onChange(NORMAL)} onKeyDown={key} />
  );
}
