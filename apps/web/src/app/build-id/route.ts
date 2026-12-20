import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Which version of the site is live. Open pages ask this every few minutes
 * and, when it no longer matches their own, offer (or do) a refresh.
 */
export function GET() {
  return NextResponse.json(
    { buildId: process.env.NEXT_PUBLIC_BUILD_ID ?? null },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
