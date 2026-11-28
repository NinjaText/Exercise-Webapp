import { NextResponse, type NextRequest } from "next/server";

/**
 * What a signed-out server-action call reads back. The Next.js action client
 * surfaces a `text/plain` 4xx body verbatim as the thrown Error's message, so
 * this is the text a dialog's catch block can show in a toast.
 */
export const SESSION_EXPIRED_MESSAGE = "Your session has expired. Refresh the page and sign in again.";

/** A server-action POST, as Next.js marks it. */
export function isServerActionRequest(req: NextRequest): boolean {
  return req.method === "POST" && !!req.headers.get("next-action");
}

/**
 * The response for a signed-out request that is not a page load — a browser
 * `fetch("/api/…")` or a server action POST. Clerk's `auth.protect()` treats
 * these like page requests and answers with a 307 to /sign-in, which a fetch
 * follows into the sign-in HTML (an "empty" JSON result) and a server action
 * surfaces as an unhandled error that takes the page down. Both callers want
 * a 401 they can read instead.
 *
 * Returns null for page requests, which keep Clerk's redirect.
 */
export function unauthenticatedNonPageResponse(req: NextRequest): NextResponse | null {
  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (isServerActionRequest(req)) {
    return new NextResponse(SESSION_EXPIRED_MESSAGE, {
      status: 401,
      headers: { "content-type": "text/plain" },
    });
  }
  return null;
}
