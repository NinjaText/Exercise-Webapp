"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { runReferralSweepAction } from "./actions";
import { pluralize } from "@/lib/utils/formatting";

/** Runs the daily referral sweep now (Stripe payment backfill, churn, retention, bonuses). */
export function RecalculateButton() {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await runReferralSweepAction();
          if (!res.ok) {
            toast.error(res.error);
            return;
          }
          const r = res.data!;
          const changes = [
            r.backfilledPayments && `${pluralize(r.backfilledPayments, "payment")} recovered`,
            r.retained && `${r.retained} newly retained`,
            r.bonusesAwarded && `${pluralize(r.bonusesAwarded, "bonus", "bonuses")} earned`,
            r.churned && `${r.churned} churned`,
          ].filter(Boolean);
          toast.success(changes.length ? changes.join(" · ") : "Everything is up to date");
          if (r.errors) toast.warning(`${pluralize(r.errors, "check")} couldn't reach Stripe — retried in the daily run`);
        })
      }
    >
      <RefreshCw className={pending ? "size-4 animate-spin" : "size-4"} aria-hidden />
      {pending ? "Checking Stripe…" : "Recalculate now"}
    </Button>
  );
}
