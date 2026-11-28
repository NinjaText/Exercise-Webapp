"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Loader2, Search } from "lucide-react";
import { useState, useTransition } from "react";
import { useDebouncedCallback } from "@/hooks/use-debounced-callback";

/** Long enough to coalesce a typed word, short enough to feel live. */
const SEARCH_DEBOUNCE_MS = 300;

export function ClientSearch() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  // Typed but not yet pushed to the URL — the spinner covers this gap too.
  const [waiting, setWaiting] = useState(false);

  // One navigation per pause in typing rather than one per keystroke: each
  // router.replace re-renders the server list, and a burst of them made the
  // page lag behind the input.
  const commit = useDebouncedCallback((q: string) => {
    setWaiting(false);
    startTransition(() => {
      const params = new URLSearchParams(searchParams.toString());
      if (q) {
        params.set("q", q);
      } else {
        params.delete("q");
      }
      router.replace(`/clients?${params.toString()}`);
    });
  }, SEARCH_DEBOUNCE_MS);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setWaiting(true);
    commit(e.target.value);
  }

  const busy = waiting || isPending;

  return (
    <div className="relative w-full sm:max-w-sm">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
      <Input
        placeholder="Search clients..."
        defaultValue={searchParams.get("q") ?? ""}
        onChange={handleChange}
        className="h-10 pl-9 pr-9 sm:h-9"
        aria-busy={busy || undefined}
      />
      {busy && (
        <Loader2
          className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground motion-reduce:animate-none"
          aria-label="Searching"
        />
      )}
    </div>
  );
}
