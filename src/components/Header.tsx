import { getBoard } from "@/lib/data";
import { kfmt } from "@/lib/format";
import { HeaderBar } from "@/components/HeaderBar";

export async function Header() {
  const board = await getBoard();
  const markets = (board?.slats ?? []).map((s) => ({ coin: s.coin, symbol: s.symbol, name: s.name, cls: s.cannotRate ? null : s.worst.cls, k: s.cannotRate ? "" : kfmt(s.worst.k) }));
  const stamp = board ? `Snapshot ${new Date(board.at).toISOString().slice(0, 16).replace("T", " ")} UTC` : "No snapshot yet";
  return <HeaderBar markets={markets} stamp={stamp} />;
}
