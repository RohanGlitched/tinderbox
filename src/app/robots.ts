import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_SITE_URL || "https://tinderbox-six.vercel.app";
  return { rules: [{ userAgent: "*", allow: "/", disallow: ["/api/actions/"] }], sitemap: `${base}/sitemap.xml` };
}
