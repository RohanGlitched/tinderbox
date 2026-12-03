import { getBoard } from "@/lib/data";
import { PageHead, CgCredit } from "@/components/bits";
import { PositionTool } from "@/components/PositionTool";

export const revalidate = 300;
export const metadata = { title: "Your position", description: "How much spot buying or selling reaches your liquidation price, on the same model as the board." };

export default async function Position() {
  const board = await getBoard();
  const slats = (board?.slats ?? []).filter((s) => !s.cannotRate);
  const options = slats.map((s) => ({ coin: s.coin, symbol: s.symbol }));
  const initial = board?.danger?.coin ?? slats[0]?.coin ?? "";
  return (
    <>
      <PageHead
        crumbs={[{ href: "/", label: "Home" }, { label: "Your position" }]}
        title="How much spot reaches your liquidation?"
        sub="Type your position the way you would say it, like &quot;SOON long 10x entry 0.42&quot;, with no address. Or paste a wallet (Jupiter Perps or Hyperliquid), or the liquidation price from your venue. Tinderbox answers in dollars of spot, set beside the spark that starts a cascade."
      />
      <section className="body-sec">
        <div className="body-in">
          {options.length ? <PositionTool options={options} initial={initial} /> : <p className="status">The first scan has not run yet.</p>}
          <CgCredit onchain jup />
        </div>
      </section>
    </>
  );
}
