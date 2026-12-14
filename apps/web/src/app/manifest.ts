import type { MetadataRoute } from "next";

/** Lets phones and computers install TheQueue as an app (home screen / dock) */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "TheQueue",
    short_name: "TheQueue",
    description: "Submit your tracks to live streamers' queues and follow your place in line.",
    start_url: "/?source=app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#09090b",
    theme_color: "#09090b",
    categories: ["music", "entertainment"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Live stations", url: "/hosts", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "My submissions", url: "/submissions", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
