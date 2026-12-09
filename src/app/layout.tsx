import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import { RunsProvider } from "@/components/runs/RunsProvider";
import { RunWindow } from "@/components/runs/RunWindow";
import { LiveRefresh } from "@/components/LiveRefresh";
import { githubLimitedUntil, isDemo, pollSeconds } from "@/lib/data";

const plexSans = IBM_Plex_Sans({ variable: "--font-plex-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
const plexMono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Stage Director",
  description: "Move code from local to staging to live, safely.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${plexSans.variable} ${plexMono.variable} font-sans antialiased`}>
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 rounded-lg bg-card px-4 py-3 font-medium">
          Skip to content
        </a>
        <RunsProvider idleMs={pollSeconds() * 1000}>
          <LiveRefresh demo={isDemo()} limitedUntil={githubLimitedUntil()} everyMs={pollSeconds() * 1000} />
          <main id="main" className="min-h-screen px-4 pt-8 pb-[max(12rem,calc(var(--run-panel-space,0px)+1.5rem))] sm:px-6 sm:pt-10 sm:pb-[max(2.5rem,calc(var(--run-panel-space,0px)+1.5rem))]">{children}</main>
          <RunWindow />
        </RunsProvider>
      </body>
    </html>
  );
}
