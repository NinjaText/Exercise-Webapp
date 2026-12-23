"use client";

import { useRouter } from "next/navigation";
import type { ReactElement } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FileSpreadsheet, ListVideo, Pencil, Search, Youtube } from "lucide-react";

interface AddExerciseMenuProps {
  /** "admin" routes to /admin/exercises/* (Universal library + CSV upload); "platform" to /exercises/*. */
  area: "admin" | "platform";
  /** The trigger element (typically a styled `<Button />`) that opens the menu. */
  trigger: ReactElement;
  /** Content rendered inside the trigger, e.g. an icon + label. */
  children: React.ReactNode;
}

/**
 * The single entry point for adding exercises — mirrors CreateProgramMenu so
 * every way in (one by hand, the three YouTube modes, CSV) sits behind one button.
 */
export function AddExerciseMenu({ area, trigger, children }: AddExerciseMenuProps) {
  const router = useRouter();
  const base = area === "admin" ? "/admin/exercises" : "/exercises";
  const youtubeHref = (mode: string) => `${base}/bulk-import?mode=${mode}`;

  type Item = { label: string; description: string; icon: typeof Pencil; iconClass: string; href: string };
  const groups: { heading?: string; items: Item[] }[] = [];

  groups.push({
    items: [
      {
        label: "Add one exercise",
        description: "Fill in the details and video yourself",
        icon: Pencil,
        iconClass: "bg-muted text-muted-foreground",
        href: `${base}/new`,
      },
    ],
  });

  groups.push({
    heading: "Add several from YouTube",
    items: [
      {
        label: "Paste YouTube links",
        description: "One link per line; AI fills in the details",
        icon: Youtube,
        iconClass: "bg-brand-soft text-brand",
        href: youtubeHref("youtube"),
      },
      {
        label: "Import a playlist",
        description: "Pick videos from a YouTube playlist",
        icon: ListVideo,
        iconClass: "bg-brand-soft text-brand",
        href: youtubeHref("playlist"),
      },
      {
        label: "Search YouTube",
        description: "Find videos by name and pick the ones you want",
        icon: Search,
        iconClass: "bg-brand-soft text-brand",
        href: youtubeHref("search"),
      },
    ],
  });

  if (area === "admin") {
    groups.push({
      items: [
        {
          label: "Upload a spreadsheet",
          description: "Add many exercises from a CSV file",
          icon: FileSpreadsheet,
          iconClass: "bg-primary/10 text-primary",
          href: "/admin/exercises/import",
        },
      ],
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger}>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-1.5">
        {groups.map((group, gi) => (
          <DropdownMenuGroup key={gi}>
            {gi > 0 && <DropdownMenuSeparator className="my-1.5" />}
            {group.heading && (
              <DropdownMenuLabel className="px-2 pb-1 text-caption text-muted-foreground">
                {group.heading}
              </DropdownMenuLabel>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <DropdownMenuItem
                  key={item.label}
                  onClick={() => router.push(item.href)}
                  className="items-start gap-3 px-2 py-2"
                >
                  <span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md ${item.iconClass}`}>
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-label text-foreground">{item.label}</span>
                    <span className="block text-caption text-muted-foreground">{item.description}</span>
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
