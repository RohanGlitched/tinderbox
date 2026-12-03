import { NextResponse } from "next/server";
import { apiHeaders, cc } from "@/lib/http";
import { PROVENANCE_FIELDS, PROVENANCE_SOURCES, type Origin } from "@/lib/provenance";
import { ATTRIBUTION } from "@/lib/attribution";

// GET /api/v1/provenance: where every board and market-file field comes from (Coingecko endpoints, exchange public APIs,
// Hyperliquid, Jupiter, Solana RPC, or computed by Tinderbox). Static, derived from the pipeline code; CDN-cached for an hour.
export const dynamic = "force-static";

export async function GET() {
  const byOrigin: Record<string, string[]> = {};
  for (const f of PROVENANCE_FIELDS) (byOrigin[f.origin] ??= []).push(f.field);
  const origins = Object.keys(PROVENANCE_SOURCES) as Origin[];
  return NextResponse.json(
    {
      note: "Where each field of /api/v1/board and /api/v1/market/{coin} comes from. 'coingecko' fields are Coingecko-derived (endpoint named); 'exchange-public-api' are read from the exchanges' own public APIs; 'hyperliquid', 'jupiter' and 'solana-rpc' are read from those; 'tinderbox' are computed by the model from the others. refreshMin is the worker's refresh cadence in minutes.",
      origins: Object.fromEntries(origins.map((o) => [o, { ...PROVENANCE_SOURCES[o], fields: byOrigin[o] ?? [] }])),
      fields: PROVENANCE_FIELDS,
      attribution: ATTRIBUTION,
    },
    { headers: apiHeaders({ "cache-control": cc(3600, 86400) }) },
  );
}
