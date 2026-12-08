"use client";

import { useRouter } from "next/navigation";
import { useClerk, useUser } from "@clerk/nextjs";
import { LogOut, Settings } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/shared/user-avatar";

/**
 * Account menu for the app shell (header + sidebar footer). Replaces Clerk's
 * <UserButton>, whose trigger shows Clerk's default silhouette for users
 * without a photo; this one uses UserAvatar (photo or bronze initials).
 * Account management lives on our own /settings page.
 */
export function UserMenu({
  settingsHref = "/settings",
  align = "end",
  side = "bottom",
}: {
  settingsHref?: string;
  align?: "start" | "center" | "end";
  /** "top" in the sidebar footer, where there is no room below. */
  side?: "top" | "bottom";
}) {
  const router = useRouter();
  const { user } = useUser();
  const { signOut } = useClerk();

  const name = user?.fullName || user?.primaryEmailAddress?.emailAddress || "Account";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Account menu"
        className="shrink-0 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {/* Neutral placeholder until Clerk loads, instead of a "?" initial. */}
        {user ? (
          <UserAvatar
            imageUrl={user.imageUrl}
            hasImage={user.hasImage}
            firstName={user.firstName}
            lastName={user.lastName}
            email={user.primaryEmailAddress?.emailAddress}
            size="sm"
          />
        ) : (
          <span aria-hidden className="block size-8 rounded-full bg-muted" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} side={side} className="min-w-56">
        {/* Base UI requires a GroupLabel to sit inside a Group (error #31 otherwise). */}
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate text-label text-foreground">{name}</DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push(settingsHref)}>
          <Settings />
          Account settings
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void signOut()}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
