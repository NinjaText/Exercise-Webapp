"use client";

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error";

export default function AdminError(props: Pick<RouteErrorProps, "error" | "reset">) {
  return <RouteError {...props} scope="Admin" homeHref="/admin" homeLabel="Go to admin overview" />;
}
