import Link from "next/link";
import { Show } from "@clerk/nextjs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FileQuestion } from "lucide-react";

/**
 * Unknown URLs. Signed-in visitors get back to their dashboard, signed-out
 * ones to the marketing home or sign-in. (While proxy.ts protects every
 * non-public path, signed-out visitors are redirected to /sign-in before this
 * renders; the signed-out CTAs cover public-route 404s and that future.)
 */
export default function NotFound() {
  return (
    <div className="flex items-center justify-center min-h-screen px-4">
      <Card className="max-w-md w-full">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-4">
            <FileQuestion className="h-12 w-12 text-muted-foreground" />
          </div>
          <CardTitle>Page not found</CardTitle>
        </CardHeader>
        <CardContent className="text-center space-y-4">
          <p className="text-muted-foreground text-sm">
            The page you are looking for does not exist or has been moved.
          </p>
          <div className="flex flex-col justify-center gap-2 sm:flex-row">
            <Show when="signed-in">
              <Button asChild>
                <Link href="/dashboard">Go to dashboard</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/">Home</Link>
              </Button>
            </Show>
            <Show when="signed-out">
              <Button asChild>
                <Link href="/">Go to home</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/sign-in">Sign in</Link>
              </Button>
            </Show>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
