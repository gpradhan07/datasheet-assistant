import Link from "next/link";

export default function NotFound() {
  return (
    <main className="empty">
      <h1>This datasheet is not here</h1>
      <p>It may have been removed. <Link href="/">Drop its PDF again</Link></p>
    </main>
  );
}
