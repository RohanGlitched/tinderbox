import Link from "next/link";
import { getBoard, getMarket } from "@/lib/data";
import { SparkCalc } from "@/components/SparkCalc";
import { CgCredit } from "@/components/bits";
import { TokenPicker } from "@/components/TokenPicker";
import { SCENARIOS } from "@/lib/model/params";
import { label, utc } from "@/lib/format";
import type { ScenarioId, Side } from "@/lib/model/params";

export const metadata = { title: "Spark calculator", description: "How little spot buying ignites how much leverage, on any rated perp market." };

export default async function SparkPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const board = await getBoard();
  if (!board) return <div className="wrap section"><h1 className="page-title">No board yet</h1></div>;
  const coin = sp.coin && board.slats.some((s) => s.coin === sp.coin) ? sp.coin : board.danger?.coin ?? board.slats[0].coin;
  const m = await getMarket(coin);
  if (!m) return <div className="wrap section"><h1 className="page-title">Market not found</h1></div>;
  const side: Side = sp.side === "down" ? "down" : sp.side === "up" ? "up" : m.slat.worst.side;
  const sc: ScenarioId = sp.sc === "cautious" || sp.sc === "hot" ? sp.sc : "central";
  const spend = Math.min(1e9, Math.max(100, Number(sp.usd) || 100_000));
  const C = SCENARIOS.central;

  return (
    <div className="wrap">
      <section className="section-tight">
        <h1 className="page-title">Spark calculator</h1>
        <p className="lede" style={{ maxWidth: "62ch" }}>Pick a market and a spend. See how far it moves the price through the real firebreak, and how much leveraged fuel that move burns.</p>
        <div style={{ marginTop: 20, maxWidth: 520 }}>
          <TokenPicker current={coin} options={board.slats.map((s) => ({ coin: s.coin, label: `${s.symbol}, ${label(s.worst.cls)}` }))} />
        </div>
      </section>
      <section style={{ marginTop: 12 }} aria-label={`Spark calculator for ${m.symbol}`}>
        <SparkCalc key={coin} inputs={m.inputs} symbol={m.symbol} coin={m.coin} ladderAt={m.ladder?.at ?? null} initial={{ side, scenario: sc, spend, solanaOnly: sp.sol === "1" }} syncUrl />
        <CgCredit onchain jup />
        <p className="note">Inputs for {m.symbol} rated {utc(m.at)}. <Link href={`/m/${m.coin}`}>Full market page</Link>.</p>
      </section>

      <section className="section cols" aria-labelledby="how-h">
        <div className="span-6">
          <h2 id="how-h">How to read this</h2>
          <div className="measure" style={{ marginTop: 12 }}>
            <p>The pink curve is the firebreak: dollars of spot you would have to buy (or sell) to move the price by the amount on the horizontal axis. It adds the depth of the venues behind Hyperliquid&apos;s oracle to Solana&apos;s, which comes from live Jupiter quotes.</p>
            <p>The ochre curve is fuel: leveraged positions whose liquidation price that move crosses. Both share one dollar scale, so where fuel sits above the firebreak, a fire pays for itself.</p>
            <p>Run the cascade to watch forced buying (or selling) from each burnt ring push the price into the next ring, until the firebreak holds. Each step is one round of the fixed-point iteration, not an animation for effect.</p>
          </div>
        </div>
        <div className="span-6">
          <h2>Central assumptions</h2>
          <table className="tbl" style={{ marginTop: 12 }}>
            <tbody>
              <tr><td>Hedged share h</td><td className="r num">{Math.round(C.hedged * 100)}%</td></tr>
              <tr><td>Leverage mix</td><td className="r num">{Object.entries(C.levMix).map(([l, w]) => `${l}x ${Math.round(w * 100)}%`).join(", ")}</td></tr>
              <tr><td>Entry window</td><td className="r num">{C.entryDays} days, volume-weighted</td></tr>
              <tr><td>CEX depth beyond ±2%</td><td className="r num">(x / 2%)^{C.depthExp}</td></tr>
              <tr><td>Pass-through α, resilience R</td><td className="r num">{C.alpha}, {C.resilience}</td></tr>
              <tr><td>Brink floor</td><td className="r num">{C.brink * 100}%</td></tr>
              <tr><td>Q</td><td className="r num">{C.qShare * 100}% of leveraged OI</td></tr>
            </tbody>
          </table>
          <p className="note" style={{ marginTop: 10 }}>Cautious and Hot sets, and why each number was chosen: <Link href="/docs/model">the model</Link>.</p>
        </div>
      </section>
    </div>
  );
}
