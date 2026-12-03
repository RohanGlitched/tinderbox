import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";
import { RATE_HEADERS, softLimit } from "@/lib/ratelimit";
import { registerWebhook, webhookMessage, WEBHOOK_MESSAGE_TTL_MS } from "@/lib/webhook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type" };

export async function OPTIONS() {
  return new Response(null, { headers: CORS });
}

// GET /api/v1/watch/webhook -> how to attach a webhook, and the exact message to sign
export async function GET(req: Request) {
  const lim = softLimit(req);
  if (lim.blocked) return lim.blocked;
  const ts = Date.now();
  return NextResponse.json(
    {
      accepts: ["https://discord.com/api/webhooks/<id>/<token>", "https://discordapp.com/api/webhooks/<id>/<token>", "https://hooks.slack.com/services/T…/B…/…"],
      post: { subscription: "payment signature of the verified payment", wallet: "payer address", action: "set | remove (default set)", webhookUrl: "required for set", sparkLine: "optional dollars: also alert when Spark@Q falls under it", ts: "ms since epoch, within 10 minutes", signature: "ed25519 signature (base58 or base64) by the payer wallet over the message below" },
      message: "Tinderbox Fire Watch webhook\nsubscription: <id>\naction: <set|remove>\nurl-sha256: <hex sha256 of webhookUrl, or - for remove>\nts: <ts>",
      example: webhookMessage("<id>", "set", "<webhookUrl>", ts).replace(/url-sha256: [0-9a-f]{64}/, "url-sha256: <sha256(webhookUrl)>"),
      ttlMs: WEBHOOK_MESSAGE_TTL_MS,
      note: "A test message is sent to the webhook first; it is stored only if the webhook accepts it. One webhook per subscription. The token is never shown again.",
    },
    { headers: { ...CORS, ...RATE_HEADERS, ...lim.rl, "cache-control": "public, s-maxage=300" } },
  );
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send a JSON body." }, { status: 400, headers: CORS });
  }
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
  const r = await registerWebhook({ store: getStore(), body: (body && typeof body === "object" ? body : {}) as never, ip });
  return NextResponse.json(r.json, { status: r.status, headers: { ...CORS, "cache-control": "no-store" } });
}
