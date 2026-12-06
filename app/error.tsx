"use client";

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error";

export default function RootError(props: Pick<RouteErrorProps, "error" | "reset">) {
  return <RouteError {...props} scope="App" homeHref="/" homeLabel="Go to home page" />;
}
