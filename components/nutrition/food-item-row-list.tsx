"use client";

import { Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface FoodItemDraft {
  id?: string;
  description: string;
  quantity: string;
  calories: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
  /** Read-only ingredients of a combined dish (from photo analysis) — already included in its macros. */
  components?: string[];
  /** The name + serving the AI numbers were produced for — see `foodEstimateKey`. */
  estimatedFor?: string;
}

/** The draft fields a user edits as text in a food row. */
export type EditableFoodField = Exclude<keyof FoodItemDraft, "id" | "components" | "estimatedFor">;

/** Identifies what an AI estimate was for, so edits to the name or serving can be detected. */
export function foodEstimateKey(item: Pick<FoodItemDraft, "description" | "quantity">): string {
  return `${item.description.trim().toLowerCase()}|${item.quantity.trim().toLowerCase()}`;
}

export function emptyFoodItemDraft(): FoodItemDraft {
  return { description: "", quantity: "", calories: "", proteinG: "", carbsG: "", fatG: "" };
}

interface FoodItemRowListProps {
  items: FoodItemDraft[];
  onChange: (index: number, field: EditableFoodField, value: string) => void;
  onRemove: (index: number) => void;
  disabled?: boolean;
  descriptionPlaceholder?: string;
  /** When set, each row gets a "Re-estimate" button that re-runs the AI for that row. */
  onReestimate?: (index: number) => void;
  reestimatingIndex?: number | null;
  /** Ids the rows' name inputs get (`${idPrefix}-${index}`), so a form can focus them. */
  idPrefix?: string;
  /** Row whose name input is marked invalid and pointed at the `errorId` message. */
  invalidIndex?: number | null;
  errorId?: string;
}

export function FoodItemRowList({
  items,
  onChange,
  onRemove,
  disabled = false,
  descriptionPlaceholder = "e.g. Grilled chicken breast",
  onReestimate,
  reestimatingIndex = null,
  idPrefix,
  errorId,
  invalidIndex = null,
}: FoodItemRowListProps) {
  return (
    <div className="space-y-3">
      {items.map((item, i) => {
        const isReestimating = reestimatingIndex === i;
        const isStale = item.estimatedFor !== undefined && item.estimatedFor !== foodEstimateKey(item);
        return (
        <div key={i} className="space-y-2 rounded-lg p-3 ring-1 ring-border/50">
          <div className="flex items-center gap-2">
            <Input
              id={idPrefix ? `${idPrefix}-${i}` : undefined}
              aria-label="Food name"
              aria-invalid={invalidIndex === i ? true : undefined}
              aria-describedby={invalidIndex === i ? errorId : undefined}
              value={item.description}
              onChange={(e) => onChange(i, "description", e.target.value)}
              disabled={disabled}
              placeholder={descriptionPlaceholder}
              className="h-8 flex-1 text-sm max-sm:h-10 max-sm:text-base"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => onRemove(i)}
              disabled={disabled}
              aria-label="Remove item"
              className="-mr-2 size-10 text-muted-foreground hover:text-destructive sm:mr-0 sm:size-7"
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Input
              value={item.quantity}
              onChange={(e) => onChange(i, "quantity", e.target.value)}
              disabled={disabled}
              placeholder="Serving size (e.g. 1 cup)"
              className="h-7 flex-1 text-xs max-sm:h-10 max-sm:text-base"
            />
            {onReestimate && (
              <button
                type="button"
                onClick={() => onReestimate(i)}
                disabled={disabled || item.description.trim().length === 0}
                className={
                  isStale
                    ? "inline-flex shrink-0 items-center gap-1 rounded-md bg-primary px-2 py-1 max-sm:min-h-10 text-caption font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    : "inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 max-sm:min-h-10 text-caption font-semibold text-primary hover:bg-primary/10 disabled:opacity-50"
                }
              >
                {isReestimating ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}
                Re-estimate
              </button>
            )}
          </div>
          {onReestimate && isStale && (
            <p className="text-caption leading-snug text-primary">
              Food or amount changed. Re-estimate to update the numbers, or edit them yourself.
            </p>
          )}
          {item.components && item.components.length > 0 && (
            <p className="text-caption leading-snug text-muted-foreground">
              Includes {item.components.join(", ")} (already counted in this item&apos;s totals)
            </p>
          )}
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <div className="space-y-0.5">
              <Label className="text-caption">Calories (kcal)</Label>
              <Input
                type="number"
                inputMode="decimal"
                value={item.calories}
                onChange={(e) => onChange(i, "calories", e.target.value)}
                disabled={disabled}
                placeholder="kcal"
                className="h-7 text-xs max-sm:h-10 max-sm:text-base"
              />
            </div>
            <div className="space-y-0.5">
              <Label className="text-caption">Protein (g)</Label>
              <Input
                type="number"
                inputMode="decimal"
                value={item.proteinG}
                onChange={(e) => onChange(i, "proteinG", e.target.value)}
                disabled={disabled}
                placeholder="protein"
                className="h-7 text-xs max-sm:h-10 max-sm:text-base"
              />
            </div>
            <div className="space-y-0.5">
              <Label className="text-caption">Carbs (g)</Label>
              <Input
                type="number"
                inputMode="decimal"
                value={item.carbsG}
                onChange={(e) => onChange(i, "carbsG", e.target.value)}
                disabled={disabled}
                placeholder="carbs"
                className="h-7 text-xs max-sm:h-10 max-sm:text-base"
              />
            </div>
            <div className="space-y-0.5">
              <Label className="text-caption">Fat (g)</Label>
              <Input
                type="number"
                inputMode="decimal"
                value={item.fatG}
                onChange={(e) => onChange(i, "fatG", e.target.value)}
                disabled={disabled}
                placeholder="fat"
                className="h-7 text-xs max-sm:h-10 max-sm:text-base"
              />
            </div>
          </div>
        </div>
        );
      })}
    </div>
  );
}
