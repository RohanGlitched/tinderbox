import { ImageResponse } from "next/og";
import { getMarket } from "@/lib/data";
import { label, usd } from "@/lib/format";

export const runtime = "nodejs";

// The board palette (fill, ink, deeper edge), the same ramp as the site.
const BG: Record<string, [string, string, string]> = {
  low: ["#5b9fb0", "#0c1a1e", "#3f7a8a"],
  moderate: ["#d8c98a", "#221d0c", "#b3a463"],
  high: ["#dd8a35", "#241405", "#b36a1f"],
  veryhigh: ["#c1442f", "#ffffff", "#8f2f1f"],
  extreme: ["#8f2a6b", "#ffffff", "#5e1a45"],
  none: ["#2a2d34", "#eceef2", "#1e2127"],
};

// The Fire Watch card image: the market's danger class on the board's graphite, as a tile.
export async function GET(_req: Request, { params }: { params: Promise<{ coin: string }> }) {
  const { coin } = await params;
  const m = await getMarket(coin);
  if (!m) return new Response("not found", { status: 404 });
  const s = m.slat.worst;
  const cannot = !!m.slat.cannotRate;
  const [bg, ink, edge] = BG[cannot ? "none" : s.cls];
  const sub = cannot
    ? "Inputs fail the sanity checks, so no class is given"
    : `${usd(s.spark)} of spot ${s.side === "up" ? "buying" : "selling"} sets off ${usd(s.q)} of ${s.side === "up" ? "short" : "long"} liquidations`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#101114", padding: 40, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, borderRadius: 18, border: `2px solid ${edge}`, backgroundImage: `linear-gradient(160deg, ${bg} 0%, ${edge} 100%)`, color: ink, padding: "40px 48px", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 600, opacity: 0.92 }}>{m.symbol} fire danger</div>
          <div style={{ display: "flex", fontSize: 150, fontWeight: 800, letterSpacing: -4, lineHeight: 1 }}>{cannot ? "CANNOT RATE" : label(s.cls).toUpperCase()}</div>
          <div style={{ display: "flex", fontSize: 32, lineHeight: 1.25 }}>{sub}</div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", color: "#9aa2b0", fontSize: 24, marginTop: 16 }}>
          <span>Tinderbox</span>
          <span>Data provided by Coingecko</span>
        </div>
      </div>
    ),
    { width: 1000, height: 1000, headers: { "cache-control": "public, max-age=300" } },
  );
}
