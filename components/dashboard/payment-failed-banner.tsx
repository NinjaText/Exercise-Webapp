import Link from "next/link";
import { ChevronRight, CreditCard } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface FailedPaymentNotice {
  /** The coaching membership whose last charge failed. */
  offerName: string;
}

/**
 * Sits at the top of the client dashboard while a coaching membership is past
 * due. The Store is off the nav (TEMPORARILY_HIDDEN_HREFS), so without this
 * the only hint a payment failed is Stripe's own email — and the app had no
 * link back to the place that shows the membership's state.
 */
export function PaymentFailedBanner({ notice }: { notice: FailedPaymentNotice | null }) {
  if (!notice) return null;

  return (
    <div
      role="status"
      className="flex flex-wrap items-start gap-3 rounded-xl border border-danger-border bg-danger-soft p-3.5 text-danger-foreground sm:flex-nowrap sm:items-center"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-danger/15 text-danger-foreground">
        <CreditCard className="size-4.5" />
      </span>
      <span className="min-w-0 flex-1 basis-48">
        <span className="block text-sm font-semibold">Payment failed for {notice.offerName}</span>
        <span className="mt-0.5 block text-caption">
          Update your card from the email Stripe sent you to keep access. Your membership status is in the Store.
        </span>
      </span>
      {/* Drops under the text on phones (indented past the icon) so the copy keeps its width. */}
      <Button variant="outline" size="sm" className="shrink-0 max-sm:ml-12" asChild>
        <Link href="/store">
          View membership
          <ChevronRight className="size-3.5" />
        </Link>
      </Button>
    </div>
  );
}
