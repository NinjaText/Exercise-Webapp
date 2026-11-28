"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { browserTimeZone, TIMEZONE_COOKIE } from "@/lib/utils/local-day";

/**
 * Tells the server which calendar day it is for this viewer. Writes the
 * browser's IANA timezone to the `mia_tz` cookie so server components can
 * compute "today" on the viewer's wall clock (lib/utils/viewer-day.server.ts).
 * The first page of a session renders before the cookie exists, so that one
 * load refreshes itself once the cookie is in place.
 */
export function TimezoneCookie() {
  const router = useRouter();

  useEffect(() => {
    const zone = browserTimeZone();
    if (!zone) return;
    const current = document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${TIMEZONE_COOKIE}=`))
      ?.slice(TIMEZONE_COOKIE.length + 1);
    if (current === encodeURIComponent(zone)) return;
    document.cookie = `${TIMEZONE_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=31536000; SameSite=Lax`;
    router.refresh();
  }, [router]);

  return null;
}
