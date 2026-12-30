"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { askEarly, type Asked } from "@/lib/ask-mine";
import { contentOf, getMine, markMine, removeMine, saveAnswer, savedAnswer } from "@/lib/mine";
import { indexOf, type Index } from "@/lib/rank";
import { follow, stopReading, type Progress } from "@/lib/read-pdf";
import { suggestions } from "@/lib/suggest";
import type { Datasheet } from "@/lib/types";
import { Workspace, type Own } from "./workspace";

type Opened = { sheet: Datasheet; questions: string[]; isPrivate: boolean; own: Own };

/** Opens a PDF from this browser on the question page. */
export function MySheet({ id, writesAnswers, backup, version }: { id: string; writesAnswers: boolean; backup: boolean; version: string }) {
  const [opened, setOpened] = useState<Opened | "missing" | null>(null);
  const [reading, setReading] = useState<Progress | null>(null); // null: every page was read

  useEffect(() => {
    let url = "", gone = false, leave = () => {};
    void (async () => {
      const [mine, content] = await Promise.all([getMine(id), contentOf(id)]).catch(() => []);
      if (gone) return;
      if (!mine || !content) return setOpened("missing");
      url = URL.createObjectURL(content.file);
      let index: Promise<Index> = Promise.resolve(indexOf(content.passages));
      let first: Asked["first"] = async () => null;
      if (!mine.ready) {
        const now = await follow(mine, content.file, (p) => { if (!gone) setReading(p); });
        leave = now.leave;
        first = now.first;
        index = now.done.then(async () => {
          const passages = (await contentOf(id))?.passages ?? [];
          if (!gone) { setReading(null); setOpened((o) => (o && o !== "missing" ? { ...o, questions: suggestions(passages) } : o)); }
          return indexOf(passages);
        });
        index.catch(() => {}); // the page shows the problem
        if (gone) return leave();
      }
      document.title = `${mine.sheet.part} | Datasheet Assistant`;
      setOpened({
        sheet: mine.sheet, isPrivate: mine.isPrivate, questions: suggestions(content.passages),
        own: {
          url,
          ask: (question, before, signal, tell) => askEarly({
            part: mine.sheet.part, version, first, all: index,
            isPrivate: async () => (await getMine(id))?.isPrivate ?? true,
            saved: { get: (key) => savedAnswer(id, key), put: (key, result) => saveAnswer(id, key, result) },
          }, question, before, signal, tell),
          mark: (on) => markMine(id, on),
          remove: async () => { stopReading(id); await removeMine(id); },
        },
      });
    })();
    return () => { gone = true; leave(); if (url) URL.revokeObjectURL(url); };
  }, [id, version]);

  if (!opened) return <main className="empty" aria-busy="true"><p>Opening your PDF</p></main>;
  if (opened === "missing") {
    return (
      <main className="empty">
        <h1>This PDF is not in this browser</h1>
        <p>A PDF you drop stays in the browser where you dropped it. <Link href="/">Drop it again</Link></p>
      </main>
    );
  }
  return <Workspace sheet={opened.sheet} questions={opened.questions} pdf={opened.own.url} writesAnswers={writesAnswers} backup={backup} seesRatings={false} canMark isPrivate={opened.isPrivate} canDelete own={opened.own} reading={reading} />;
}
