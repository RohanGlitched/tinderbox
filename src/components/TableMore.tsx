"use client";
import { useState, type ReactNode } from "react";

/** A table that shows its first rows and a "show all" control for the rest. */
export function TableMore({ head, rows, limit = 8, foot, noun = "rows" }: { head: ReactNode; rows: ReactNode[]; limit?: number; foot?: ReactNode; noun?: string }) {
  const [all, setAll] = useState(false);
  const hidden = Math.max(0, rows.length - limit);
  return (
    <>
      <div className="tbl-wrap" tabIndex={0} role="group" aria-label="Table, scrollable">
        <table className="tbl">
          <thead>{head}</thead>
          <tbody>{all ? rows : rows.slice(0, limit)}{foot}</tbody>
        </table>
      </div>
      {hidden > 0 && (
        <button type="button" className="btn sm more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? `Show the top ${limit} only` : `Show all ${rows.length} ${noun}`}
        </button>
      )}
    </>
  );
}
