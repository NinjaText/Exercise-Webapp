/**
 * Whether an avatar URL is a photo the user actually uploaded (or got from an
 * OAuth provider), as opposed to Clerk's generated default silhouette.
 *
 * Our User.imageUrl is synced from Clerk's `imageUrl`, which is ALWAYS set —
 * for users without a photo it points at Clerk's default image. Clerk encodes
 * the image descriptor as base64url JSON in the img.clerk.com path:
 *   {"type":"default",…}  -> generated default (not a real photo)
 *   {"type":"proxy","src":"…/uploaded/…"} -> real upload / OAuth photo
 * Gravatar "mystery person" fallbacks are treated as defaults too.
 */
export function isRealAvatarUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (parsed.hostname === "img.clerk.com") {
    const segment = parsed.pathname.split("/").filter(Boolean)[0];
    const descriptor = segment ? decodeBase64UrlJson(segment) : null;
    if (descriptor && typeof descriptor === "object" && "type" in descriptor) {
      return (descriptor as { type?: unknown }).type !== "default";
    }
    return true;
  }

  if (parsed.hostname.endsWith("gravatar.com")) {
    // "/avatar?d=mp" with no email hash is the bare mystery-person fallback.
    const hash = parsed.pathname.replace(/^\/avatar\/?/, "");
    return hash.length > 0;
  }

  if (/\/default[-_/]/.test(parsed.pathname) && parsed.hostname.endsWith("clerk.dev")) {
    return false;
  }

  return true;
}

function decodeBase64UrlJson(segment: string): unknown {
  try {
    const b64 = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

/** Initials from a free-form display name ("Ana de Souza" -> "AS"). */
export function initialsFromName(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0][0] ?? "";
  const last = words.length > 1 ? words[words.length - 1][0] ?? "" : "";
  return `${first}${last}`.toUpperCase() || "?";
}
