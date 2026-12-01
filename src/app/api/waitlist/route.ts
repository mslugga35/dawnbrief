import { NextRequest, NextResponse } from "next/server";
import { memoryStore } from "@/lib/waitlist-guard.mjs";
import { handleWaitlist } from "@/lib/waitlist-flow.mjs";

// Fallback store: used only when the WAITLIST_KV binding is missing (the flow then alerts "no-durable-store").
const fallbackStore = memoryStore();

type KV = { get(k: string): Promise<string | null>; put(k: string, v: string, o?: { expirationTtl?: number }): Promise<void> };

/** Cloudflare Pages bindings: next-on-pages keeps the request context under this global symbol; vars are also on process.env. */
function cfEnv(): Record<string, unknown> {
  const ctx = (globalThis as Record<symbol, { env?: Record<string, unknown> } | undefined>)[Symbol.for("__cloudflare-request-context__")];
  return { ...process.env, ...(ctx?.env ?? {}) };
}

export async function POST(req: NextRequest) {
  try {
    const env = cfEnv();
    const kv = env.WAITLIST_KV as KV | undefined;
    const ip =
      req.headers.get("cf-connecting-ip") ??
      req.headers.get("x-real-ip") ??
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      "unknown";
    let body: unknown = null;
    try {
      body = await req.json();
    } catch {
      body = null;
    }

    const r = await handleWaitlist({
      store: kv ?? fallbackStore,
      durable: !!kv,
      env,
      site: "DawnBrief",
      from: "DawnBrief <onboarding@resend.dev>",
      ip,
      body,
    });
    console.log(`[waitlist] ${r.log}`);
    return NextResponse.json(r.body, { status: r.status });
  } catch (error) {
    console.error("Waitlist error:", error);
    return NextResponse.json({ error: "Failed to join waitlist" }, { status: 500 });
  }
}
