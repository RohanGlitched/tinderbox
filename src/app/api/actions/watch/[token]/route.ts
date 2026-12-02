import { GET as baseGET, POST as basePOST, OPTIONS } from "../route";

export const dynamic = "force-dynamic";

function withToken(req: Request, token: string) {
  const u = new URL(req.url);
  u.pathname = "/api/actions/watch";
  u.searchParams.set("token", token);
  return new Request(u, { method: req.method, headers: req.headers, body: req.method === "POST" ? req.body : undefined, duplex: "half" } as RequestInit);
}

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  return baseGET(withToken(req, (await params).token));
}
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  return basePOST(withToken(req, (await params).token));
}
export { OPTIONS };
