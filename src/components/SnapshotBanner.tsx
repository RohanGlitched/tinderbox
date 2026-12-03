import { getBoard } from "@/lib/data";
import { utc } from "@/lib/format";
import { usedFallbackRecently } from "@/lib/store";

/** When the live feed is behind (the worker, a data source or the Coingecko key has failed, or the store fell back to the committed files), say so
 * plainly and show the last sealed board instead of an empty page. Pages never call an upstream per visitor, so they keep serving that board. */
export async function SnapshotBanner() {
  const board = await getBoard().catch(() => null);
  if (!board) return null;
  const ageH = (Date.now() - board.at) / 3_600_000;
  const fb = usedFallbackRecently();
  if (ageH < 3 && !fb) return null;
  return (
    <div className="snap-banner" role="status">
      <b>Served from the sealed snapshot of {utc(board.at)}.</b> {fb ? "The live data store could not be reached, so this page shows the committed snapshot. " : ""}The live feed is behind by about {ageH < 1 ? "an hour or less" : ageH < 48 ? `${Math.round(ageH)} h` : `${Math.round(ageH / 24)} days`}, so every rating on this page is as of then. The record, the seals and the calculator all still work on that board.
    </div>
  );
}
