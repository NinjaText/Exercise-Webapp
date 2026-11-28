import type { MetadataRoute } from "next";

/**
 * /robots.txt: crawl the marketing site, keep the signed-in app, admin and
 * API out of search results. Served by Next from this file; `/robots.txt`
 * must be listed in lib/auth/public-routes.ts or proxy.ts redirects crawlers
 * to /sign-in before it is reached.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/admin",
          "/api/",
          // The signed-in app (app/(platform)) and its entry points.
          "/analytics",
          "/assessments",
          "/calendar",
          "/check-ins",
          "/clients",
          "/dashboard",
          "/exercises",
          "/habits",
          "/journal",
          "/messages",
          "/nutrition",
          "/payments",
          "/programs",
          "/reflections",
          "/sessions",
          "/settings",
          "/store",
          "/billing",
          "/onboarding",
          "/club-session",
          "/join/*/complete",
          "/sign-in",
          "/sign-up",
          "/start/",
          "/p/",
          "/r/",
        ],
      },
    ],
  };
}
