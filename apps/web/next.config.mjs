/**
 * The browser always calls same-origin /api/v1/* (cookies stay first-party).
 * In production the reverse proxy (see infrastructure/docker/Caddyfile) sends
 * /api and /socket.io straight to the API. These rewrites cover local `next dev`
 * and any deployment without a proxy in front.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// Development convenience: share the repo-root .env (Next only reads apps/web/.env*)
if (process.env.NODE_ENV !== "production") {
  try {
    process.loadEnvFile(path.join(here, "../../.env"));
  } catch {
    /* not present */
  }
}
const apiOrigin = process.env.API_INTERNAL_URL || "http://localhost:4000";

// This build's own id: the deployed commit when the build can see it, plus
// the build time, so every deploy gets a new one. Pages compare it with /build-id to notice a
// newer version is live (see UpdateWatcher).
const buildId = `${(process.env.RAILWAY_GIT_COMMIT_SHA || "local").slice(0, 12)}-${Date.now().toString(36)}`;

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  // The mic and tab sharing are for hosts streaming on TheQueue; only our own pages may ask
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), display-capture=(self), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // Trace dependencies from the monorepo root so workspace packages are bundled
  outputFileTracingRoot: path.join(here, "../.."),
  // Turbopack (the default bundler) needs the same monorepo root
  turbopack: { root: path.join(here, "../..") },
  poweredByHeader: false,
  // Next normally redirects "/socket.io/" to "/socket.io", which the live
  // connection can't follow (the API only answers "/socket.io/"), so pages
  // kept retrying forever and fell back to slow checks. Keep slashes as sent.
  skipTrailingSlashRedirect: true,
  // The API address the /api rewrites were built with, for the /version check
  env: { BUILD_API_ORIGIN: apiOrigin, NEXT_PUBLIC_BUILD_ID: buildId },
  generateBuildId: async () => buildId,
  // Never ship source maps to browsers: visitors only get minified bundles,
  // not the original TypeScript. (Next's default, pinned so it can't drift.)
  productionBrowserSourceMaps: false,
  transpilePackages: [
    "@platform/ui",
    "@platform/types",
    "@platform/config",
    "@platform/validation",
    "@platform/api-client",
  ],
  async rewrites() {
    return [
      { source: "/api/v1/:path*", destination: `${apiOrigin}/api/v1/:path*` },
      { source: "/socket.io/", destination: `${apiOrigin}/socket.io/` },
      { source: "/socket.io/:path*", destination: `${apiOrigin}/socket.io/:path*` },
    ];
  },
  async headers() {
    const frameable = securityHeaders.filter((h) => h.key !== "X-Frame-Options");
    return [
      // Everything except the overlay may not be framed
      { source: "/((?!overlay/).*)", headers: securityHeaders },
      // The OBS overlay is loaded as a browser source, which may frame it
      { source: "/overlay/:path*", headers: frameable },
    ];
  },
};

export default nextConfig;
