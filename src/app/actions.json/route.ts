import { ACTION_HEADERS, blockchainId } from "@/lib/solana-actions";

// Solana Actions discovery file (https://solana.com/docs/advanced/actions#actionsjson): maps website URLs to the Action API paths, so a link
// to /watch, /m/<token>, /position or /faucet unfurls as a Blink. Served with the Actions CORS headers and the devnet chain id.
export const dynamic = "force-static";

const headers = { ...ACTION_HEADERS, "X-Blockchain-Ids": blockchainId("devnet") };

export async function GET() {
  return Response.json(
    {
      rules: [
        { pathPattern: "/watch", apiPath: "/api/actions/watch" },
        { pathPattern: "/m/*", apiPath: "/api/actions/watch/*" },
        { pathPattern: "/position", apiPath: "/api/actions/liquidation" },
        { pathPattern: "/faucet", apiPath: "/api/actions/faucet" },
        { pathPattern: "/api/actions/**", apiPath: "/api/actions/**" },
      ],
    },
    { headers },
  );
}
export async function OPTIONS() {
  return new Response(null, { headers });
}
