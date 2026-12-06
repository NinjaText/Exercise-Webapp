"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { getInitials } from "@/lib/utils/display-name";
import { initialsFromName, isRealAvatarUrl } from "@/lib/utils/avatar";

export interface UserAvatarProps {
  /** Stored/Clerk image URL. Clerk's generated default is ignored automatically. */
  imageUrl?: string | null;
  /**
   * Clerk's `user.hasImage`, when known. `false` forces initials even if
   * `imageUrl` is set; omit it to infer from the URL.
   */
  hasImage?: boolean;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  /** Free-form display name, used for initials when first/last are absent. */
  name?: string | null;
  /** xs 24px · sm 32px · md 40px · lg 64px. Defaults to sm. */
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
  /** Extra classes for the initials fallback (rarely needed). */
  fallbackClassName?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps["size"]>, { box: string; text: string }> = {
  xs: { box: "size-6", text: "text-caption" },
  sm: { box: "size-8", text: "text-caption" },
  md: { box: "size-10", text: "text-label" },
  lg: { box: "size-16", text: "text-lg" },
};

/**
 * The one person avatar (UI standard 11): the user's real photo when they
 * have one, otherwise bronze-tinted initials (the Settings / inbox style).
 * Never shows Clerk's default silhouette.
 */
export function UserAvatar({
  imageUrl,
  hasImage,
  firstName,
  lastName,
  email,
  name,
  size = "sm",
  className,
  fallbackClassName,
}: UserAvatarProps) {
  const showImage = hasImage !== false && isRealAvatarUrl(imageUrl);
  const initials =
    firstName || lastName ? getInitials({ firstName, lastName, email }) : name ? initialsFromName(name) : getInitials({ email });

  return (
    <Avatar className={cn("shrink-0", SIZE_CLASSES[size].box, className)}>
      {showImage && <AvatarImage src={imageUrl!} alt="" />}
      <AvatarFallback className={cn("bg-primary/10 font-semibold text-primary", SIZE_CLASSES[size].text, fallbackClassName)}>
        {initials}
      </AvatarFallback>
    </Avatar>
  );
}
