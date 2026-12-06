import type { MetadataRoute } from "next";

// Private CRM: ask search engines not to crawl any page.
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}
