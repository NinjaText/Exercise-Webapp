"use client";

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error";

export default function PlatformError(props: Pick<RouteErrorProps, "error" | "reset">) {
  return <RouteError {...props} scope="Platform" homeHref="/dashboard" homeLabel="Go to dashboard" />;
}
