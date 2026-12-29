"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function RemoveRating({ id, question }: { id: string; question: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    const response = await fetch(`/api/ratings?id=${id}`, { method: "DELETE" }).catch(() => null);
    if (response?.ok) router.refresh();
    else setBusy(false);
  }
  return <button type="button" disabled={busy} aria-label={`Remove the rating of: ${question}`} title="Remove" onClick={() => void remove()}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9" /></svg></button>;
}
