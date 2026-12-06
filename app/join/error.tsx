"use client";

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error";

export default function JoinError(props: Pick<RouteErrorProps, "error" | "reset">) {
  return <RouteError {...props} scope="Join" homeHref="/" homeLabel="Go to home page" />;
}
