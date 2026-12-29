/** Finds where a table row or a line of text sits on the PDF page, so the viewer can mark it. */

/** A piece of text on the page. x and y are the top left corner. */
export type Piece = { text: string; x: number; y: number; w: number; h: number };
export type Box = { x: number; y: number; w: number; h: number };

const words = (text: string): string[] =>
  text.normalize("NFKC").toLowerCase().replace(/[\u2212\u2013\u2014]/g, "-").replace(/\u03bc/g, "\u00b5").match(/[\p{L}_]+|\d+(?:\.\d+)?/gu) ?? [];

type Line = { runs: (Box & { words: string[] })[]; words: Set<string>; y: number; bottom: number };

/** Pieces on the same height form a line. Pieces that touch form one run, because a PDF often cuts words into parts. */
function linesOf(pieces: Piece[]): Line[] {
  const rows: Piece[][] = [];
  for (const piece of pieces.filter((p) => p.text.trim() && p.h > 0).sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2)) {
    const middle = piece.y + piece.h / 2;
    const row = rows.at(-1);
    const first = row?.reduce((a, b) => (b.h > a.h ? b : a)); // the tallest piece says how high the line is
    if (row && first && middle > first.y && middle < first.y + first.h && Math.abs(middle - first.y - first.h / 2) < first.h * 0.45) row.push(piece);
    else rows.push([piece]);
  }
  return rows.map((row) => {
    const runs: { text: string; box: Box }[] = [];
    for (const p of row.sort((a, b) => a.x - b.x)) {
      const last = runs.at(-1);
      const gap = last ? p.x - last.box.x - last.box.w : 0;
      if (last && gap < p.h * 0.8) {
        last.text += (gap > p.h * 0.12 ? " " : "") + p.text;
        const right = Math.max(last.box.x + last.box.w, p.x + p.w);
        const bottom = Math.max(last.box.y + last.box.h, p.y + p.h);
        last.box.y = Math.min(last.box.y, p.y);
        last.box.w = right - last.box.x;
        last.box.h = bottom - last.box.y;
      } else runs.push({ text: p.text, box: { x: p.x, y: p.y, w: p.w, h: p.h } });
    }
    const all = runs.map((r) => ({ ...r.box, words: words(r.text) }));
    return { runs: all, words: new Set(all.flatMap((r) => r.words)), y: Math.min(...all.map((r) => r.y)), bottom: Math.max(...all.map((r) => r.y + r.h)) };
  });
}

/** The area of the page that holds this text, or null when it cannot be found with confidence. */
export function placeOf(pieces: Piece[], text: string): Box | null {
  const lines = linesOf(pieces);
  const wanted = new Set(words(text));
  if (!wanted.size || !lines.length) return null;
  // A word found in many lines says little about which line is meant.
  const weight = new Map([...wanted].map((w) => [w, 1 / Math.max(1, lines.filter((l) => l.words.has(w)).length)]));
  const total = [...weight.values()].reduce((a, b) => a + b, 0);
  const score = (line: Line) => {
    let hit = 0;
    let count = 0;
    for (const w of line.words) if (wanted.has(w)) { hit += weight.get(w)!; count++; }
    return hit * (0.4 + 0.6 * (count / line.words.size)); // a line about something else is a poor match
  };
  const scores = lines.map(score);
  const best = scores.indexOf(Math.max(...scores));
  const has = new Set([...lines[best].words].filter((w) => wanted.has(w)));
  if (!has.size) return null;

  // The cells of one row can take several lines. Take in a neighbour when nearly all of it belongs to the row.
  const taken = [best];
  for (const step of [-1, 1]) {
    for (let i = best + step; i >= 0 && i < lines.length && taken.length < 8; i += step) {
      const previous = lines[i - step];
      const gap = step > 0 ? lines[i].y - previous.bottom : previous.y - lines[i].bottom;
      const own = [...lines[i].words].filter((w) => wanted.has(w));
      if (gap > (previous.bottom - previous.y) * 1.1 || own.length < lines[i].words.size * 0.8 || !own.some((w) => !has.has(w))) break;
      own.forEach((w) => has.add(w));
      taken.push(i);
    }
  }
  const found = [...has].reduce((sum, w) => sum + weight.get(w)!, 0) / total;
  if (found < 0.4) return null;

  const runs = taken.flatMap((i) => lines[i].runs).filter((r) => r.words.length && r.words.filter((w) => wanted.has(w)).length >= r.words.length * 0.5);
  if (!runs.length) return null;
  const x = Math.min(...runs.map((r) => r.x));
  const y = Math.min(...runs.map((r) => r.y));
  return { x, y, w: Math.max(...runs.map((r) => r.x + r.w)) - x, h: Math.max(...runs.map((r) => r.y + r.h)) - y };
}
