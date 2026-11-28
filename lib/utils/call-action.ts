/**
 * Runs a server action from a client component without letting a thrown
 * error reach the route's error boundary.
 *
 * A server action normally resolves to `{ success, … }`, but the call itself
 * can throw: an expired Clerk session answers the POST with a 401 (see
 * lib/auth/unauthenticated-response.ts), a dropped connection rejects the
 * fetch, a server crash yields a generic Next.js error. Awaiting the action
 * straight inside `startTransition` turns any of those into a full-page
 * "Something went wrong" that discards whatever the user typed. This folds
 * them into the same failed result a dialog already knows how to toast.
 */
export type FailedAction = { success: false; error: string };

const GENERIC_FAILURE = "Something went wrong. Check your connection and try again.";

/** Readable message for an error thrown by a server action call. */
export function actionErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message && !isNextInternalMessage(err.message)) {
    return err.message;
  }
  return GENERIC_FAILURE;
}

/**
 * Next.js wraps responses it cannot parse (a sign-in HTML page after a
 * redirect, an HTML 5xx) in this one message, which means nothing to a user.
 */
function isNextInternalMessage(message: string): boolean {
  return message.startsWith("An unexpected response was received") || message.startsWith("Failed to fetch");
}

export async function callAction<T extends { success: boolean }>(
  run: () => Promise<T>,
): Promise<T | FailedAction> {
  try {
    return await run();
  } catch (err) {
    return { success: false, error: actionErrorMessage(err) };
  }
}
