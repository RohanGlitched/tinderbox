// Minimal Solana JSON-RPC client. Mainnet is read-only (supply, decimals, authorities).
// Devnet is the only cluster we ever send transactions to (see worker/commit.ts).
import { Gate, fetchJSON } from "./http";

const gate = new Gate({ name: "solana-rpc", maxInFlight: 2, minSpacingMs: 250, perMinute: 120 });

export type Cluster = "mainnet" | "devnet";
export function rpcUrl(cluster: Cluster) {
  return cluster === "mainnet"
    ? process.env.SOLANA_RPC_MAINNET || "https://api.mainnet-beta.solana.com"
    : process.env.SOLANA_RPC_DEVNET || "https://api.devnet.solana.com";
}

let id = 0;
export async function rpc<T>(cluster: Cluster, method: string, params: unknown[], ttlMs = 0): Promise<T> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params });
  const r = await fetchJSON<{ result?: T; error?: { message: string } }>({
    source: `solana-${cluster}`, gate, url: rpcUrl(cluster), logPath: method, method: "POST", body, ttlMs,
  });
  if (r.data.error) throw new Error(`rpc ${method}: ${r.data.error.message}`);
  return r.data.result as T;
}

export type MintInfo = { decimals: number; mintAuthority: string | null; freezeAuthority: string | null; supply: string };

export const solanaApi = {
  async mintInfo(mint: string): Promise<(MintInfo & { program: string }) | null> {
    const r = await rpc<{ value: { owner: string; data: { parsed?: { info: MintInfo } } } | null }>(
      "mainnet", "getAccountInfo", [mint, { encoding: "jsonParsed" }], 6 * 3600_000);
    const info = r.value?.data?.parsed?.info;
    return info ? { ...info, program: r.value!.owner } : null;
  },
  slot: (cluster: Cluster) => rpc<number>(cluster, "getSlot", [{ commitment: "confirmed" }]),
};
