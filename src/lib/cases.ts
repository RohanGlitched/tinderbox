// Case files: cited figures only. Every figure names the page it came from. Where reports
// disagree, every version is shown. Figures we could not read on the page itself are marked.
// Verified Dec 2 2026 by reading each source; pages that refused automated reading are labelled.

export type Cite = { label: string; url: string; date: string; read: boolean };
export type Figure = { what: string; value: string; cite: Cite; quote?: string };
export type CaseFile = {
  slug: string;
  token: string;
  coin: string | null;
  venue: string;
  date: string;
  kind: "spot" | "book" | "oracle";
  kindLabel: string;
  headline: string;
  summary: string;
  loss: string;
  timeline: { t: string; text: string }[];
  figures: Figure[];
  conflicts: string[];
  window: { from: number; to: number; event: number } | null;
  hlCoin: string | null;
  lesson: string;
};

const C = {
  theblockJelly: { label: "The Block", url: "https://www.theblock.co/post/348314", date: "2025-03-26", read: true },
  ctJelly: { label: "Cointelegraph", url: "https://cointelegraph.com/features/timeline-jelly-token-exploit-hyperliquid", date: "2025-03-28", read: true },
  coindeskJelly: { label: "CoinDesk", url: "https://www.coindesk.com/markets/2025/03/26/hyperliquid-delists-jellyjelly-after-vault-squeezed-in-usd13m-tussle", date: "2025-03-26", read: true },
  fxJelly: { label: "FXStreet", url: "https://www.fxstreet.com/cryptocurrencies/news/hyperliquid-escapes-liquidity-crisis-following-jellyjelly-short-squeeze-delists-token-202503262225", date: "2025-03-26", read: true },
  decryptJelly: { label: "Decrypt", url: "https://decrypt.co/311713", date: "2025-03", read: false },
  ctPopcat: { label: "Cointelegraph", url: "https://cointelegraph.com/news/hyperliquid-hlp-popcat-attack-3m-wipeout", date: "2025-11-13", read: true },
  yahooPopcat: { label: "CCN via Yahoo Finance", url: "https://finance.yahoo.com/news/hyperliquid-hit-third-market-manipulation-113215395.html", date: "2025-11-13", read: true },
  coindeskFart: { label: "CoinDesk", url: "https://www.coindesk.com/markets/2026/04/09/someone-tried-to-manipulate-fartcoin-s-price-with-a-usd145-million-long-it-crashed-50", date: "2026-04-09", read: true },
  ctMango: { label: "Cointelegraph", url: "https://cointelegraph.com/news/how-low-liquidity-led-to-mango-markets-losing-over-116-million", date: "2022-11-03", read: true },
  secMango: { label: "US SEC press release", url: "https://www.sec.gov/news/press-release/2023-13", date: "2023-01-20", read: true },
  certikMango: { label: "CertiK", url: "https://www.certik.com/blog/mango-market", date: "2022-10", read: true },
} satisfies Record<string, Cite>;

export const CASES: CaseFile[] = [
  {
    slug: "jellyjelly",
    token: "JELLYJELLY",
    coin: "jelly-my-jelly",
    venue: "Hyperliquid",
    date: "2025-03-26",
    kind: "spot",
    kindLabel: "Spot-driven short squeeze",
    headline: "One trader shorted a thin Solana memecoin, then bought its spot",
    summary:
      "A trader opened a large JELLYJELLY short on Hyperliquid, then the token's Solana spot price was pumped. The short was too large to close on the book, so Hyperliquid's vault (HLP) inherited it and sat on an unrealised loss of about $12M until validators delisted the market and settled it at $0.0095.",
    loss: "HLP unrealised loss about $12M (The Block) to $13.5M (CoinDesk)",
    timeline: [
      { t: "Mar 26, morning UTC", text: "A trader takes a large short on Hyperliquid's JELLYJELLY perp while holding the token's spot." },
      { t: "Mar 26, 13:00–14:00 UTC", text: "Coingecko's hourly aggregate spot price goes from $0.00904 to $0.04156 (+360% in the hour)." },
      { t: "Mar 26", text: "Binance and OKX announce JELLYJELLY perpetuals (The Block). CoinDesk mentions Binance only." },
      { t: "Mar 26", text: "HLP's unrealised loss reaches about $12M (The Block) or $13.5M at one point (CoinDesk)." },
      { t: "Mar 26", text: "Hyperliquid's validators vote to delist JELLY perps; the market settles at $0.0095." },
    ],
    figures: [
      { what: "Short size", value: "$4.1M", cite: C.ctJelly, quote: "took a $4.1 million short position to cancel the others out" },
      { what: "Short size", value: "$8M (paraphrase of the report)", cite: C.fxJelly },
      { what: "Short size", value: "$6M at 20x (search summary; page refused automated reading)", cite: C.decryptJelly },
      { what: "HLP unrealised loss", value: "about $12M", cite: C.theblockJelly, quote: "exacerbated HLP's unrealized losses to about $12 million" },
      { what: "HLP unrealised loss", value: "$13.5M at one point", cite: C.coindeskJelly },
      { what: "Settlement", value: "$0.0095", cite: C.ctJelly, quote: "closed the market with Jelly at $0.0095" },
      { what: "Delisting", value: "validator vote", cite: C.theblockJelly, quote: "the validator set convened and voted to delist JELLY perps" },
      { what: "Trader deposits", value: "$7.17M deposited, $6.26M withdrawn", cite: C.ctJelly, quote: "deposited $7.17 million into their accounts" },
      { what: "CEX perps", value: "Binance and OKX listed perps the same day", cite: C.theblockJelly, quote: "Binance and OKX listed perpetual futures trading for JELLYJELLY" },
      { what: "Spot move", value: "+400%", cite: C.ctJelly, quote: "the price of JELLY had pumped 400%" },
    ],
    conflicts: [
      "Short size: $4.1M (Cointelegraph), $8M (FXStreet), $6M (Decrypt, not read directly). We run the model at each.",
      "HLP loss: about $12M (The Block, FXStreet) or $13.5M at one point (CoinDesk).",
      "Spot move: +400% (Cointelegraph), about +500% (FXStreet), about +560% after Binance's announcement (CoinDesk). Coingecko's hourly aggregate shows +360% between two hourly closes.",
      "CEX listings: Binance and OKX (The Block, FXStreet); Binance only (CoinDesk).",
    ],
    window: { from: Date.UTC(2025, 2, 22), to: Date.UTC(2025, 2, 31), event: Date.UTC(2025, 2, 26, 14) },
    hlCoin: null,
    lesson: "When a token's spot lives only on Solana DEX pools, the Solana firebreak is the whole firebreak. A few hundred thousand dollars of spot can move it further than any CEX-listed token.",
  },
  {
    slug: "popcat",
    token: "POPCAT",
    coin: "popcat",
    venue: "Hyperliquid",
    date: "2025-11-12",
    kind: "book",
    kindLabel: "Book-driven long trap",
    headline: "A $20M bid wall appeared on the perp book, then vanished",
    summary:
      "About $3M of USDC left OKX, was split across 19 fresh wallets and opened leveraged POPCAT longs on Hyperliquid. A $20M buy wall near $0.21 propped the price, then was pulled; the longs liquidated into HLP, which showed a $4.9M loss.",
    loss: "HLP loss $4.9M (Cointelegraph; CCN gives $4.5M–4.9M)",
    timeline: [
      { t: "Nov 12", text: "About 3M USDC withdrawn from OKX and split across 19 new wallets (Cointelegraph)." },
      { t: "Nov 12", text: "Leveraged longs opened; a $20M buy wall built near $0.21 on Hyperliquid's book." },
      { t: "Nov 12, 12:00–16:00 UTC", text: "Hyperliquid's perp prints a high of $0.2208 while Coingecko's aggregate spot peaks at $0.1840 (14:00)." },
      { t: "Nov 12", text: "The wall is cancelled; POPCAT falls about 30% within seconds (CCN). The next 4 h perp candle's low is $0.1147." },
      { t: "Nov 13", text: "HLP shows a $4.9M loss." },
    ],
    figures: [
      { what: "Capital", value: "3M USDC from OKX over 19 wallets", cite: C.ctPopcat, quote: "split the funds into 19 fresh wallets" },
      { what: "Bid wall", value: "$20M near $0.21", cite: C.ctPopcat, quote: "built a $20 million buy wall near the $0.21 price point" },
      { what: "Leveraged longs", value: "over $26M opened", cite: C.ctPopcat, quote: "over $26 million in leveraged longs" },
      { what: "HLP loss", value: "$4.9M", cite: C.ctPopcat, quote: "showed a $4.9 million loss in the aftermath" },
      { what: "HLP loss", value: "$4.5M–4.9M", cite: C.yahooPopcat },
    ],
    conflicts: [
      "Cointelegraph ties the $26M of longs partly to HYPE; CCN describes them as POPCAT longs. Neither gives a liquidated total.",
    ],
    window: { from: Date.UTC(2025, 10, 9), to: Date.UTC(2025, 10, 17), event: Date.UTC(2025, 10, 12, 14) },
    hlCoin: "POPCAT",
    lesson: "The fire went through Hyperliquid's own book, not spot: the perp ran about 20% above aggregate spot at the top. A spot-only model cannot see this, so Tinderbox rates the book separately.",
  },
  {
    slug: "fartcoin",
    token: "FARTCOIN",
    coin: "fartcoin",
    venue: "Hyperliquid",
    date: "2026-04-09",
    kind: "book",
    kindLabel: "Book-driven long cascade",
    headline: "A 145M-token long, then a 50% hourly candle",
    summary:
      "An entity built a 145.24M-token FARTCOIN long on Hyperliquid. The price crashed 50% in one hourly candle, from $0.2519 to $0.1244, costing the wallets about $3M; two short-biased accounts were auto-deleveraged at $0.1929.",
    loss: "Trader loss about $3M (CoinDesk)",
    timeline: [
      { t: "Apr 8", text: "A 145.24M-token long is built across wallets on Hyperliquid (CoinDesk)." },
      { t: "Apr 8, 20:00–24:00 UTC", text: "Hyperliquid's 4 h candle high is $0.25624; Coingecko's aggregate spot peaks at $0.2216 (22:00)." },
      { t: "Apr 9", text: "One hourly candle falls from $0.2519 to $0.1244 on Hyperliquid." },
      { t: "Apr 9, 07:52", text: "Two short-biased accounts are auto-deleveraged at $0.1929." },
      { t: "Apr 9", text: "Aggregate spot's low is $0.1741: about −21% peak to trough, against about −50% on the perp." },
    ],
    figures: [
      { what: "Position", value: "145.24M tokens long", cite: C.coindeskFart, quote: "built a 145.24 million-token long position" },
      { what: "Crash", value: "$0.2519 → $0.1244 in one hourly candle", cite: C.coindeskFart, quote: "a single hourly candle from $0.2519 to $0.1244" },
      { what: "Loss", value: "about $3M", cite: C.coindeskFart, quote: "costing the entity behind the wallets roughly $3 million" },
      { what: "ADL", value: "$0.1929", cite: C.coindeskFart, quote: "Two short-biased accounts were auto-deleveraged at $0.1929" },
    ],
    conflicts: ["The article's address reads “usd145-million”, which could be $14.5M or $145M (addresses drop decimal points); 145.24M tokens at about $0.25 would be about $36M. We quote only the token count."],
    window: { from: Date.UTC(2026, 3, 5), to: Date.UTC(2026, 3, 12), event: Date.UTC(2026, 3, 8, 22) },
    hlCoin: "FARTCOIN",
    lesson: "Like POPCAT, the move was far larger on the perp than on spot. Book-driven cases are scored against the book spark, and marked outside the spot model.",
  },
  {
    slug: "mango",
    token: "MNGO",
    coin: "mango-markets",
    venue: "Mango Markets (Solana)",
    date: "2022-10-11",
    kind: "oracle",
    kindLabel: "Oracle pushed through thin spot",
    headline: "Thin MNGO spot moved the oracle, and the oracle moved $116M",
    summary:
      "An attacker held a large MNGO-PERP long on Mango Markets, then bought thin MNGO spot from about $0.03 to $0.91. The oracle followed spot, the perp position showed a paper profit, and the attacker borrowed against it, draining about $116M.",
    loss: "About $116M drained (Cointelegraph, SEC)",
    timeline: [
      { t: "Oct 11 2022", text: "Two accounts take opposite sides of 483M MNGO-PERP (CertiK)." },
      { t: "Oct 11 2022", text: "MNGO spot is bought from about $0.03 to $0.91 (Cointelegraph)." },
      { t: "Oct 11 2022", text: "The inflated collateral is borrowed against, draining about $116M." },
      { t: "Jan 2023", text: "The SEC charges the trader with market manipulation." },
    ],
    figures: [
      { what: "Drained", value: "over $116M", cite: C.ctMango, quote: "steal over $116 million" },
      { what: "Spot move", value: "$0.03 → $0.91", cite: C.ctMango, quote: "from $0.03 to $0.91" },
      { what: "Capital", value: "$5M USDC in one account (Cointelegraph) or 5M USDC in each of two accounts (CertiK)", cite: C.certikMango },
      { what: "Perp size", value: "483M MNGO-PERP", cite: C.certikMango },
      { what: "Enforcement", value: "SEC charges", cite: C.secMango, quote: "effectively draining all available assets from the Mango Markets platform" },
    ],
    conflicts: ["Capital: $5M in one account (Cointelegraph) or $10M across two (CertiK)."],
    window: null,
    hlCoin: null,
    lesson: "The first Solana case of the pattern: a perp priced from thin spot. Coingecko's on-chain pool history for MNGO in October 2022 is checked on this page; where it is missing we say so.",
  },
];

export const caseBySlug = (s: string) => CASES.find((c) => c.slug === s) ?? null;
