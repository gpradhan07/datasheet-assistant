import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MyList } from "@/components/my-list";
import { PdfRow } from "@/components/pdf-row";
import { canAdd } from "@/lib/add";
import { database } from "@/lib/db";
import { online } from "@/lib/online";
import { privateIds } from "@/lib/private";
import type { Datasheet } from "@/lib/types";
import builtIn from "@/datasheets.json";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My PDFs | Datasheet Assistant" };

/** Every PDF in the app. Online, a visitor sees the ones in this browser. */
export default async function PdfsPage() {
  const visiting = online();
  if (!visiting && !canAdd()) notFound();
  const db = await database();
  const sheets = await db.query<Datasheet>(`select id, part, maker, title, revision, url, package, pages from datasheets order by position desc, part`);
  const locked = await privateIds(db);
  const comes = (sheet: Datasheet) => visiting || builtIn.some((d) => d.id === sheet.id);
  const list = (some: Datasheet[], canDelete: boolean) => <ul>{some.map((s) => <PdfRow key={s.id} sheet={s} isPrivate={locked.has(s.id)} canDelete={canDelete} canMark={!visiting} />)}</ul>;
  const own = visiting ? [] : sheets.filter((s) => !comes(s));
  return (
    <main className="ratings pdfs">
      <Link href="/">Back to the start</Link>
      <h1>My PDFs</h1>
      <p>{visiting && "The PDFs you drop stay in this browser. "}Turn on Private for a company or confidential file. Then nothing from it is sent to an AI service, and you see the matching pages instead of a written answer.</p>
      {visiting ? <MyList /> : own.length > 0 ? list(own, true) : <p className="none">No PDFs yet. Drop one on the start page, and it shows up here.</p>}
      {sheets.some(comes) && <section><h2>{visiting ? "Ready to try" : "Came with the app"}</h2>{list(sheets.filter(comes).reverse(), false)}</section>}
    </main>
  );
}
