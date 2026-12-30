import { existsSync } from "node:fs";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Workspace } from "@/components/workspace";
import { canAdd, continueEmbedding } from "@/lib/add";
import { database } from "@/lib/db";
import { EXAMPLES } from "@/lib/examples";
import { hasBackup, hasKey } from "@/lib/gemini";
import { pdfFile } from "@/lib/load";
import { isPrivate } from "@/lib/private";
import { suggestions } from "@/lib/suggest";
import type { Datasheet } from "@/lib/types";
import builtIn from "@/datasheets.json";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };

const sheetFor = cache(async (id: string): Promise<Datasheet | undefined> => {
  const db = await database();
  const [sheet] = await db.query<Datasheet>(`select id, part, maker, title, revision, url, package, pages from datasheets where id = $1`, [id]);
  return sheet;
});

async function questionsFor(id: string): Promise<string[]> {
  if (EXAMPLES[id]) return EXAMPLES[id];
  const db = await database();
  const rows = await db.query<{ title: string; body: string; cells: string | null }>(`select title, body, cells from chunks where datasheet = $1 order by num`, [id]);
  return suggestions(rows.map(({ title, body, cells }) => ({ title, text: body, table: cells ? JSON.parse(cells) : null })));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const sheet = await sheetFor((await params).id);
  return { title: sheet ? `${sheet.part} | Datasheet Assistant` : "Datasheet Assistant" };
}

export default async function SheetPage({ params }: Props) {
  const sheet = await sheetFor((await params).id);
  if (!sheet) notFound();
  continueEmbedding();
  return <Workspace key={sheet.id} sheet={sheet} questions={await questionsFor(sheet.id)} pdf={canAdd() && existsSync(pdfFile(sheet.id)) ? `/api/pdf/${sheet.id}` : null} writesAnswers={hasKey()} backup={hasBackup()}
    seesRatings={canAdd()} canMark={canAdd()} isPrivate={await isPrivate(await database(), sheet.id)} canDelete={canAdd() && !builtIn.some((d) => d.id === sheet.id)} />;
}
