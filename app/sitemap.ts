import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/constants/site";
import { legalConfiguration } from "@/lib/legal/configuration";
export default function sitemap(): MetadataRoute.Sitemap {
  const legal = legalConfiguration().information;
  return [
    "",
    "/community-guidelines",
    ...(legal ? ["/privacy", "/terms", "/legal", "/contact"] : []),
  ].map((path) => ({ url: new URL(path, siteUrl).href }));
}
