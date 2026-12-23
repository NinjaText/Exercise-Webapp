"use client";

import { useRouter } from "next/navigation";
import { Pencil, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const CHOICES = [
  {
    label: "Generate with AI",
    description: "Describe the goal; review the plan first",
    icon: Sparkles,
    iconClass: "bg-brand-soft text-brand",
    href: "/admin/global-programs/generate",
  },
  {
    label: "Start from scratch",
    description: "Build week by week in the editor",
    icon: Pencil,
    iconClass: "bg-muted text-muted-foreground",
    href: "/admin/global-programs/new",
  },
];

/** One "New program" button for global programs, same shape as CreateProgramMenu. */
export function NewGlobalProgramMenu() {
  const router = useRouter();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button />}>
        <Plus className="size-4" />
        New program
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-1.5">
        {CHOICES.map((item) => {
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
