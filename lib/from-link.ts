/** Gets a PDF from a link, through this site's server, as if the visitor had dropped it. */

import { Problem } from "./read-pdf";

/** The name of the file in a link: 'https://x.com/a/lm358.pdf?v=2' is 'lm358.pdf'. */
export function fileNameOf(link: string): string {
  const last = new URL(link).pathname.split("/").filter(Boolean).pop() ?? "";
  let name = last;
  try { name = decodeURIComponent(last); } catch { /* a stray % in the link */ }
  return /\.pdf$/i.test(name) ? name : `${name || new URL(link).hostname}.pdf`;
}

export async function pdfFromLink(link: string): Promise<File> {
  const response = await fetch("/api/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ link }) })
    .catch(() => { throw new Problem("The site could not be reached. Check your internet connection, then try again."); });
  if (!response.ok) throw new Problem(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? "The link could not be opened. Try again, or drop the PDF.");
  const data = await response.blob().catch(() => null);
  if (!data || data.size !== Number(response.headers.get("X-Size") ?? data.size)) throw new Problem("The download stopped before the end. Try the link again.");
  return new File([data], fileNameOf(link), { type: "application/pdf" });
}
