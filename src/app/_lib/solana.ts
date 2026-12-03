import type { Board } from "@/lib/types";

/** How much of the board's spark is Solana liquidity: the sum over rated markets, plus the median market. */
export function solanaOverall(board: Board | null) {
  if (!board) return null;
  const rated = board.slats.filter((s) => !s.cannotRate);
  const spark = rated.reduce((a, s) => a + s.worst.spark, 0);
  if (!(spark > 0)) return null;
  const sol = rated.reduce((a, s) => a + s.worst.sparkSolana, 0);
  const shares = rated.map((s) => s.worst.solanaShare).sort((a, b) => a - b);
  const median = shares.length ? shares[Math.floor(shares.length / 2)] : 0;
  const some = rated.filter((s) => s.worst.solanaShare >= 0.005).length;
  return { share: sol / spark, median, some, n: rated.length };
}
