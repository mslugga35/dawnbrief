import { NextRequest, NextResponse } from "next/server";
import { d1StoreFor, memoryStore } from "@/lib/waitlist-guard.mjs";
import { handleWaitlist, pickEnv } from "@/lib/waitlist-flow.mjs";

// Fallback store: used only when the WAITLIST_DB binding is missing (the flow then alerts "no-durable-store").
const fallbackStore = memoryStore();
const MAX_BODY = 4096;

type CfCtx = { env?: Record<string, unknown>; ctx?: { waitUntil?(p: Promise<unknown>): void } };

/**
 * Cloudflare Pages bindings + waitUntil. next-on-pages keeps the request context under
 * Symbol.for("__cloudflare-request-context__"); OpenNext under Symbol.for("__cloudflare-context__").
 * Plain vars are also on process.env. The live log line says durable=true once the D1 binding is found.
 */
function cf(): { env: Record<string, unknown>; waitUntil?: (p: Promise<unknown>) => void } {
  const g = globalThis as Record<symbol, CfCtx | undefined>;
  const c = g[Symbol.for("__cloudflare-request-context__")] ?? g[Symbol.for("__cloudflare-context__")];
  return { env: { ...process.env, ...(c?.env ?? {}) }, waitUntil: c?.ctx?.waitUntil?.bind(c.ctx) };
}

export async function POST(req: NextRequest) {
  try {
    const { env, waitUntil } = cf();
    const db = env.WAITLIST_DB as Parameters<typeof d1StoreFor>[0] | undefined;
    // Only Cloudflare's own header is trusted; without it every request shares one bucket.
    const ip = req.headers.get("cf-connecting-ip") ?? "no-cf-ip";
    if (Number(req.headers.get("content-length") || 0) > MAX_BODY) {
      return NextResponse.json({ error: "Valid email required" }, { status: 413 });
    }
    const raw = await req.text();
    let body: unknown = null;
    if (raw.length <= MAX_BODY) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = null;
      }
    }

    const r = await handleWaitlist({
      store: db ? d1StoreFor(db) : fallbackStore,
      env: pickEnv(env),
      site: "DawnBrief",
      from: "DawnBrief <onboarding@resend.dev>",
      ip,
      body,
    });
    console.log(`[waitlist] ${r.log}`);
    const pending = r.flush().catch(() => undefined);
    if (waitUntil) waitUntil(pending);
    else await pending;
    return NextResponse.json(r.body, { status: r.status });
  } catch (error) {
    console.error("Waitlist error:", error instanceof Error ? error.name : "unknown");
    return NextResponse.json({ error: "Failed to join waitlist" }, { status: 500 });
  }
}
