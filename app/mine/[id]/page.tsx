import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MySheet } from "@/components/my-sheet";
import { VERSION } from "@/lib/answer";
import { hasBackup, hasKey } from "@/lib/gemini";
import { online } from "@/lib/online";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your PDF | Datasheet Assistant" };

/** A PDF that is only in the visitor's browser. The server knows nothing about it. */
export default async function MinePage({ params }: { params: Promise<{ id: string }> }) {
  if (!online()) notFound();
  const { id } = await params;
  return <MySheet key={id} id={id} writesAnswers={hasKey()} backup={hasBackup()} version={VERSION} />;
}
