import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: { remotePatterns: [{ protocol: "https", hostname: "coin-images.coingecko.com" }, { protocol: "https", hostname: "assets.coingecko.com" }] },
  outputFileTracingIncludes: { "/**": ["./data/store/**/*.json", "./data/casefiles/**/*.json"] },
  async headers() {
    return [{ source: "/actions.json", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] }];
  },
};

export default config;
