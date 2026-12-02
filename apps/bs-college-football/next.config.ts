import type { NextConfig } from "next";

/**
 * BS College Football.
 *
 * Workspace packages (@bs/core, @bs/sport-football) ship as TypeScript source,
 * so Next has to transpile them (same as the other two apps).
 *
 * No service worker yet: offline support comes with the league model, when
 * there is something worth caching.
 */
const nextConfig: NextConfig = {
  transpilePackages: ['@bs/core', '@bs/sport-football'],
  turbopack: {},
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
};

export default nextConfig;
