import type { MetadataRoute } from "next";
import { getBoard } from "@/lib/data";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_SITE_URL || "https://tinderbox-six.vercel.app";
  const board = await getBoard().catch(() => null);
  const pages = ["", "/board", "/spark", "/position", "/record", "/watch", "/cases", "/cases/fight", "/pricing", "/about", "/docs", "/docs/model", "/docs/data", "/docs/api", "/docs/audit", "/docs/v1-8", "/docs/v1-7", "/docs/v1-6", "/docs/liq-check", "/docs/limits"];
  const at = board ? new Date(board.at) : new Date();
  return [
    ...pages.map((p) => ({ url: `${base}${p}`, lastModified: at })),
    ...(board?.slats ?? []).map((s) => ({ url: `${base}/m/${s.coin}`, lastModified: at })),
  ];
}
