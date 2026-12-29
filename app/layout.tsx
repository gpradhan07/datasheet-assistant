import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const poppins = Poppins({ subsets: ["latin", "latin-ext"], weight: ["400", "500", "600"], variable: "--font" });

export const metadata: Metadata = {
  title: "Datasheet Assistant",
  description: "Ask a question about a chip datasheet. Get the answer with its page number, or be told it is not there.",
};

export const viewport: Viewport = {
  themeColor: "#1c2f28",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // Browser extensions add their own classes to this tag before React starts. That is not an error of ours.
    <html lang="en" className={poppins.variable} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
