import { NextRequest, NextResponse } from "next/server";
import { guardSignup, markNotified, memoryStore } from "@/lib/waitlist-guard.mjs";

// Per-instance store: limits hold while the instance lives (see src/lib/waitlist-guard.mjs for the numbers).
const store = memoryStore();

export async function POST(req: NextRequest) {
  try {
    const ip =
      req.headers.get("x-real-ip") ??
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      "unknown";
    let body: unknown = null;
    try {
      body = await req.json();
    } catch {
      body = null;
    }

    const verdict = await guardSignup({ body, ip, store });
    if (verdict.status !== 200) {
      return NextResponse.json(verdict.body, { status: verdict.status });
    }

    const resendKey = process.env.RESEND_API_KEY;
    const notifyEmail = process.env.WAITLIST_NOTIFY_EMAIL;

    if (verdict.notify && resendKey && notifyEmail) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: "DawnBrief <onboarding@resend.dev>",
          to: notifyEmail,
          subject: `[DawnBrief Waitlist] ${verdict.email}`,
          text: `New waitlist signup: ${verdict.email}\nTime: ${new Date().toISOString()}`,
        }),
      });
      if (res.ok) {
        await markNotified({ store, key: verdict.key });
      } else {
        console.error("Resend failed:", res.status);
      }
    } else if (!verdict.notify) {
      console.log(`[waitlist] accepted without notification (${verdict.reason})`);
    }

    return NextResponse.json(verdict.body);
  } catch (error) {
    console.error("Waitlist error:", error);
    return NextResponse.json(
      { error: "Failed to join waitlist" },
      { status: 500 }
    );
  }
}
