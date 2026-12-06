"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/form-section";
import { verifyJoinCodeAction } from "@/actions/club-join-actions";

export function JoinCodeForm({ slug, clubName }: { slug: string; clubName: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await verifyJoinCodeAction(slug, code);
      if (res.ok) router.refresh();
      else setError(res.error);
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" aria-label={`Join ${clubName}`}>
      <FormField label="Access code" htmlFor="join-code" error={error ?? undefined}>
        <Input
          id="join-code"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "join-code-error" : undefined}
          autoComplete="off"
          autoCapitalize="characters"
          required
          className="h-11"
        />
      </FormField>
      {/* Only disabled while checking: a long-lived half-opacity button on a
          club-branded primary colour falls below readable contrast, and the
          input's `required` already stops an empty submit. */}
      <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
        {pending ? "Checking…" : "Continue"}
      </Button>
      <p className="text-body text-muted-foreground">
        Already a member?{" "}
        <Link href="/sign-in" className="font-medium text-foreground underline underline-offset-4 hover:text-foreground/80">
          Sign in
        </Link>
      </p>
    </form>
  );
}
