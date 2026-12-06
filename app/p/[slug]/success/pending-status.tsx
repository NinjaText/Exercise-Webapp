"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const POLL_INTERVAL_MS = 3000;
const SLOW_AFTER_MS = 45000;
/** Stop polling after this long and point the buyer at their coach instead of spinning forever. */
export const GIVE_UP_AFTER_MS = 3 * 60 * 1000;

export function PendingStatus() {
  const router = useRouter();
  const [slow, setSlow] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    if (gaveUp) return;
    const poll = setInterval(() => router.refresh(), POLL_INTERVAL_MS);
    const slowTimer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    const giveUpTimer = setTimeout(() => setGaveUp(true), GIVE_UP_AFTER_MS);
    return () => {
      clearInterval(poll);
      clearTimeout(slowTimer);
      clearTimeout(giveUpTimer);
    };
  }, [router, gaveUp]);

  if (gaveUp) {
    return (
      <Card className="gap-6 py-6 shadow-md">
        <CardHeader className="items-center text-center">
          <CardTitle>This is taking longer than expected</CardTitle>
          <CardDescription>
            Your payment went through. We&apos;ll email you as soon as your program is ready — you can
            also reload this page to check again. If nothing arrives within a few hours, please
            contact your coach.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card className="gap-6 py-6 shadow-md">
      <CardHeader className="items-center text-center">
        <Loader2 className="mb-2 size-8 animate-spin text-primary" />
        <CardTitle>Setting up your program…</CardTitle>
        <CardDescription>
          {slow
            ? "This is taking a little longer than usual — larger programs can take up to a minute. This page will update automatically."
            : "This usually takes just a few seconds. This page will update automatically."}
        </CardDescription>
      </CardHeader>
    </Card>
  );
}
