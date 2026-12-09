import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  // ML models and the MediaPipe WASM runtime (~19 MB before compression) are
  // self-hosted without content hashes: cache them for a week and revalidate
  // in the background, so return visits start effects without re-downloading.
  async headers() {
    const cache = [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" }];
    return [
      { source: "/models/:path*", headers: cache },
      { source: "/mediapipe/:path*", headers: cache },
    ];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
