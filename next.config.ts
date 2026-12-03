import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: { remotePatterns: [{ protocol: "https", hostname: "coin-images.coingecko.com" }, { protocol: "https", hostname: "assets.coingecko.com" }] },
  outputFileTracingIncludes: { "/**": ["./data/store/**/*.json", "./data/casefiles/**/*.json"] },
  async headers() {
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://coin-images.coingecko.com https://assets.coingecko.com",
      "font-src 'self' data:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; ");
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
        ],
      },
      { source: "/actions.json", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
      // a backstop for Actions responses the route code does not build itself (a platform error, a 404): browsers and Blink clients still get CORS
      { source: "/api/actions/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }, { key: "Access-Control-Allow-Methods", value: "GET,POST,PUT,OPTIONS" }, { key: "Access-Control-Allow-Headers", value: "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids" }, { key: "Access-Control-Expose-Headers", value: "X-Action-Version, X-Blockchain-Ids" }] },
    ];
  },
};

export default config;
