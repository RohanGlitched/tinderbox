import Link from "next/link";
import { CopyButton } from "@/components/CopyButton";
import { PageHead, Sec } from "@/components/bits";
import { FAUCET } from "@/lib/faucet";
import { TEST_USDC_DEVNET } from "@/lib/solana-actions";
import { dialTo } from "@/lib/liquidation-action";
import { FaucetForm } from "./FaucetForm";

export const revalidate = 3600;
export const metadata = { title: "Devnet faucet", description: "Free devnet test-USDC with no value, to try the paid Fire Watch Blink with your own wallet." };

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://tinderbox-six.vercel.app";
const blinks = [
  { name: "1. Get test-USDC", path: "/api/actions/faucet", what: `Mints ${FAUCET.amountUsdc} test-USDC to your wallet, and a little devnet SOL if it has none.` },
  { name: "2. Fire Watch", path: "/api/actions/watch", what: "Pays 1 test-USDC to the treasury with a memo that names the market. The payment checker finalizes it." },
  { name: "3. Check my liquidation", path: "/api/actions/liquidation", what: "Reads your Jupiter Perps position on mainnet (read-only), signs a devnet memo, then offers Fire Watch." },
];

export default function Faucet() {
  return (
    <>
      <PageHead
        crumbs={[{ href: "/", label: "Home" }, { label: "Devnet faucet" }]}
        title="Test-USDC for trying the paid Blink"
        sub="Fire Watch costs 1 USDC on Solana devnet. Real devnet USDC needs a human faucet, so this one hands out Tinderbox's own test token. It has no value, cannot be sold, and only works here."
      >
        <div className="chips" role="list" aria-label="Status">
          <span className="schip warn" role="listitem"><i />Devnet only · no value</span>
          <span className="schip on" role="listitem"><i />Same token the Fire Watch Action charges</span>
        </div>
      </PageHead>

      <section className="body-sec">
        <div className="body-in">
          <FaucetForm amount={FAUCET.amountUsdc} />
        </div>
      </section>

      <Sec id="blinks" eyebrow="In order" title="Three Blinks, sixty seconds" alt sub="Each opens in dial.to on the devnet cluster. Set your wallet to devnet first (Phantom: Settings, Developer Settings, Testnet Mode).">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Step</th><th>What it does</th><th>Open</th></tr></thead>
            <tbody>
              {blinks.map((b) => (
                <tr key={b.path}>
                  <td><b>{b.name}</b></td>
                  <td>{b.what}</td>
                  <td>
                    <a href={dialTo(`${SITE}${b.path}`)} target="_blank" rel="noreferrer">Open in dial.to</a>{" "}
                    <CopyButton text={`solana-action:${SITE}${b.path}`} label="Copy link" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note" style={{ marginTop: 12 }}>After step 2 your payment appears under your wallet on <Link href="/watch">/watch</Link> once it is finalized, about a minute.</p>
      </Sec>

      <Sec id="facts" eyebrow="What it is" title="The token and the limits">
        <div className="tbl-wrap">
          <table className="tbl">
            <tbody>
              <tr><td>Token</td><td>Tinderbox test-USDC, 6 decimals, on Solana devnet: <a href={`https://explorer.solana.com/address/${TEST_USDC_DEVNET}?cluster=devnet`} target="_blank" rel="noreferrer"><code>{TEST_USDC_DEVNET}</code></a></td></tr>
              <tr><td>Per claim</td><td>{FAUCET.amountUsdc} test-USDC, plus 0.005 devnet SOL if the wallet holds almost none (enough for many Fire Watch fees).</td></tr>
              <tr><td>Limits</td><td>{FAUCET.perWalletPerDay} claims a day per wallet, {FAUCET.perIpPerDay} a day per network address, {FAUCET.perDay} a day in total. A wallet already holding {FAUCET.capUsdc} test-USDC or more is asked to spend it first.</td></tr>
              <tr><td>Who signs</td><td>The faucet key mints and pays the fee. Through the Blink your wallet also signs a memo, so you see exactly what you approve. On this page the server sends it for you.</td></tr>
              <tr><td>Mainnet</td><td>Never touched. This faucet only runs on devnet and refuses to sign anything else.</td></tr>
            </tbody>
          </table>
        </div>
      </Sec>
    </>
  );
}
