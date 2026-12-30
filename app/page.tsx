import { Home } from "@/components/home";
import { activeJobs, canAdd, continueEmbedding } from "@/lib/add";
import { database } from "@/lib/db";
import { online } from "@/lib/online";
import { hasBackup, hasKey } from "@/lib/gemini";
import type { Datasheet } from "@/lib/types";
import { partCounts } from "@/lib/parts";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let datasheets: Datasheet[] = [];
  let problem = "";
  try {
    const db = await database();
    continueEmbedding();
    datasheets = await db.query<Datasheet>(`select id, part, maker, title, revision, url, package, pages from datasheets order by position, part`);
  } catch (error) {
    console.error(error);
    problem = "The database could not be opened. The server log says why.";
  }
  if (problem || (!datasheets.length && !canAdd() && !online())) {
    return (
      <main className="empty">
        <h1>No datasheets loaded yet</h1>
        <p>{problem || "Run npm run prepare-data, then reload this page."}</p>
      </main>
    );
  }
  return <Home datasheets={datasheets} jobs={activeJobs()} writesAnswers={hasKey()} backup={hasBackup()} canAdd={canAdd()} visiting={online()} counts={canAdd() ? partCounts() : []} />;
}
