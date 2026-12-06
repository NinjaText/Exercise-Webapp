"use client";

// Replaces the root layout when it (or a provider in it) throws, so it must
// render its own <html>/<body> and pull in the global styles itself.
import "./globals.css";
import { RouteError, type RouteErrorProps } from "@/components/shared/route-error";

export default function GlobalError(props: Pick<RouteErrorProps, "error" | "reset">) {
  return (
    <html lang="en">
      <body className="bg-background font-sans text-foreground antialiased">
        <RouteError {...props} scope="Global" homeHref="/" homeLabel="Go to home page" />
      </body>
    </html>
  );
}
