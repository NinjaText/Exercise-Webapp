"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface RouteErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
  /** Where the secondary button goes, e.g. "/dashboard". */
  homeHref?: string;
  /** Secondary button label, e.g. "Go to dashboard". */
  homeLabel?: string;
  /** Prefix for the console log, e.g. "Admin". */
  scope?: string;
}

/**
 * Shared body for every route-level error.tsx (UI standard 10): one card with
 * a retry and a way out. Plain <a> for the way out so it does a full load,
 * which also clears a broken client state.
 */
export function RouteError({
  error,
  reset,
  homeHref = "/dashboard",
  homeLabel = "Go to dashboard",
  scope = "App",
}: RouteErrorProps) {
  useEffect(() => {
    console.error(`${scope} error:`, error);
  }, [error, scope]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mb-4 flex justify-center">
            <AlertTriangle className="size-12 text-destructive" />
          </div>
          <CardTitle>Something went wrong</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-center">
          <p className="text-body text-muted-foreground">
            An unexpected error occurred. Try again, or contact support if it keeps happening.
          </p>
          {error.digest && (
            <p className="font-mono text-caption">Error ID: {error.digest}</p>
          )}
          <div className="flex justify-center gap-2">
            <Button onClick={reset}>Try again</Button>
            <Button variant="outline" asChild>
              <a href={homeHref}>{homeLabel}</a>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
