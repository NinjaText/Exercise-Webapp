import { Dumbbell, Flame, Beef, Droplet, ClipboardCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { ROLE_CLASSES, type StatusRole } from "@/lib/ui/status";

interface Breakdown {
  workout: number;
  calories: number;
  protein: number;
  water: number;
  checkIn: number;
}

interface AccountabilityScoreCardProps {
  dailyScore: number;
  dailyBreakdown: Breakdown;
  weeklyScore: number;
}

/** A row's points are a status (earned or not), so an earned row is success-tinted; no per-row decorative colours. */
const HIT = ROLE_CLASSES.success;

const ROWS: { key: keyof Breakdown; label: string; max: number; icon: React.ElementType }[] = [
  { key: "workout", label: "Workout", max: 30, icon: Dumbbell },
  { key: "calories", label: "Calories ±10%", max: 20, icon: Flame },
  { key: "protein", label: "Protein ±10%", max: 20, icon: Beef },
  { key: "water", label: "Water goal", max: 10, icon: Droplet },
  { key: "checkIn", label: "Check-in", max: 20, icon: ClipboardCheck },
];

function scoreRole(score: number): StatusRole {
  if (score >= 80) return "success";
  if (score >= 50) return "warning";
  return "danger";
}

const RING_STROKE_CLASS: Record<StatusRole, string> = {
  success: "stroke-success",
  warning: "stroke-warning",
  danger: "stroke-danger",
  info: "stroke-info",
  neutral: "stroke-neutral",
  brand: "stroke-brand",
};

function ScoreRing({ score, size = 68 }: { score: number; size?: number }) {
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - score / 100);
  const role = scoreRole(score);

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-muted" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className={RING_STROKE_CLASS[role]}
          style={{ transition: "stroke-dashoffset 400ms ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className={cn("text-lg font-bold tabular-nums", ROLE_CLASSES[role].text)}>{score}</span>
      </div>
    </div>
  );
}

export function AccountabilityScoreCard({ dailyScore, dailyBreakdown, weeklyScore }: AccountabilityScoreCardProps) {
  const weeklyRole = scoreRole(weeklyScore);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 rounded-lg bg-muted/30 p-3">
        <ScoreRing score={dailyScore} />
        <div className="min-w-0 flex-1">
          <p className="text-label leading-tight">Today&apos;s score</p>
          <p className="text-caption">out of 100</p>
        </div>
        <div className="h-9 w-px bg-border" />
        <div className="text-center">
          <p className={cn("text-xl font-bold tabular-nums", ROLE_CLASSES[weeklyRole].text)}>{weeklyScore}</p>
          <p className="text-caption">7-day avg</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {ROWS.map((row) => {
          const earned = dailyBreakdown[row.key];
          const hit = earned > 0;
          const Icon = row.icon;
          return (
            <div
              key={row.key}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-2 py-1.5 ring-1",
                hit ? cn(HIT.soft, "ring-transparent") : "ring-border/40"
              )}
            >
              <Icon className={cn("size-3.5 shrink-0", hit ? HIT.text : "text-muted-foreground")} />
              <div className="min-w-0 flex-1">
                <p className={cn("truncate text-caption leading-tight", hit ? "font-medium text-foreground" : "text-muted-foreground")}>
                  {row.label}
                </p>
                <p
                  className={cn(
                    "text-caption font-semibold tabular-nums leading-tight",
                    hit ? HIT.text : "text-muted-foreground"
                  )}
                >
                  +{earned}/{row.max}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
