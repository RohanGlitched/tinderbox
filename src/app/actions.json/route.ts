import { ACTION_HEADERS } from "@/lib/solana-actions";

export async function GET() {
  return Response.json(
    { rules: [{ pathPattern: "/watch", apiPath: "/api/actions/watch" }, { pathPattern: "/m/*", apiPath: "/api/actions/watch/*" }, { pathPattern: "/api/actions/**", apiPath: "/api/actions/**" }] },
    { headers: ACTION_HEADERS },
  );
}
export const OPTIONS = GET;
