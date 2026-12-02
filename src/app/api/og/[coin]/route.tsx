import { ImageResponse } from "next/og";
import { getMarket } from "@/lib/data";
import { label, usd } from "@/lib/format";

export const runtime = "nodejs";

const BG: Record<string, [string, string]> = {
  low: ["#2f7d3a", "#ffffff"],
  moderate: ["#2766a8", "#ffffff"],
  high: ["#d9b21c", "#1f2d26"],
  veryhigh: ["#dd6e1a", "#1f2d26"],
  extreme: ["#b7211b", "#ffffff"],
};

// The Fire Watch card image: the market's danger class as a roadside sign.
export async function GET(_req: Request, { params }: { params: Promise<{ coin: string }> }) {
  const { coin } = await params;
  const m = await getMarket(coin);
  if (!m) return new Response("not found", { status: 404 });
  const s = m.slat.worst;
  const [bg, ink] = BG[s.cls];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#e6eae3", padding: 36, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, border: "12px solid #4e3a2c", background: bg, color: ink, padding: "36px 44px", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 40 }}>{m.symbol} fire danger today</div>
          <div style={{ display: "flex", fontSize: 150, fontWeight: 800, letterSpacing: -4, lineHeight: 1 }}>{label(s.cls).toUpperCase()}</div>
          <div style={{ display: "flex", fontSize: 34 }}>
            {usd(s.spark)} of spot {s.side === "up" ? "buying" : "selling"} triggers {usd(s.q)} of {s.side === "up" ? "short" : "long"} liquidations
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", color: "#56655c", fontSize: 24, marginTop: 14 }}>
          <span>Tinderbox</span>
          <span>Data provided by Coingecko</span>
        </div>
      </div>
    ),
    { width: 1000, height: 1000, headers: { "cache-control": "public, max-age=300" } },
  );
}
