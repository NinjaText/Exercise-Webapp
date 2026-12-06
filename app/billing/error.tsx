"use client";

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error";

export default function BillingError(props: Pick<RouteErrorProps, "error" | "reset">) {
  return <RouteError {...props} scope="Billing" homeHref="/dashboard" homeLabel="Go to dashboard" />;
}
