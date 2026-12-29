import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RemoveRating } from "@/components/remove-rating";
import { Thumb } from "@/components/thumb";
import { canAdd } from "@/lib/add";
import { database } from "@/lib/db";
import { allRatings, type Rating } from "@/lib/ratings";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ratings | Datasheet Assistant" };

/** Every rating, bad answers first. For the owner only, so it exists only on the computer that runs the project. */
export default async function RatingsPage() {
  if (!canAdd()) notFound();
  const ratings = await allRatings(await database());
  const wrong = ratings.filter((r) => !r.good);
  const good = ratings.filter((r) => r.good);
  return (
    <main className="ratings">
      <Link href="/">Back to the start</Link>
      <h1>Ratings</h1>
      <p>{ratings.length ? `${good.length} good and ${wrong.length} bad. ${Math.round((100 * good.length) / ratings.length)}% good.` : "No ratings yet. Use the thumbs under an answer, and it shows up here."}</p>
      <List title="To check" ratings={wrong} />
      <List title="Good answers" ratings={good} />
    </main>
  );
}

function List({ title, ratings }: { title: string; ratings: Rating[] }) {
  if (!ratings.length) return null;
  return (
    <section>
      <h2>{title}</h2>
      <ul>
        {ratings.map((r) => (
          <li key={r.id} data-good={r.good}>
            <Thumb up={r.good} />
            <div>
              <h3>{r.question}</h3>
              <p>{r.answer}</p>
              {(r.reason || r.note) && <p className="said">{[r.reason, r.note].filter(Boolean).join(": ")}</p>}
              <small><Link href={`/sheet/${r.datasheet}`}>{r.part}</Link>{[r.pages.length > 0 && `page ${r.pages.join(", ")}`, r.day, r.model].filter(Boolean).map((t) => <span key={String(t)}>{t}</span>)}</small>
            </div>
            <RemoveRating id={r.id} question={r.question} />
          </li>
        ))}
      </ul>
    </section>
  );
}
