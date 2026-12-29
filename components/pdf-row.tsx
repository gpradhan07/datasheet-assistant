"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Datasheet } from "@/lib/types";
import { DeleteButton } from "./delete-button";
import { PrivateSwitch } from "./private-switch";

type Props = {
  sheet: Datasheet; isPrivate: boolean; canDelete: boolean; canMark: boolean; href?: string; onDeleted?: () => void;
  /** For a PDF that is only in this browser. */
  own?: { mark: (on: boolean) => Promise<void>; remove: () => Promise<void> };
};

/** One PDF in the list, with what can be done with it. */
export function PdfRow({ sheet, isPrivate, canDelete, canMark, href = `/sheet/${sheet.id}`, own, onDeleted }: Props) {
  const router = useRouter();
  const [locked, setLocked] = useState(isPrivate);
  return (
    <li>
      <div>
        <h3><Link href={href}>{sheet.part}</Link></h3>
        {sheet.title && sheet.title !== sheet.part && <p>{sheet.title}</p>}
        <small>{[sheet.maker, `${sheet.pages.toLocaleString("en")} ${sheet.pages === 1 ? "page" : "pages"}`].filter(Boolean).map((t) => <span key={t}>{t}</span>)}</small>
      </div>
      {canMark && <PrivateSwitch id={sheet.id} part={sheet.part} on={locked} onChange={setLocked} mark={own?.mark} />}
      {canDelete && <DeleteButton sheet={sheet} after={onDeleted ?? (() => router.refresh())} remove={own?.remove} />}
    </li>
  );
}
