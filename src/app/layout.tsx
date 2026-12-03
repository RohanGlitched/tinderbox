import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, IBM_Plex_Sans_Condensed } from "next/font/google";
import "./globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { SnapshotBanner } from "@/components/SnapshotBanner";
import { TourBar } from "@/components/Tour";
import { getBoard } from "@/lib/data";

const sans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-sans", display: "optional" });
const cond = IBM_Plex_Sans_Condensed({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-cond", display: "optional", preload: false });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-mono", display: "optional" });

export async function generateMetadata(): Promise<Metadata> {
  const board = await getBoard().catch(() => null);
  const img = `/api/og/${board?.danger?.coin ?? board?.slats?.[0]?.coin ?? "sol"}`;
  const title = "Tinderbox: fire-danger ratings for Solana perps";
  const description = "Tinderbox rates every perpetual-futures market on a Solana token by how little spot buying it takes to start a liquidation cascade.";
  return {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3104"),
  title: { default: "Tinderbox: fire-danger ratings for Solana perps", template: "%s · Tinderbox" },
  description:
    description,
  alternates: { canonical: "/" },
  openGraph: { type: "website", siteName: "Tinderbox", title, description, url: "/", images: [{ url: img, width: 1200, height: 630, alt: "Tinderbox fire-danger rating" }] },
  twitter: { card: "summary_large_image", title, description, images: [img] },
  };
}

export const viewport: Viewport = { colorScheme: "dark light" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${cond.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem("tinderbox-theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}` }} />
        <meta name="theme-color" content="#101114" media="(prefers-color-scheme: dark)" />
        <meta name="theme-color" content="#f5f6f8" media="(prefers-color-scheme: light)" />
      </head>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <Header />
        <SnapshotBanner />
        <main id="main">{children}</main>
        <Footer />
        <TourBar />
      </body>
    </html>
  );
}
