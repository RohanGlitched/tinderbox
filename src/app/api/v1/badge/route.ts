import { NextResponse } from "next/server";
import { getBoard } from "@/lib/data";

export const revalidate = 60;

// shields.io endpoint badge: the age of the live board, so README numbers can never sit unnoticed far from the live site.
// Use: https://img.shields.io/endpoint?url=https://tinderbox-six.vercel.app/api/v1/badge
export async function GET() {
  const b = await getBoard();
  if (!b) return NextResponse.json({ schemaVersion: 1, label: "live board", message: "not computed yet", color: "lightgrey" }, { headers: { "cache-control": "public, s-maxage=60" } });
  const min = Math.max(0, Math.round((Date.now() - b.at) / 60_000));
  const age = min < 60 ? `${min} min old` : `${Math.round(min / 60)} h old`;
  const c = b.counts;
  const rated = c.low + c.moderate + c.high + c.veryhigh + c.extreme;
  return NextResponse.json(
    { schemaVersion: 1, label: `live board ${b.version}`, message: `${rated} rated, ${c.extreme} Extreme, ${age}`, color: min <= 30 ? "brightgreen" : min <= 120 ? "yellow" : "red" },
    { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=300", "access-control-allow-origin": "*" } },
  );
}
