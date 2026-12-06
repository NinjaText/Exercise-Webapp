"use client";

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error";

export default function OnboardingError(props: Pick<RouteErrorProps, "error" | "reset">) {
  return <RouteError {...props} scope="Onboarding" homeHref="/" homeLabel="Go to home page" />;
}
