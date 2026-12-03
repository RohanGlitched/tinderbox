import Link from "next/link";
import { getBoard, getMarket } from "@/lib/data";
import { SparkCalc } from "@/components/SparkCalc";
import { niceSpend } from "@/components/niceSpend";
import { CannotChip, CgCredit, Chip, PageHead, Sec } from "@/components/bits";
import { TokenPicker } from "@/components/TokenPicker";
import { SCENARIOS } from "@/lib/model/params";
import { kfmt, label, usd, utc } from "@/lib/format";
import type { ScenarioId, Side } from "@/lib/model/params";

export async function SparkView({ pick }: { pick?: string }) {
  const sp: Record<string, string | undefined> = { coin: pick };
  const board = await getBoard();
  if (!board) return <div className="wrap" style={{ padding: "80px 24px" }}><h1 className="hero-h">No board yet</h1></div>;
  const coin = sp.coin && board.slats.some((s) => s.coin === sp.coin) ? sp.coin : board.danger?.coin ?? board.slats.find((s) => !s.cannotRate)?.coin ?? board.slats[0].coin;
  const m = await getMarket(coin);
  if (!m) return <div className="wrap" style={{ padding: "80px 24px" }}><h1 className="hero-h">Market not found</h1></div>;
  const w = m.slat.worst;
  const side: Side = sp.side === "down" ? "down" : sp.side === "up" ? "up" : w.side;
  const sc: ScenarioId = sp.sc === "cautious" || sp.sc === "hot" ? sp.sc : "central";
  const spend = niceSpend(w.spark);
  const C = m.params?.central ?? SCENARIOS.central;

  return (
    <>
      <PageHead
        crumbs={[{ href: "/board", label: "Board" }, { label: "Calculator" }]}
        title="Spark calculator"
        sub="Pick a market and a spend. See how far it moves the price through the real firebreak, and how many dollars of leveraged positions that move force-closes."
      >
        <div className="row" style={{ alignItems: "end" }}>
          <div style={{ minWidth: 260, maxWidth: 420, flex: "1 1 260px" }}>
            <TokenPicker current={coin} options={board.slats.map((s) => ({ coin: s.coin, label: s.cannotRate ? `${s.symbol}, cannot rate` : `${s.symbol}, ${label(s.worst.cls)}, ${kfmt(s.worst.k)}×` }))} />
          </div>
          {m.slat.cannotRate ? (
            <div className="row" style={{ alignItems: "center" }} data-c="none">
              <CannotChip />
              <span className="note">No rating for {m.symbol}: {(m.slat.flags ?? []).find((f) => f.severity === "block")?.message ?? "the inputs fail the sanity checks."}</span>
            </div>
          ) : (
            <div className="row" style={{ alignItems: "center" }} data-c={w.cls}>
              <Chip c={w.cls} />
              <span className="note">Rated {utc(m.at)}: {usd(w.spark)} sets off {usd(w.q)}</span>
            </div>
          )}
        </div>
      </PageHead>

      <section className="body-sec" style={{ paddingTop: 36 }} aria-label={`Spark calculator for ${m.symbol}`}>
        <div className="body-in">
          <SparkCalc key={coin} inputs={m.inputs} symbol={m.symbol} coin={m.coin} ladderAt={m.ladder?.at ?? null} params={m.params} cls={w.cls} rated={(w as { pathUsed?: "spot" | "perp" | "index" }).pathUsed ?? w.path ?? "spot"} initial={{ side, scenario: sc, spend, solanaOnly: false, path: (w as { pathUsed?: "spot" | "perp" | "index" }).pathUsed ?? w.path ?? "spot" }} syncUrl />
          <CgCredit onchain jup />
          <p className="note" style={{ marginTop: 6 }}>Inputs for {m.symbol} rated {utc(m.at)}. <Link href={`/m/${m.coin}`}>Full market page</Link>.</p>
        </div>
      </section>

      <Sec id="how" eyebrow="How to read it" title="Two curves and a staircase" alt>
        <div className="split even">
          <div className="prose">
            <p><b>The pale line is the firebreak</b>: the dollars of spot you would have to buy (or sell) to move the price by the amount on the horizontal axis. It adds the depth of the exchange spot books (de-duplicated and weighted by trust) to Solana&apos;s, which comes from live Jupiter quotes.</p>
            <p><b>The coloured line is the fuel</b>: leveraged positions whose liquidation price that move crosses. Both share one dollar scale, so where fuel sits above the firebreak, a fire pays for itself.</p>
            <p><b>Run the cascade</b> to watch forced buying (or selling) from each burnt ring push the price into the next ring, until the firebreak holds. Each step is one round of the fixed-point iteration, not an animation for effect.</p>
          </div>
          <div>
            <h3 style={{ margin: "0 0 10px", font: "600 20px var(--cond)" }}>Central assumptions{m.params ? " for this market" : ""}</h3>
            <dl className="kv">
              <dt>Hedged share h</dt><dd className="num">{Math.round(C.hedged * 100)}%</dd>
              <dt>Leverage mix</dt><dd className="num">{Object.entries(C.levMix).map(([l, x]) => `${l}x ${Math.round(x * 100)}%`).join(", ")}</dd>
              <dt>Entry window</dt><dd className="num">{C.entryDays} days, volume-weighted</dd>
              <dt>CEX depth beyond ±2%</dt><dd className="num">(x / 2%)^{C.depthExp}</dd>
              <dt>Pass-through α, resilience R</dt><dd className="num">{C.alpha}, {C.resilience}</dd>
              <dt>Brink floor</dt><dd className="num">{C.brink * 100}%</dd>
              <dt>Q</dt><dd className="num">{C.qShare * 100}% of leveraged OI</dd>
            </dl>
            <p className="note" style={{ marginTop: 10 }}>Cautious and Hot sets, and why each number was chosen: <Link href="/docs/model#scenarios">the model</Link>.</p>
          </div>
        </div>
      </Sec>
    </>
  );
}
