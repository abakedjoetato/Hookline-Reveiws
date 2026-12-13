import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Deployment check: which code the website runs, which API address its /api
 * forwarding was built with, and which code that API reports. If the two
 * commits differ, one service is running an old build.
 */
export async function GET() {
  const web = {
    commit: process.env.RAILWAY_GIT_COMMIT_SHA || null,
    branch: process.env.RAILWAY_GIT_BRANCH || null,
    deploymentId: process.env.RAILWAY_DEPLOYMENT_ID || null,
    service: process.env.RAILWAY_SERVICE_NAME || null,
  };

  const origin = process.env.BUILD_API_ORIGIN || "";
  let apiHost: string | null = null;
  try {
    apiHost = new URL(origin).host;
  } catch {
    apiHost = null;
  }

  let api: { reachable: boolean; commit?: string | null; branch?: string | null; service?: string | null; error?: string };
  try {
    const res = await fetch(`${origin}/api/v1/health`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    const body = await res.json().catch(() => ({}));
    api = {
      reachable: res.ok,
      commit: body?.version?.commit ?? null,
      branch: body?.version?.branch ?? null,
      service: body?.version?.service ?? null,
    };
  } catch (e: any) {
    api = { reachable: false, error: e?.message || "unreachable" };
  }

  const match =
    web.commit && api.commit ? web.commit === api.commit : null; // null = can't tell

  return NextResponse.json(
    { web, apiForwardedTo: apiHost, api, sameCommit: match },
    { headers: { "Cache-Control": "no-store" } },
  );
}
