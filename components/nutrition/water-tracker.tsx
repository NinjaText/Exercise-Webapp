"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Droplet, Loader2, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addWaterLogAction } from "@/actions/nutrition-actions";
import { ML_PER_OZ } from "@/lib/constants/nutrition";

interface WaterTrackerProps {
  clientId: string;
  date: Date;
  consumedMl: number;
  targetMl: number | null;
  readOnly?: boolean;
}

export function WaterTracker({ clientId, date, consumedMl, targetMl, readOnly = false }: WaterTrackerProps) {
  const [isPending, startTransition] = useTransition();
  const [showCustom, setShowCustom] = useState(false);
  const [customOz, setCustomOz] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);

  const pct = targetMl ? Math.round((consumedMl / targetMl) * 100) : null;
  const exceeded = pct !== null && pct > 100;

  function addOz(oz: number) {
    startTransition(async () => {
      const result = await addWaterLogAction({
        clientId,
        date,
        amountMl: Math.round(oz * ML_PER_OZ),
      });

      if (result.success) {
        toast.success(`Added ${oz} oz of water`);
        setShowCustom(false);
        setCustomOz("");
        setCustomError(null);
      } else {
        toast.error(result.error ?? "Failed to log water");
      }
    });
  }

  function handleCustomAdd() {
    const oz = parseFloat(customOz);
    if (!oz || oz <= 0) {
      setCustomError("Enter an amount above 0");
      document.getElementById("water-custom-oz")?.focus();
      return;
    }
    addOz(oz);
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <div className="flex flex-1 items-center gap-3">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
          <Droplet className="size-4 text-primary" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-baseline justify-between gap-2 text-caption">
            <span className="font-medium text-foreground/80">Water</span>
            <span className="text-muted-foreground tabular-nums">
              {Math.round(consumedMl / ML_PER_OZ)}
              {targetMl ? `/${Math.round(targetMl / ML_PER_OZ)}` : ""} oz
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full bg-chart-1/70 transition-all duration-300",
                exceeded && "!bg-chart-1"
              )}
              style={{ width: pct === null ? "0%" : `${Math.min(pct, 100)}%` }}
            />
          </div>
        </div>
      </div>

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-1.5 sm:pl-2">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => addOz(8)}
            disabled={isPending}
            className="font-semibold max-sm:h-10 max-sm:px-3.5"
          >
            +8oz
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => addOz(16)}
            disabled={isPending}
            className="font-semibold max-sm:h-10 max-sm:px-3.5"
          >
            +16oz
          </Button>
          {showCustom ? (
            <div className="flex flex-wrap items-center gap-1">
              <Input
                id="water-custom-oz"
                aria-label="Custom water amount (oz)"
                aria-invalid={customError ? true : undefined}
                aria-describedby={customError ? "water-custom-oz-error" : undefined}
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                placeholder="oz"
                autoFocus
                value={customOz}
                onChange={(e) => {
                  setCustomOz(e.target.value);
                  if (customError) setCustomError(null);
                }}
                disabled={isPending}
                className="h-6 w-14 px-1.5 text-caption max-sm:h-10 max-sm:w-20 max-sm:text-base"
              />
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={handleCustomAdd}
                disabled={isPending || !customOz}
                className="font-semibold max-sm:h-10 max-sm:px-3.5"
              >
                {isPending ? <Loader2 className="size-3 animate-spin" /> : "Add"}
              </Button>
              {customError && (
                <p id="water-custom-oz-error" role="alert" className="basis-full text-caption text-danger-foreground">
                  {customError}
                </p>
              )}
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setShowCustom(true)}
              aria-label="Add custom water amount"
              className="font-semibold text-muted-foreground max-sm:h-10 max-sm:px-3.5"
            >
              <Plus className="size-3" />
              Custom
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
