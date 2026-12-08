"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { UserAvatar } from "@/components/shared/user-avatar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CreateProgramMenu } from "@/components/programs/create-program-menu";
import { PageHeader } from "@/components/shared/page-header";
import { PageToolbar } from "@/components/shared/page-toolbar";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Plus,
  Search,
  MoreVertical,
  Copy,
  UserPlus,
  Archive,
  RotateCcw,
  Trash2,
  Library,
  Pencil,
  Dumbbell,
  Globe,
  Eye,
  X,
  Star,
  CalendarDays,
  FolderPlus,
  Folder,
  SlidersHorizontal,
  Users,
  Download,
  Info,
  Repeat,
  ArrowUpDown,
} from "lucide-react";
import { toast } from "sonner";
import {
  duplicateProgramAction,
  deleteProgramAction,
  hardDeleteProgramAction,
  deleteClientProgramAction,
  restoreProgramAction,
  copyGlobalProgramAction,
  shareProgramToUniversalAction,
  toggleProgramFavoriteAction,
  setProgramCollectionsAction,
} from "@/actions/program-actions";
import {
  createCollectionAction,
  renameCollectionAction,
  deleteCollectionAction,
  touchCollectionViewedAction,
} from "@/actions/collection-actions";
import { cn } from "@/lib/utils";
import { getProgramSchedulingType } from "@/lib/utils/program-scheduling";
import { getDisplayName } from "@/lib/utils/display-name";
import type { ProgramProgress, ProgramUsage } from "@/lib/services/program.service";
import { pluralize } from "@/lib/utils/formatting";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { formatRelative, formatDate } from "@/lib/utils/dates";

const RECENT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const SPORT_OPTIONS = ["Tennis", "Golf", "Running", "Basketball", "Soccer", "Swimming", "General Fitness"];
const BODY_AREA_OPTIONS = ["Shoulder", "Elbow", "Wrist/Hand", "Chest", "Back", "Hip", "Knee", "Ankle/Foot", "Core"];
const GOAL_OPTIONS = ["Strength", "Mobility", "Endurance", "Weight Loss", "Rehab", "Power"];
const LEVEL_OPTIONS = [
  { value: "BEGINNER", label: "Beginner" },
  { value: "INTERMEDIATE", label: "Intermediate" },
  { value: "ADVANCED", label: "Advanced" },
];
const STATUS_OPTIONS = [
  { value: "DRAFT", label: "Draft" },
  { value: "ACTIVE", label: "Active" },
  { value: "PAUSED", label: "Paused" },
  { value: "COMPLETED", label: "Completed" },
];

type DurationBucket = "le1" | "2to4" | "5to8" | "9to12" | "gt12";
const DURATION_OPTIONS: { value: DurationBucket; label: string }[] = [
  { value: "le1", label: "1 week or less" },
  { value: "2to4", label: "2-4 weeks" },
  { value: "5to8", label: "5-8 weeks" },
  { value: "9to12", label: "9-12 weeks" },
  { value: "gt12", label: "12+ weeks" },
];

function matchesDurationBucket(weeks: number | null | undefined, bucket: DurationBucket): boolean {
  if (weeks == null) return false;
  switch (bucket) {
    case "le1": return weeks <= 1;
    case "2to4": return weeks >= 2 && weeks <= 4;
    case "5to8": return weeks >= 5 && weeks <= 8;
    case "9to12": return weeks >= 9 && weeks <= 12;
    case "gt12": return weeks > 12;
  }
}

// "Recent" used to live here too, but "Sort: Recently updated" already covers it.
const VIEW_OPTIONS = [
  { value: "all", label: "All" },
  { value: "favorites", label: "Favorites" },
  { value: "archived", label: "Archived" },
] as const;

const LIBRARY_SORT_OPTIONS = [
  { value: "recent", label: "Recently updated" },
  { value: "name_asc", label: "Name A-Z" },
  { value: "name_desc", label: "Name Z-A" },
  { value: "workouts_desc", label: "Most workouts" },
  { value: "workouts_asc", label: "Fewest workouts" },
] as const;
type LibrarySort = (typeof LIBRARY_SORT_OPTIONS)[number]["value"];

function sortLibraryPrograms<T extends { name: string; _count: { workouts: number } }>(
  items: T[],
  sort: LibrarySort,
  getUpdatedAt: (item: T) => Date | null | undefined
): T[] {
  const sorted = [...items];
  switch (sort) {
    case "name_asc":
      return sorted.sort((a, b) => a.name.localeCompare(b.name));
    case "name_desc":
      return sorted.sort((a, b) => b.name.localeCompare(a.name));
    case "workouts_desc":
      return sorted.sort((a, b) => b._count.workouts - a._count.workouts);
    case "workouts_asc":
      return sorted.sort((a, b) => a._count.workouts - b._count.workouts);
    case "recent":
    default:
      return sorted.sort((a, b) => {
        const at = getUpdatedAt(a)?.getTime() ?? 0;
        const bt = getUpdatedAt(b)?.getTime() ?? 0;
        return bt - at;
      });
  }
}

interface Categorized {
  tags: string[];
  bodyAreas?: string[];
  goals?: string[];
  activities?: string[];
  level?: string | null;
  durationWeeks?: number | null;
  status: string;
  /** null/absent on programs written before the field existed — read it via getProgramSchedulingType. */
  schedulingType?: string | null;
}

// --- Scheduled vs. Resource (on-demand) secondary filter ---
type SchedulingPill = "all" | "scheduled" | "resources";

const SCHEDULING_PILLS: { value: SchedulingPill; label: string }[] = [
  { value: "all", label: "All types" },
  { value: "scheduled", label: "Scheduled" },
  { value: "resources", label: "Resources" },
];

function isResource(program: { schedulingType?: string | null }): boolean {
  return getProgramSchedulingType(program) === "ON_DEMAND";
}

function matchesSchedulingPill(
  program: { schedulingType?: string | null },
  pill: SchedulingPill
): boolean {
  if (pill === "all") return true;
  return pill === "resources" ? isResource(program) : !isResource(program);
}

function SchedulingPillFilter({
  value,
  onChange,
}: {
  value: SchedulingPill;
  onChange: (next: SchedulingPill) => void;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange((v as SchedulingPill) ?? "all")}>
      <SelectTrigger className="h-10 min-w-0 grow basis-[calc(50%-0.25rem)] sm:h-9 sm:grow-0 sm:basis-auto sm:w-44 sm:flex-none">
        <SelectValue>
          {(v: string | null) => SCHEDULING_PILLS.find((o) => o.value === v)?.label ?? "All types"}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {SCHEDULING_PILLS.map((pill) => (
          <SelectItem key={pill.value} value={pill.value}>{pill.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ResourcesCallout({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-info-border bg-info-soft p-3 text-body">
      <Info className="mt-0.5 size-4 shrink-0 text-info-foreground" />
      <p className="flex-1 text-muted-foreground">
        <span className="font-medium text-foreground">What are Resources?</span>{" "}
        Resources are on-demand programs (warm-ups, mobility routines, recovery,
        etc.) that clients can use anytime. They do not have a schedule, do not
        appear as required workouts, and do not affect adherence or AI insights.
      </p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-info/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

function SchedulingTypeBadge({ program }: { program: { schedulingType?: string | null } }) {
  const resource = isResource(program);
  return (
    <StatusBadge
      status={resource ? "RESOURCE" : "SCHEDULED"}
      label={resource ? "Resource" : "Scheduled"}
      size="sm"
    />
  );
}

interface ProgramListItem extends Categorized {
  id: string;
  name: string;
  isTemplate: boolean;
  isGlobal: boolean;
  isPublic: boolean;
  sharedToUniversalAt?: Date | null;
  sourceTemplateId?: string | null;
  updatedAt: Date;
  createdAt: Date;
  startDate?: Date | null;
  clientId?: string | null;
  trainer: { id: string; firstName: string; lastName: string } | null;
  client: { id: string; firstName: string; lastName: string; email: string } | null;
  workouts: { id: string; name: string }[];
  _count: { workouts: number };
  isFavorite?: boolean;
  collectionIds?: string[];
}

interface CollectionItem {
  id: string;
  name: string;
  programCount: number;
  lastViewedAt?: Date | string | null;
}

interface GlobalProgramItem extends Categorized {
  id: string;
  name: string;
  description?: string | null;
  globalUpdatedAt?: Date | null;
  updatedAt?: Date;
  isGlobal: boolean;
  trainer: { id: string; firstName: string; lastName: string } | null;
  /** Trainer who shared a Universal copy (copies have no trainer). */
  sharedBy?: { id: string; firstName: string; lastName: string } | null;
  workouts: { id: string; name: string }[];
  _count: { workouts: number };
}

function findMatchedWorkoutId(
  program: { workouts: { id: string; name: string }[] },
  search: string
): string | null {
  if (!search) return null;
  const query = search.toLowerCase();
  const match = program.workouts.find((w) => w.name.toLowerCase().includes(query));
  return match?.id ?? null;
}

function matchesSearch(
  program: { name: string; workouts: { id: string; name: string }[]; tags?: string[] },
  search: string
) {
  const query = search.toLowerCase();
  return (
    program.name.toLowerCase().includes(query) ||
    findMatchedWorkoutId(program, search) !== null ||
    (program.tags ?? []).some((tag) => tag.toLowerCase().includes(query))
  );
}

function clientLabel(client: { firstName: string; lastName: string; email?: string | null }): string {
  return getDisplayName(client);
}

// --- Assigned tab: a derived status distinct from the raw PlanStatus, since
// "Starting Soon" isn't a real stored value — it's ACTIVE + a future startDate.
type AssignedStatus = "ACTIVE" | "STARTING_SOON" | "ON_HOLD" | "COMPLETED" | "ARCHIVED" | "OTHER";

function deriveAssignedStatus(program: { status: string; startDate?: Date | null }): AssignedStatus {
  if (program.status === "PAUSED") return "ON_HOLD";
  if (program.status === "COMPLETED") return "COMPLETED";
  if (program.status === "ARCHIVED") return "ARCHIVED";
  if (program.status === "ACTIVE") {
    if (program.startDate && new Date(program.startDate).getTime() > Date.now()) return "STARTING_SOON";
    return "ACTIVE";
  }
  return "OTHER";
}

const assignedStatusConfig: Record<AssignedStatus, { label: string }> = {
  ACTIVE:         { label: "Active" },
  STARTING_SOON:  { label: "Starting soon" },
  ON_HOLD:        { label: "On hold" },
  COMPLETED:      { label: "Completed" },
  ARCHIVED:       { label: "Archived" },
  OTHER:          { label: "Draft" },
};

function formatDueLabel(date: Date): string {
  const now = new Date();
  const days = Math.round((date.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
  if (days < 0) return "Overdue";
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due in ${days} days`;
}

type AssignedSort =
  | "updated_desc" | "client_asc" | "client_desc"
  | "progress_desc" | "progress_asc" | "start_desc" | "start_asc";

const SORT_OPTIONS: { value: AssignedSort; label: string }[] = [
  { value: "updated_desc", label: "Recently updated" },
  { value: "client_asc", label: "Client Name A-Z" },
  { value: "client_desc", label: "Client Name Z-A" },
  { value: "progress_desc", label: "Progress: Highest" },
  { value: "progress_asc", label: "Progress: Lowest" },
  { value: "start_desc", label: "Start Date: Newest" },
  { value: "start_asc", label: "Start Date: Oldest" },
];

function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows
    .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function WorkoutCount({ count }: { count: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
      <Dumbbell className="size-3.5 shrink-0" />
      {count}
    </span>
  );
}

function UpdatedAt({ date }: { date: Date }) {
  return (
    <span className="text-muted-foreground">
      {formatRelative(date)}
    </span>
  );
}

function SharedToUniversalBadge() {
  return (
    <Badge variant="outline" className="gap-1 text-caption font-medium" title="A copy of this program is in the Universal library">
      <Globe className="size-3" /> Shared to Universal
    </Badge>
  );
}

// Row-actions menu for a Library program, shared by the desktop table row and
// the phone card.
function LibraryProgramMenu({
  program,
  onDuplicate,
  onArchive,
  onRestore,
  onRequestHardDelete,
  onShareToUniversal,
  onAddToCollection,
}: {
  program: ProgramListItem;
  onDuplicate: (id: string) => void;
  onArchive: (id: string) => void;
  onRestore: (id: string) => void;
  onRequestHardDelete: (id: string, name: string) => void;
  onShareToUniversal: (id: string, name: string) => void;
  onAddToCollection: (program: ProgramListItem) => void;
}) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Program actions"
        className="flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-opacity hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:size-8"
      >
        <MoreVertical className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onClick={() => router.push(`/programs/${program.id}/edit`)}>
          <Pencil className="mr-2 size-4" /> Edit
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onDuplicate(program.id)}>
          <Copy className="mr-2 size-4" /> Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push(`/programs/${program.id}?assign=true`)}>
          <UserPlus className="mr-2 size-4" /> Assign Client
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onAddToCollection(program)}>
          <Folder className="mr-2 size-4" /> Add to Collection
        </DropdownMenuItem>
        {program.status !== "ARCHIVED" && (
          <DropdownMenuItem onClick={() => onShareToUniversal(program.id, program.name)}>
            <Globe className="mr-2 size-4" />
            {program.sharedToUniversalAt ? "Share to Universal again" : "Share to Universal"}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {program.status === "ARCHIVED" ? (
          <>
            <DropdownMenuItem onClick={() => onRestore(program.id)}>
              <RotateCcw className="mr-2 size-4" /> Restore
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => onRequestHardDelete(program.id, program.name)}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="mr-2 size-4" /> Delete Permanently
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem
            onClick={() => onArchive(program.id)}
            className="text-destructive focus:text-destructive"
          >
            <Archive className="mr-2 size-4" /> Archive
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AssignedProgramMenu({
  program,
  onDuplicate,
  onArchive,
  onRestore,
  onRequestHardDelete,
}: {
  program: ProgramListItem;
  onDuplicate: (id: string) => void;
  onArchive: (id: string) => void;
  onRestore: (id: string) => void;
  onRequestHardDelete: (id: string, name: string) => void;
}) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Program actions"
        className="flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-opacity hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:size-8"
      >
        <MoreVertical className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem onClick={() => router.push(`/programs/${program.id}/edit`)}>
          <Pencil className="mr-2 size-4" /> Edit
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onDuplicate(program.id)}>
          <Copy className="mr-2 size-4" /> Duplicate
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {program.status === "ARCHIVED" ? (
          <DropdownMenuItem onClick={() => onRestore(program.id)}>
            <RotateCcw className="mr-2 size-4" /> Restore
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            onClick={() => onArchive(program.id)}
            className="text-destructive focus:text-destructive"
          >
            <Archive className="mr-2 size-4" /> Archive
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onClick={() => onRequestHardDelete(program.id, program.name)}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 className="mr-2 size-4" /> Delete Permanently
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// --- Library tab row: Program | Collection | Tags | Workouts | Updated | Actions
function LibraryProgramRow({
  program,
  updatableSet,
  collectionsById,
  onDuplicate,
  onArchive,
  onRestore,
  onRequestHardDelete,
  onShareToUniversal,
  onToggleFavorite,
  togglingFavoriteId,
  onAddToCollection,
  search,
}: {
  program: ProgramListItem;
  updatableSet: Set<string>;
  collectionsById: Map<string, string>;
  onDuplicate: (id: string) => void;
  onArchive: (id: string) => void;
  onRestore: (id: string) => void;
  onRequestHardDelete: (id: string, name: string) => void;
  onShareToUniversal: (id: string, name: string) => void;
  onToggleFavorite: (id: string, next: boolean) => void;
  togglingFavoriteId: string | null;
  onAddToCollection: (program: ProgramListItem) => void;
  search?: string;
}) {
  const matchedWorkoutId = search ? findMatchedWorkoutId(program, search) : null;
  const detailHref = matchedWorkoutId
    ? `/programs/${program.id}?workoutId=${matchedWorkoutId}`
    : `/programs/${program.id}`;

  const collectionNames = (program.collectionIds ?? [])
    .map((id) => collectionsById.get(id))
    .filter((n): n is string => !!n);

  const allTags = [
    ...program.tags,
    ...(program.bodyAreas ?? []),
    ...(program.goals ?? []),
    ...(program.activities ?? []),
  ];

  return (
    <TableRow className="group">
      <TableCell className="max-w-64">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <Dumbbell className="size-4" />
          </div>
          <div className="min-w-0">
            <Link href={detailHref} className="block truncate font-medium hover:text-primary hover:underline">
              {program.name}
            </Link>
            <div className="mt-0.5 flex flex-wrap items-center gap-1">
              {updatableSet.has(program.id) && (
                <Badge variant="outline" className="text-caption font-medium">Update available</Badge>
              )}
              {program.sharedToUniversalAt && <SharedToUniversalBadge />}
            </div>
          </div>
        </div>
      </TableCell>
      <TableCell className="hidden sm:table-cell">
        <SchedulingTypeBadge program={program} />
      </TableCell>
      <TableCell className="hidden md:table-cell text-muted-foreground">
        {collectionNames.length === 0
          ? "—"
          : collectionNames.length === 1
          ? collectionNames[0]
          : `${collectionNames[0]} +${collectionNames.length - 1}`}
      </TableCell>
      <TableCell className="hidden lg:table-cell">
        <div className="flex max-w-56 items-center gap-1 overflow-hidden" title={allTags.join(", ")}>
          {allTags.slice(0, 2).map((t) => (
            <Badge key={t} variant="secondary" className="max-w-28 min-w-0 text-caption">
              <span className="truncate">{t}</span>
            </Badge>
          ))}
          {allTags.length > 2 && (
            <span className="shrink-0 text-caption text-muted-foreground tabular-nums">+{allTags.length - 2}</span>
          )}
          {allTags.length === 0 && <span className="text-muted-foreground">—</span>}
        </div>
      </TableCell>
      <TableCell className="hidden sm:table-cell">
        <WorkoutCount count={program._count.workouts} />
      </TableCell>
      <TableCell className="hidden md:table-cell">
        <UpdatedAt date={program.updatedAt} />
      </TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            disabled={togglingFavoriteId === program.id}
            onClick={() => onToggleFavorite(program.id, !program.isFavorite)}
            title={program.isFavorite ? "Remove from favorites" : "Add to favorites"}
            aria-label={program.isFavorite ? "Remove from favorites" : "Add to favorites"}
            className={cn(
              "inline-flex size-8 items-center justify-center rounded-md transition-opacity hover:bg-muted disabled:opacity-60",
              program.isFavorite
                ? "text-warning opacity-100"
                : "text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            )}
          >
            <Star className={cn("size-4", program.isFavorite && "fill-current")} />
          </button>
          <Link
            href={detailHref}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
            title={matchedWorkoutId ? "View workout" : "View program"}
            aria-label={matchedWorkoutId ? "View workout" : "View program"}
          >
            <Eye className="size-4" />
          </Link>
          <LibraryProgramMenu
            program={program}
            onDuplicate={onDuplicate}
            onArchive={onArchive}
            onRestore={onRestore}
            onRequestHardDelete={onRequestHardDelete}
            onShareToUniversal={onShareToUniversal}
            onAddToCollection={onAddToCollection}
          />
        </div>
      </TableCell>
    </TableRow>
  );
}

function GlobalProgramRow({
  program,
  copying,
  onCopy,
}: {
  program: GlobalProgramItem;
  copying: string | null;
  onCopy: (id: string, name: string) => void;
}) {
  const author = program.sharedBy ?? program.trainer;
  return (
    <TableRow className="group">
      <TableCell className="max-w-64">
        <div className="flex items-start gap-2">
          <Globe className="mt-0.5 size-4 shrink-0 text-primary/60" />
          <div className="min-w-0">
            <p className="font-medium truncate">{program.name}</p>
            {program.description && (
              <p className="truncate text-xs text-muted-foreground">{program.description}</p>
            )}
          </div>
        </div>
      </TableCell>
      <TableCell className="hidden sm:table-cell">
        <SchedulingTypeBadge program={program} />
      </TableCell>
      <TableCell className="hidden md:table-cell text-muted-foreground">—</TableCell>
      <TableCell className="hidden lg:table-cell">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary" className="text-caption font-medium">
            {program.isGlobal ? "Global" : "Community"}
          </Badge>
          {!program.isGlobal && author && (
            <span className="text-caption">
              by {author.firstName} {author.lastName}
            </span>
          )}
          {program.tags.slice(0, 2).map((tag) => (
            <Badge key={tag} variant="secondary" className="text-caption">{tag}</Badge>
          ))}
        </div>
      </TableCell>
      <TableCell className="hidden sm:table-cell">
        <WorkoutCount count={program._count.workouts} />
      </TableCell>
      <TableCell className="hidden md:table-cell text-muted-foreground">
        {formatRelative(program.globalUpdatedAt)}
      </TableCell>
      <TableCell className="text-right">
        <Button
          size="sm"
          variant="outline"
          disabled={copying === program.id}
          onClick={() => onCopy(program.id, program.name)}
        >
          {copying === program.id ? "Copying…" : "Copy to My Library"}
        </Button>
      </TableCell>
    </TableRow>
  );
}

// --- Assigned tab row: Client | Program | Progress | Next Workout | Status | Updated | Actions
function AssignedProgramRow({
  program,
  progress,
  usage,
  onDuplicate,
  onArchive,
  onRestore,
  onRequestHardDelete,
}: {
  program: ProgramListItem;
  progress?: ProgramProgress;
  usage?: ProgramUsage;
  onDuplicate: (id: string) => void;
  onArchive: (id: string) => void;
  onRestore: (id: string) => void;
  onRequestHardDelete: (id: string, name: string) => void;
}) {
  const derivedStatus = deriveAssignedStatus(program);
  const assignedStatus = assignedStatusConfig[derivedStatus];
  const total = progress?.total ?? 0;
  const completed = progress?.completed ?? 0;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  // A resource has no schedule, so a progress bar and a "due" label are both
  // meaningless — how often it's been used is the only real signal.
  const resource = isResource(program);
  const usageCount = usage?.count ?? 0;

  return (
    <TableRow className="group">
      <TableCell className="max-w-36 sm:max-w-none">
        {program.client ? (
          <Link href={`/clients/${program.client.id}`} className="flex min-w-0 items-center gap-2.5 hover:underline">
            <UserAvatar firstName={program.client.firstName} lastName={program.client.lastName} email={program.client.email} size="sm" />
            <span className="truncate font-medium">{clientLabel(program.client)}</span>
          </Link>
        ) : (
          <span className="text-muted-foreground">Unassigned</span>
        )}
      </TableCell>
      <TableCell className="max-w-52">
        <Link href={`/programs/${program.id}`} className="block truncate font-medium hover:text-primary hover:underline">
          {program.name}
        </Link>
        {!resource && program.durationWeeks != null && (
          <Badge variant="outline" className="mt-1 text-caption font-medium">
            {pluralize(program.durationWeeks, "week")}
          </Badge>
        )}
      </TableCell>
      <TableCell className="hidden md:table-cell">
        <SchedulingTypeBadge program={program} />
      </TableCell>
      {resource ? (
        <>
          <TableCell className="min-w-44">
            <div className="flex items-center gap-1.5 text-sm">
              <Repeat className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="font-medium">
                Used {pluralize(usageCount, "time")}
              </span>
            </div>
            <p className="text-caption">
              {usage?.lastUsedAt
                ? `Last used ${formatDate(usage.lastUsedAt)}`
                : "Not used yet"}
            </p>
          </TableCell>
          <TableCell className="hidden sm:table-cell" />
        </>
      ) : (
        <>
          <TableCell className="min-w-36">
            {total === 0 ? (
              <span className="text-muted-foreground">Not started</span>
            ) : (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{percent}%</span>
                </div>
                <Progress value={percent} className="h-1.5" />
                <p className="text-caption">{completed} of {total} workouts</p>
              </div>
            )}
          </TableCell>
          <TableCell className="hidden sm:table-cell">
            {progress?.nextSession ? (
              <div>
                <p className="truncate text-sm">{progress.nextSession.workoutName}</p>
                <p className="text-caption">{formatDueLabel(new Date(progress.nextSession.scheduledDate))}</p>
              </div>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </TableCell>
        </>
      )}
      <TableCell>
        <StatusBadge status={derivedStatus} label={assignedStatus.label} size="sm" />
      </TableCell>
      <TableCell className="hidden lg:table-cell">
        <UpdatedAt date={program.updatedAt} />
      </TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          <Link
            href={`/programs/${program.id}`}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
            title="View program"
            aria-label="View program"
          >
            <Eye className="size-4" />
          </Link>
          <AssignedProgramMenu
            program={program}
            onDuplicate={onDuplicate}
            onArchive={onArchive}
            onRestore={onRestore}
            onRequestHardDelete={onRequestHardDelete}
          />
        </div>
      </TableCell>
    </TableRow>
  );
}

// --- Phone cards (below sm): the tables above hide most columns at this width
// and the remaining ones still overflow, so each row gets a stacked layout with
// the actions pinned top-right.

function LibraryProgramCard({
  program,
  updatableSet,
  onToggleFavorite,
  togglingFavoriteId,
  search,
  ...menuProps
}: {
  program: ProgramListItem;
  updatableSet: Set<string>;
  onDuplicate: (id: string) => void;
  onArchive: (id: string) => void;
  onRestore: (id: string) => void;
  onRequestHardDelete: (id: string, name: string) => void;
  onShareToUniversal: (id: string, name: string) => void;
  onToggleFavorite: (id: string, next: boolean) => void;
  togglingFavoriteId: string | null;
  onAddToCollection: (program: ProgramListItem) => void;
  search?: string;
}) {
  const matchedWorkoutId = search ? findMatchedWorkoutId(program, search) : null;
  const detailHref = matchedWorkoutId
    ? `/programs/${program.id}?workoutId=${matchedWorkoutId}`
    : `/programs/${program.id}`;

  return (
    <li className="flex items-start gap-3 p-4">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Dumbbell className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <Link href={detailHref} className="line-clamp-2 font-medium break-words hover:text-primary hover:underline">
          {program.name}
        </Link>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-caption">
          <SchedulingTypeBadge program={program} />
          <WorkoutCount count={program._count.workouts} />
          <UpdatedAt date={program.updatedAt} />
        </div>
        {(updatableSet.has(program.id) || program.sharedToUniversalAt) && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {updatableSet.has(program.id) && (
              <Badge variant="outline" className="text-caption font-medium">Update available</Badge>
            )}
            {program.sharedToUniversalAt && <SharedToUniversalBadge />}
          </div>
        )}
      </div>
      <div className="-mt-1.5 -mr-2 flex shrink-0 items-center">
        <button
          type="button"
          disabled={togglingFavoriteId === program.id}
          onClick={() => onToggleFavorite(program.id, !program.isFavorite)}
          title={program.isFavorite ? "Remove from favorites" : "Add to favorites"}
          aria-label={program.isFavorite ? "Remove from favorites" : "Add to favorites"}
          className={cn(
            "inline-flex size-10 items-center justify-center rounded-md hover:bg-muted disabled:opacity-60",
            program.isFavorite ? "text-warning" : "text-muted-foreground"
          )}
        >
          <Star className={cn("size-4", program.isFavorite && "fill-current")} />
        </button>
        <LibraryProgramMenu program={program} {...menuProps} />
      </div>
    </li>
  );
}

function GlobalProgramCard({
  program,
  copying,
  onCopy,
}: {
  program: GlobalProgramItem;
  copying: string | null;
  onCopy: (id: string, name: string) => void;
}) {
  return (
    <li className="flex flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-primary/60">
          <Globe className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 font-medium break-words">{program.name}</p>
          {program.description && (
            <p className="mt-0.5 line-clamp-2 text-caption">{program.description}</p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-caption">
            <SchedulingTypeBadge program={program} />
            <Badge variant="secondary" className="text-caption font-medium">
              {program.isGlobal ? "Global" : "Community"}
            </Badge>
            <WorkoutCount count={program._count.workouts} />
          </div>
        </div>
      </div>
      <Button
        variant="outline"
        className="h-10 w-full"
        disabled={copying === program.id}
        onClick={() => onCopy(program.id, program.name)}
      >
        {copying === program.id ? "Copying…" : "Copy to My Library"}
      </Button>
    </li>
  );
}

function AssignedProgramCard({
  program,
  progress,
  usage,
  onDuplicate,
  onArchive,
  onRestore,
  onRequestHardDelete,
}: {
  program: ProgramListItem;
  progress?: ProgramProgress;
  usage?: ProgramUsage;
  onDuplicate: (id: string) => void;
  onArchive: (id: string) => void;
  onRestore: (id: string) => void;
  onRequestHardDelete: (id: string, name: string) => void;
}) {
  const derivedStatus = deriveAssignedStatus(program);
  const assignedStatus = assignedStatusConfig[derivedStatus];
  const total = progress?.total ?? 0;
  const completed = progress?.completed ?? 0;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  const resource = isResource(program);
  const usageCount = usage?.count ?? 0;

  return (
    <li className="flex flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {program.client ? (
            <Link href={`/clients/${program.client.id}`} className="flex min-w-0 items-center gap-2.5 hover:underline">
              <UserAvatar firstName={program.client.firstName} lastName={program.client.lastName} email={program.client.email} size="sm" />
              <span className="truncate font-medium">{clientLabel(program.client)}</span>
            </Link>
          ) : (
            <span className="text-muted-foreground">Unassigned</span>
          )}
          <Link
            href={`/programs/${program.id}`}
            className="mt-1.5 line-clamp-2 text-body break-words text-muted-foreground hover:text-primary hover:underline"
          >
            {program.name}
          </Link>
        </div>
        <div className="-mt-1.5 -mr-2 flex shrink-0 items-center gap-1">
          <StatusBadge status={derivedStatus} label={assignedStatus.label} size="sm" />
          <AssignedProgramMenu
            program={program}
            onDuplicate={onDuplicate}
            onArchive={onArchive}
            onRestore={onRestore}
            onRequestHardDelete={onRequestHardDelete}
          />
        </div>
      </div>
      {resource ? (
        <p className="flex items-center gap-1.5 text-caption">
          <Repeat className="size-3.5 shrink-0" />
          Used {pluralize(usageCount, "time")}
          {usage?.lastUsedAt && ` · last ${formatDate(usage.lastUsedAt)}`}
        </p>
      ) : total === 0 ? (
        <p className="text-caption">Not started</p>
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-caption">
            <span>{completed} of {total} workouts</span>
            <span className="font-medium text-foreground tabular-nums">{percent}%</span>
          </div>
          <Progress value={percent} className="h-1.5" />
          {progress?.nextSession && (
            <p className="truncate text-caption">
              Next: <span className="text-foreground">{progress.nextSession.workoutName}</span>
              {" · "}
              {formatDueLabel(new Date(progress.nextSession.scheduledDate))}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function ProgramsEmptyState({
  title,
  description,
  showCreateActions,
  onUseTemplate,
  onClearFilters,
}: {
  title: string;
  description: string;
  showCreateActions: boolean;
  onUseTemplate?: () => void;
  /** Shown instead of the create menu when filters hid every program. */
  onClearFilters?: () => void;
}) {
  return (
    <EmptyState
      icon={Library}
      title={title}
      description={description}
      className="rounded-xl bg-card shadow-xs ring-1 ring-border"
      action={
        onClearFilters ? (
          <Button variant="outline" size="sm" onClick={onClearFilters}>
            Clear filters
          </Button>
        ) : showCreateActions ? (
          <CreateProgramMenu onUseTemplate={onUseTemplate} trigger={<Button variant="outline" size="sm" />}>
            <Plus className="size-4" />
            Create program
          </CreateProgramMenu>
        ) : undefined
      }
    />
  );
}

// --- Collections chip strip: "All programs" + one chip per collection ---
function CollectionChip({
  label,
  count,
  selected,
  onClick,
  onRename,
  onDelete,
}: {
  label: string;
  count: number;
  selected: boolean;
  onClick: () => void;
  onRename?: () => void;
  onDelete?: () => void;
}) {
  const hasMenu = Boolean(onRename || onDelete);

  return (
    <div
      className={cn(
        "group/chip inline-flex h-8 items-center rounded-full border text-sm transition-colors",
        selected
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground"
      )}
    >
      <button
        type="button"
        aria-pressed={selected}
        onClick={onClick}
        className={cn(
          "inline-flex h-full items-center gap-1.5 rounded-full pl-3 outline-none focus-visible:ring-2 focus-visible:ring-ring",
          hasMenu ? "pr-1.5" : "pr-3",
          !selected && "hover:bg-muted"
        )}
      >
        <span className="max-w-40 truncate">{label}</span>
        <span
          className={cn(
            "tabular-nums text-xs",
            selected ? "text-primary-foreground/80" : "text-muted-foreground"
          )}
        >
          {count}
        </span>
      </button>
      {hasMenu && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`${label} options`}
                className={cn(
                  "mr-1 rounded-full",
                  selected
                    ? "text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground"
                    : "opacity-0 group-hover/chip:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100 [@media(hover:none)]:opacity-100"
                )}
              />
            }
          >
            <MoreVertical className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-36">
            {onRename && (
              <DropdownMenuItem onClick={onRename}>
                <Pencil className="mr-2 size-4" /> Rename
              </DropdownMenuItem>
            )}
            {onDelete && (
              <DropdownMenuItem onClick={onDelete} variant="destructive">
                <Trash2 className="mr-2 size-4" /> Delete
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

// --- Filters panel: checkbox-group facets for the Library tab ---
function CheckboxGroup({
  options,
  selected,
  onToggle,
  onClear,
  limit,
}: {
  options: (string | { value: string; label: string })[];
  selected: Set<string>;
  onToggle: (value: string) => void;
  onClear: () => void;
  limit?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const normalized = options.map((opt) => (typeof opt === "string" ? { value: opt, label: opt } : opt));
  const visible = limit && !expanded ? normalized.slice(0, limit) : normalized;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <label className="flex items-center gap-1.5 text-sm">
        <Checkbox checked={selected.size === 0} onCheckedChange={() => onClear()} />
        All
      </label>
      {visible.map((opt) => (
        <label key={opt.value} className="flex items-center gap-1.5 text-sm">
          <Checkbox checked={selected.has(opt.value)} onCheckedChange={() => onToggle(opt.value)} />
          {opt.label}
        </label>
      ))}
      {limit != null && normalized.length > limit && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="rounded-sm text-caption font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded ? "Show less" : `+ Show more`}
        </button>
      )}
    </div>
  );
}

function ProgramFiltersPanel({
  typeFilter,
  onTypeFilterChange,
  sportFilter,
  onToggleSport,
  bodyAreaFilter,
  onToggleBodyArea,
  goalFilter,
  onToggleGoal,
  levelFilter,
  onToggleLevel,
  durationFilter,
  onToggleDuration,
  statusFilter,
  onToggleStatus,
  schedulingPill,
  onSchedulingPillChange,
  onReset,
  onApply,
}: {
  typeFilter: "all" | "clinical" | "global";
  onTypeFilterChange: (v: "all" | "clinical" | "global") => void;
  sportFilter: Set<string>;
  onToggleSport: (v: string) => void;
  bodyAreaFilter: Set<string>;
  onToggleBodyArea: (v: string) => void;
  goalFilter: Set<string>;
  onToggleGoal: (v: string) => void;
  levelFilter: Set<string>;
  onToggleLevel: (v: string) => void;
  durationFilter: Set<DurationBucket>;
  onToggleDuration: (v: DurationBucket) => void;
  statusFilter: Set<string>;
  onToggleStatus: (v: string) => void;
  schedulingPill: SchedulingPill;
  onSchedulingPillChange: (v: SchedulingPill) => void;
  onReset: () => void;
  onApply: () => void;
}) {
  return (
    <div className="flex flex-col gap-5 rounded-xl bg-card p-4 shadow-xs ring-1 ring-border sm:p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-heading text-foreground">Filters</h2>
        <button
          type="button"
          onClick={onReset}
          className="rounded-sm text-label text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          Clear all
        </button>
      </div>

      {/* Facets flow into columns on wide screens so the panel stays short. */}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-label text-foreground"><Users className="size-3.5 text-muted-foreground" /> Source</p>
          <RadioGroup
            aria-label="Source"
            value={typeFilter}
            onValueChange={(v) => onTypeFilterChange(v as "all" | "clinical" | "global")}
            className="flex flex-wrap items-center gap-4"
          >
            {(["all", "clinical", "global"] as const).map((v) => (
              <label key={v} className="flex items-center gap-1.5 text-sm">
                <RadioGroupItem value={v} />
                {v === "all" ? "All sources" : v === "clinical" ? "My programs" : "MIA programs"}
              </label>
            ))}
          </RadioGroup>
        </div>

        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-label text-foreground"><CalendarDays className="size-3.5 text-muted-foreground" /> Schedule</p>
          <RadioGroup
            aria-label="Schedule"
            value={schedulingPill}
            onValueChange={(v) => onSchedulingPillChange(v as SchedulingPill)}
            className="flex flex-wrap items-center gap-4"
          >
            {SCHEDULING_PILLS.map((o) => (
              <label key={o.value} className="flex items-center gap-1.5 text-sm">
                <RadioGroupItem value={o.value} />
                {o.value === "all" ? "Any" : o.label}
              </label>
            ))}
          </RadioGroup>
        </div>

        <div className="space-y-1.5">
          <p className="text-label text-foreground">Sport</p>
          <CheckboxGroup options={SPORT_OPTIONS} selected={sportFilter} onToggle={onToggleSport} onClear={() => sportFilter.forEach(onToggleSport)} limit={5} />
        </div>

        <div className="space-y-1.5">
          <p className="text-label text-foreground">Body area</p>
          <CheckboxGroup options={BODY_AREA_OPTIONS} selected={bodyAreaFilter} onToggle={onToggleBodyArea} onClear={() => bodyAreaFilter.forEach(onToggleBodyArea)} limit={5} />
        </div>

        <div className="space-y-1.5">
          <p className="text-label text-foreground">Goal</p>
          <CheckboxGroup options={GOAL_OPTIONS} selected={goalFilter} onToggle={onToggleGoal} onClear={() => goalFilter.forEach(onToggleGoal)} />
        </div>

        <div className="space-y-1.5">
          <p className="text-label text-foreground">Level</p>
          <CheckboxGroup
            options={LEVEL_OPTIONS}
            selected={levelFilter}
            onToggle={onToggleLevel}
            onClear={() => levelFilter.forEach(onToggleLevel)}
          />
        </div>

        <div className="space-y-1.5">
          <p className="text-label text-foreground">Duration</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex items-center gap-1.5 text-sm">
              <Checkbox checked={durationFilter.size === 0} onCheckedChange={() => durationFilter.forEach(onToggleDuration)} />
              Any duration
            </label>
            {DURATION_OPTIONS.map((opt) => (
              <label key={opt.value} className="flex items-center gap-1.5 text-sm">
                <Checkbox checked={durationFilter.has(opt.value)} onCheckedChange={() => onToggleDuration(opt.value)} />
                {opt.label}
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-label text-foreground">Status</p>
          <CheckboxGroup
            options={STATUS_OPTIONS}
            selected={statusFilter}
            onToggle={onToggleStatus}
            onClear={() => statusFilter.forEach(onToggleStatus)}
          />
        </div>
      </div>

      {/* Filters apply as you click; this just tucks the panel away. */}
      <div className="flex justify-end border-t border-border pt-4">
        <Button variant="outline" onClick={onApply}>Done</Button>
      </div>
    </div>
  );
}

/**
 * The trainer's Programs page (Library + Assigned tabs).
 *
 * Trainer-only by construction: app/(platform)/programs/page.tsx branches on
 * role and renders ClientProgramsView for clients, so this component no longer
 * carries any client-role conditionals.
 */
export function ProgramListClient({
  programs,
  globalPrograms = [],
  updatableIds = [],
  collections = [],
  progressByProgramId = {},
  usageByProgramId = {},
}: {
  programs: ProgramListItem[];
  globalPrograms?: GlobalProgramItem[];
  updatableIds?: string[];
  collections?: CollectionItem[];
  progressByProgramId?: Record<string, ProgramProgress>;
  usageByProgramId?: Record<string, ProgramUsage>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState("");
  const updatableSet = new Set(updatableIds);
  const [copying, setCopying] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<"all" | "clinical" | "global">("all");
  const [librarySort, setLibrarySort] = useState<LibrarySort>("recent");
  const [pendingHardDelete, setPendingHardDelete] = useState<{ id: string; name: string; clientProgram?: boolean } | null>(null);
  const [hardDeleting, setHardDeleting] = useState(false);
  const [pendingArchive, setPendingArchive] = useState<{ id: string; name: string } | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [pendingShare, setPendingShare] = useState<{ id: string; name: string } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [togglingFavoriteId, setTogglingFavoriteId] = useState<string | null>(null);

  // Library-tab-only: quick View dropdown, the Filters panel, and Collections.
  const [chipFilter, setChipFilter] = useState<"all" | "recent" | "favorites" | "archived">("all");
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sportFilter, setSportFilter] = useState<Set<string>>(new Set());
  const [bodyAreaFilter, setBodyAreaFilter] = useState<Set<string>>(new Set());
  const [goalFilter, setGoalFilter] = useState<Set<string>>(new Set());
  const [levelFilter, setLevelFilter] = useState<Set<string>>(new Set());
  const [durationFilter, setDurationFilter] = useState<Set<DurationBucket>>(new Set());
  const [libraryStatusFilter, setLibraryStatusFilter] = useState<Set<string>>(new Set());
  const [createCollectionOpen, setCreateCollectionOpen] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");
  const [creatingCollection, setCreatingCollection] = useState(false);
  const [renamingCollection, setRenamingCollection] = useState<{ id: string; name: string } | null>(null);
  const [renameCollectionValue, setRenameCollectionValue] = useState("");
  const [savingCollectionRename, setSavingCollectionRename] = useState(false);
  const [pendingDeleteCollection, setPendingDeleteCollection] = useState<{ id: string; name: string } | null>(null);
  const [deletingCollection, setDeletingCollection] = useState(false);
  const [manageMembersOpen, setManageMembersOpen] = useState(false);
  const [memberSelection, setMemberSelection] = useState<Set<string>>(new Set());
  const [savingMembers, setSavingMembers] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");

  // Row-level "Add to Collection" — the inverse of the above: pick a program
  // first (from its row menu), then choose which collections it belongs to.
  const [addToCollectionsProgram, setAddToCollectionsProgram] = useState<ProgramListItem | null>(null);
  const [addToCollectionsSelection, setAddToCollectionsSelection] = useState<Set<string>>(new Set());
  const [savingProgramCollections, setSavingProgramCollections] = useState(false);
  const [extraCollections, setExtraCollections] = useState<CollectionItem[]>([]);
  const [inlineCollectionName, setInlineCollectionName] = useState("");
  const [creatingInlineCollection, setCreatingInlineCollection] = useState(false);

  // Assigned-tab-only: sort and search. The status filter is URL-driven (see
  // assignedStatusFilter below) so the summary StatCards can link into it.
  const [assignedSearch, setAssignedSearch] = useState("");
  const [assignedSort, setAssignedSort] = useState<AssignedSort>("updated_desc");

  const [resourcesCalloutDismissed, setResourcesCalloutDismissed] = useState(false);
  // Optimistic "just opened" timestamps, keyed by collection id, so clicking a
  // tile reorders the grid immediately instead of waiting on the server write.
  const [viewedOverrides, setViewedOverrides] = useState<Record<string, number>>({});

  // collections prop plus any created inline this session that the prop
  // hasn't caught up to yet (router.refresh() is async).
  const allCollections = useMemo(() => {
    const known = new Set(collections.map((c) => c.id));
    return [...collections, ...extraCollections.filter((c) => !known.has(c.id))];
  }, [collections, extraCollections]);

  const collectionsById = useMemo(
    () => new Map(allCollections.map((c) => [c.id, c.name])),
    [allCollections]
  );

  function lastViewedTime(c: CollectionItem): number {
    const override = viewedOverrides[c.id];
    if (override) return override;
    return c.lastViewedAt ? new Date(c.lastViewedAt).getTime() : 0;
  }

  function handleSelectCollection(id: string | null) {
    setSelectedCollectionId(id);
    if (id) {
      setViewedOverrides((prev) => ({ ...prev, [id]: Date.now() }));
      touchCollectionViewedAction(id).catch(() => {
        // Best-effort — the tile already reordered locally, and the next
        // real page load falls back to whatever the server has on file.
      });
    }
  }

  // The chip strip leads with whichever collections were opened most
  // recently. Never-viewed collections (pre-dating this feature) sort last,
  // by name.
  const sortedCollections = useMemo(
    () =>
      [...allCollections].sort(
        (a, b) => lastViewedTime(b) - lastViewedTime(a) || a.name.localeCompare(b.name)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allCollections, viewedOverrides]
  );

  const activeTab = searchParams.get("tab") === "programs" ? "programs" : "templates";

  // Search-param helpers — the tab, the Scheduled/Resources pill and the
  // Assigned status filter all live in the URL so they survive a refresh and
  // can be linked to (the summary StatCards link into the status filter).
  function hrefWithParams(updates: Record<string, string | null>): string {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value === null) params.delete(key);
      else params.set(key, value);
    }
    const nextQuery = params.toString();
    return nextQuery ? `${pathname}?${nextQuery}` : pathname;
  }

  function pushParams(updates: Record<string, string | null>) {
    router.push(hrefWithParams(updates));
  }

  function handleTabChange(nextTab: string) {
    // `status` is Assigned-tab-only (its values include the derived
    // "STARTING_SOON"), so it must not leak into the Library tab.
    pushParams({ tab: nextTab === "templates" ? null : nextTab, status: null });
  }

  const typeParam = searchParams.get("type");
  const schedulingPill: SchedulingPill =
    typeParam === "scheduled" || typeParam === "resources" ? typeParam : "all";

  function handleSchedulingPillChange(next: SchedulingPill) {
    pushParams({ type: next === "all" ? null : next });
  }

  const statusParam = searchParams.get("status");
  const assignedStatusFilter: "all" | AssignedStatus =
    statusParam === "ACTIVE" ||
    statusParam === "STARTING_SOON" ||
    statusParam === "ON_HOLD" ||
    statusParam === "COMPLETED" ||
    statusParam === "ARCHIVED"
      ? statusParam
      : "all";

  function handleAssignedStatusChange(next: string | null) {
    pushParams({ status: !next || next === "all" ? null : next });
  }

  // ---------- Assigned tab ----------
  const assignedPrograms = programs; // page.tsx already scoped this fetch to hasClient:true

  const assignedStatCounts = useMemo(() => {
    const counts: Record<AssignedStatus, number> = { ACTIVE: 0, STARTING_SOON: 0, ON_HOLD: 0, COMPLETED: 0, ARCHIVED: 0, OTHER: 0 };
    for (const p of assignedPrograms) counts[deriveAssignedStatus(p)] += 1;
    return counts;
  }, [assignedPrograms]);

  const filteredAssigned = useMemo(() => {
    let rows = assignedPrograms.filter((p) => {
      if (assignedSearch) {
        const clientMatch = p.client && clientLabel(p.client).toLowerCase().includes(assignedSearch.toLowerCase());
        if (!matchesSearch(p, assignedSearch) && !clientMatch) return false;
      }
      // Archived client copies only show under their own chip, like the
      // Library's Archived view.
      if (assignedStatusFilter === "all" && p.status === "ARCHIVED") return false;
      if (assignedStatusFilter !== "all" && deriveAssignedStatus(p) !== assignedStatusFilter) return false;
      if (!matchesSchedulingPill(p, schedulingPill)) return false;
      return true;
    });

    rows = [...rows].sort((a, b) => {
      switch (assignedSort) {
        case "client_asc":
          return clientLabel(a.client ?? { firstName: "", lastName: "" }).localeCompare(clientLabel(b.client ?? { firstName: "", lastName: "" }));
        case "client_desc":
          return clientLabel(b.client ?? { firstName: "", lastName: "" }).localeCompare(clientLabel(a.client ?? { firstName: "", lastName: "" }));
        case "progress_desc":
        case "progress_asc": {
          const pa = progressByProgramId[a.id];
          const pb = progressByProgramId[b.id];
          const percentA = pa && pa.total > 0 ? pa.completed / pa.total : 0;
          const percentB = pb && pb.total > 0 ? pb.completed / pb.total : 0;
          return assignedSort === "progress_desc" ? percentB - percentA : percentA - percentB;
        }
        case "start_desc":
          return new Date(b.startDate ?? b.createdAt).getTime() - new Date(a.startDate ?? a.createdAt).getTime();
        case "start_asc":
          return new Date(a.startDate ?? a.createdAt).getTime() - new Date(b.startDate ?? b.createdAt).getTime();
        default:
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
    });

    return rows;
  }, [assignedPrograms, assignedSearch, assignedStatusFilter, schedulingPill, assignedSort, progressByProgramId]);

  function handleExportAssigned() {
    const header = ["Client", "Program", "Type", "Progress %", "Status", "Last Updated"];
    const rows = filteredAssigned.map((p) => {
      const progress = progressByProgramId[p.id];
      const percent = progress && progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0;
      return [
        p.client ? clientLabel(p.client) : "Unassigned",
        p.name,
        isResource(p) ? "Resource" : "Scheduled",
        String(percent),
        assignedStatusConfig[deriveAssignedStatus(p)].label,
        new Date(p.updatedAt).toISOString(),
      ];
    });
    downloadCsv(`assigned-programs-${new Date().toISOString().slice(0, 10)}.csv`, [header, ...rows]);
  }

  // ---------- Library tab ----------
  function matchesChip(p: Categorized & { isFavorite?: boolean }): boolean {
    if (chipFilter === "archived") return p.status === "ARCHIVED";
    if (p.status === "ARCHIVED") return false;
    switch (chipFilter) {
      case "recent":
        return true; // recency handled separately via updatedAt window below
      case "favorites":
        return !!p.isFavorite;
      default:
        return true;
    }
  }

  function matchesRecentWindow(updatedAt: Date): boolean {
    if (chipFilter !== "recent") return true;
    return Date.now() - new Date(updatedAt).getTime() < RECENT_WINDOW_MS;
  }

  function matchesFacets(p: Categorized): boolean {
    if (sportFilter.size > 0 && !(p.activities ?? []).some((a) => sportFilter.has(a))) return false;
    if (bodyAreaFilter.size > 0 && !(p.bodyAreas ?? []).some((a) => bodyAreaFilter.has(a))) return false;
    if (goalFilter.size > 0 && !(p.goals ?? []).some((a) => goalFilter.has(a))) return false;
    if (levelFilter.size > 0 && !(p.level && levelFilter.has(p.level))) return false;
    if (durationFilter.size > 0 && !Array.from(durationFilter).some((b) => matchesDurationBucket(p.durationWeeks, b))) return false;
    if (libraryStatusFilter.size > 0 && !libraryStatusFilter.has(p.status)) return false;
    return true;
  }

  const activeFilterCount =
    sportFilter.size + bodyAreaFilter.size + goalFilter.size + levelFilter.size +
    durationFilter.size + libraryStatusFilter.size + (typeFilter !== "all" ? 1 : 0);

  function handleResetFilters() {
    setTypeFilter("all");
    setSportFilter(new Set());
    setBodyAreaFilter(new Set());
    setGoalFilter(new Set());
    setLevelFilter(new Set());
    setDurationFilter(new Set());
    setLibraryStatusFilter(new Set());
  }

  function makeToggleSet<T>(setter: React.Dispatch<React.SetStateAction<Set<T>>>) {
    return (value: T) => {
      setter((prev) => {
        const next = new Set(prev);
        if (next.has(value)) next.delete(value);
        else next.add(value);
        return next;
      });
    };
  }

  // Library tab — clinical (my own) programs
  const filteredClinical = sortLibraryPrograms(
    activeTab === "templates" && typeFilter !== "global"
      ? programs.filter((p) => {
          if (search && !matchesSearch(p, search)) return false;
          if (!matchesChip(p)) return false;
          if (!matchesRecentWindow(p.updatedAt)) return false;
          if (!matchesSchedulingPill(p, schedulingPill)) return false;
          if (!matchesFacets(p)) return false;
          if (selectedCollectionId && !(p.collectionIds ?? []).includes(selectedCollectionId)) return false;
          return true;
        })
      : [],
    librarySort,
    (p) => p.updatedAt
  );

  // Library tab — global subset
  const filteredGlobal = sortLibraryPrograms(
    activeTab === "templates" && typeFilter !== "clinical"
      ? globalPrograms.filter((p) => {
          // Universal rows can't be favorited or archived by the trainer, so
          // those chips show none of them; "Recent" uses the copy's own date.
          if (chipFilter === "favorites" || chipFilter === "archived") return false;
          if (!matchesRecentWindow(p.globalUpdatedAt ?? p.updatedAt ?? new Date(0))) return false;
          if (search && !matchesSearch(p, search)) return false;
          if (!matchesSchedulingPill(p, schedulingPill)) return false;
          if (!matchesFacets(p)) return false;
          return true;
        })
      : [],
    librarySort,
    (p) => p.globalUpdatedAt
  );

  // Search, chips, facets or a collection hid every program: say so instead
  // of "Your library is empty".
  const libraryNarrowed =
    programs.length + globalPrograms.length > 0 &&
    !(typeFilter === "global" && globalPrograms.length === 0) &&
    (!!search || chipFilter !== "all" || activeFilterCount > 0 || schedulingPill !== "all" || !!selectedCollectionId);

  function clearLibraryFilters() {
    handleResetFilters();
    handleSchedulingPillChange("all");
    setSearch("");
    setChipFilter("all");
    setSelectedCollectionId(null);
  }

  async function handleDuplicate(id: string) {
    const result = await duplicateProgramAction(id);
    if (result.success) {
      const copy = result.data;
      toast.success(`"${copy.name}" added to your library`, {
        action: { label: "Open", onClick: () => router.push(`/programs/${copy.id}/edit`) },
      });
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  function findProgramName(id: string) {
    return programs.find((p) => p.id === id)?.name ?? "this program";
  }

  // Archive asks first (in-app dialog, see below) — it hides the program and
  // takes it off the assign picker.
  function handleArchive(id: string) {
    setPendingArchive({ id, name: findProgramName(id) });
  }

  async function handleConfirmArchive() {
    if (!pendingArchive) return;
    setArchiving(true);
    try {
      const result = await deleteProgramAction(pendingArchive.id);
      if (result.success) {
        const archived = pendingArchive;
        toast.success(`"${archived.name}" archived`, {
          action: { label: "Undo", onClick: () => handleRestore(archived.id) },
        });
        setPendingArchive(null);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setArchiving(false);
    }
  }

  async function handleRestore(id: string) {
    const result = await restoreProgramAction(id);
    if (result.success) {
      toast.success(`"${findProgramName(id)}" restored`);
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  async function handleConfirmHardDelete() {
    if (!pendingHardDelete) return;
    setHardDeleting(true);
    try {
      // Assigned-tab rows are client copies: they delete in one step (no
      // archive-first rule), which only deleteClientProgramAction allows.
      const result = pendingHardDelete.clientProgram
        ? await deleteClientProgramAction(pendingHardDelete.id)
        : await hardDeleteProgramAction(pendingHardDelete.id);
      if (result.success) {
        toast.success("Program permanently deleted");
        setPendingHardDelete(null);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setHardDeleting(false);
    }
  }

  async function handleConfirmShare() {
    if (!pendingShare) return;
    setSharing(true);
    try {
      const result = await shareProgramToUniversalAction(pendingShare.id);
      if (result.success) {
        toast.success(`"${pendingShare.name}" shared to Universal`);
        setPendingShare(null);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setSharing(false);
    }
  }

  async function handleCopyGlobal(globalProgramId: string, name: string) {
    setCopying(globalProgramId);
    try {
      const result = await copyGlobalProgramAction(globalProgramId);
      if (result.success) {
        toast.success(`"${name}" copied to your library`);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setCopying(null);
    }
  }

  async function handleToggleFavorite(id: string, next: boolean) {
    setTogglingFavoriteId(id);
    try {
      const result = await toggleProgramFavoriteAction(id, next);
      if (result.success) {
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setTogglingFavoriteId(null);
    }
  }

  function openRenameCollection(collection: { id: string; name: string }) {
    setRenamingCollection(collection);
    setRenameCollectionValue(collection.name);
  }

  async function handleRenameCollection() {
    if (!renamingCollection) return;
    setSavingCollectionRename(true);
    try {
      const result = await renameCollectionAction(renamingCollection.id, renameCollectionValue);
      if (result.success) {
        toast.success(`Collection renamed to "${result.data.name}"`);
        setRenamingCollection(null);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setSavingCollectionRename(false);
    }
  }

  async function handleDeleteCollection() {
    if (!pendingDeleteCollection) return;
    setDeletingCollection(true);
    try {
      const result = await deleteCollectionAction(pendingDeleteCollection.id);
      if (result.success) {
        toast.success(`Collection "${pendingDeleteCollection.name}" deleted`);
        if (selectedCollectionId === pendingDeleteCollection.id) setSelectedCollectionId(null);
        setPendingDeleteCollection(null);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setDeletingCollection(false);
    }
  }

  async function handleCreateCollection() {
    setCreatingCollection(true);
    try {
      const result = await createCollectionAction(newCollectionName);
      if (result.success) {
        toast.success(`Collection "${result.data.name}" created`);
        setCreateCollectionOpen(false);
        setNewCollectionName("");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setCreatingCollection(false);
    }
  }

  const collectionPrograms = selectedCollectionId
    ? programs.filter((p) => (p.collectionIds ?? []).includes(selectedCollectionId))
    : [];

  function openManageMembers() {
    if (!selectedCollectionId) return;
    setMemberSelection(new Set(collectionPrograms.map((p) => p.id)));
    setMemberSearch("");
    setManageMembersOpen(true);
  }

  async function handleSaveMembers() {
    if (!selectedCollectionId) return;
    setSavingMembers(true);
    try {
      const changed = programs.filter((p) => {
        const wasIn = (p.collectionIds ?? []).includes(selectedCollectionId);
        const isIn = memberSelection.has(p.id);
        return wasIn !== isIn;
      });
      const results = await Promise.all(
        changed.map((p) => {
          const current = p.collectionIds ?? [];
          const next = memberSelection.has(p.id)
            ? [...current, selectedCollectionId]
            : current.filter((id) => id !== selectedCollectionId);
          return setProgramCollectionsAction(p.id, next);
        })
      );
      const failed = results.filter((r) => !r.success);
      if (failed.length > 0) {
        toast.error(`Failed to update ${pluralize(failed.length, "program")}`);
      } else if (changed.length > 0) {
        toast.success(`Collection updated`);
      }
      setManageMembersOpen(false);
      router.refresh();
    } finally {
      setSavingMembers(false);
    }
  }

  function openAddToCollections(program: ProgramListItem) {
    setAddToCollectionsProgram(program);
    setAddToCollectionsSelection(new Set(program.collectionIds ?? []));
    setInlineCollectionName("");
  }

  async function handleSaveProgramCollections() {
    if (!addToCollectionsProgram) return;
    setSavingProgramCollections(true);
    try {
      const result = await setProgramCollectionsAction(
        addToCollectionsProgram.id,
        Array.from(addToCollectionsSelection)
      );
      if (result.success) {
        toast.success(`Updated collections for "${addToCollectionsProgram.name}"`);
        setAddToCollectionsProgram(null);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setSavingProgramCollections(false);
    }
  }

  async function handleCreateInlineCollection() {
    const name = inlineCollectionName.trim();
    if (!name) return;
    setCreatingInlineCollection(true);
    try {
      const result = await createCollectionAction(name);
      if (result.success) {
        setExtraCollections((prev) => [...prev, { id: result.data.id, name: result.data.name, programCount: 0 }]);
        setAddToCollectionsSelection((prev) => new Set(prev).add(result.data.id));
        setInlineCollectionName("");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setCreatingInlineCollection(false);
    }
  }

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange} className="gap-6">
      <PageHeader
        title="Programs"
        description="Build programs in your Library, then assign them to clients."
        primaryAction={
          <CreateProgramMenu
            onUseTemplate={() => handleTabChange("templates")}
            trigger={<Button />}
          >
            <Plus className="size-4" />
            Create program
          </CreateProgramMenu>
        }
        tabs={
          <TabsList variant="line">
            <TabsTrigger value="templates">
              <Library className="size-4" /> Library
            </TabsTrigger>
            <TabsTrigger value="programs">
              <Users className="size-4" /> Assigned
            </TabsTrigger>
          </TabsList>
        }
      />

      {/* ================= LIBRARY TAB ================= */}
      {activeTab === "templates" && (
        <div className="flex flex-col gap-4">
          <div className="-mx-4 flex scrollbar-none items-center gap-2 overflow-x-auto px-4 *:shrink-0 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
            <CollectionChip
              label="All programs"
              count={programs.filter((p) => p.status !== "ARCHIVED").length}
              selected={selectedCollectionId === null}
              onClick={() => setSelectedCollectionId(null)}
            />
            {sortedCollections.map((c) => (
              <CollectionChip
                key={c.id}
                label={c.name}
                count={c.programCount}
                selected={selectedCollectionId === c.id}
                onClick={() => handleSelectCollection(c.id)}
                onRename={() => openRenameCollection(c)}
                onDelete={() => setPendingDeleteCollection(c)}
              />
            ))}
            <Button variant="ghost" size="sm" onClick={() => setCreateCollectionOpen(true)}>
              <Plus className="size-4" />
              New collection
            </Button>
          </div>

          {selectedCollectionId && (
            <div className="flex items-center justify-between gap-2">
              <h2 className="min-w-0 text-heading break-words text-foreground">
                {allCollections.find((c) => c.id === selectedCollectionId)?.name} · {pluralize(collectionPrograms.length, "program")}
              </h2>
              <Button variant="outline" size="sm" onClick={openManageMembers}>
                <Plus className="size-4" />
                Add programs
              </Button>
            </div>
          )}

          <PageToolbar
            end={
              (search || activeFilterCount > 0 || chipFilter !== "all" || schedulingPill !== "all") && (
                <Button
                  variant="ghost"
                  className="h-10 sm:h-9"
                  onClick={() => {
                    setSearch("");
                    setChipFilter("all");
                    handleResetFilters();
                    handleSchedulingPillChange("all");
                  }}
                >
                  <X className="size-4" />
                  Clear
                </Button>
              )
            }
          >
            <div className="relative basis-full sm:max-w-sm sm:min-w-48 sm:flex-1 sm:basis-auto">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search programs..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-10 pl-9 sm:h-9"
              />
            </div>
            <div
              role="radiogroup"
              aria-label="Show"
              className="flex h-10 shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5 sm:h-9"
            >
              {VIEW_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={chipFilter === o.value}
                  onClick={() => setChipFilter(o.value)}
                  className={cn(
                    "inline-flex h-full items-center gap-1.5 rounded-md px-3 text-label transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                    chipFilter === o.value
                      ? "bg-surface text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {o.value === "favorites" && <Star className="size-3.5" aria-hidden />}
                  {o.label}
                </button>
              ))}
            </div>
            <Select value={librarySort} onValueChange={(v) => setLibrarySort((v as LibrarySort) ?? "recent")}>
              <SelectTrigger className="h-10 min-w-0 grow basis-[calc(62%-0.25rem)] sm:h-9 sm:grow-0 sm:basis-auto sm:w-56 sm:flex-none">
                <SelectValue>
                  {(value: string | null) => (
                    // Phones drop the "Sort:" prefix so the option itself fits.
                    <>
                      <ArrowUpDown className="size-3.5 shrink-0 text-muted-foreground sm:hidden" aria-hidden />
                      <span className="truncate">
                        <span className="max-sm:sr-only">Sort: </span>
                        {LIBRARY_SORT_OPTIONS.find((o) => o.value === value)?.label ?? "Recently updated"}
                      </span>
                    </>
                  )}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {LIBRARY_SORT_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              aria-pressed={filtersOpen}
              className="h-10 grow basis-[calc(38%-0.25rem)] sm:h-9 sm:grow-0 sm:basis-auto"
              onClick={() => setFiltersOpen((v) => !v)}
            >
              <SlidersHorizontal className="size-3.5" />
              Filters
              {activeFilterCount + (schedulingPill !== "all" ? 1 : 0) > 0 && (
                <StatusBadge
                  status="count"
                  role="brand"
                  dot={false}
                  size="sm"
                  label={String(activeFilterCount + (schedulingPill !== "all" ? 1 : 0))}
                />
              )}
            </Button>
          </PageToolbar>

          {schedulingPill === "resources" && !resourcesCalloutDismissed && (
            <ResourcesCallout onDismiss={() => setResourcesCalloutDismissed(true)} />
          )}

          {filtersOpen && (
            <ProgramFiltersPanel
              typeFilter={typeFilter}
              onTypeFilterChange={setTypeFilter}
              sportFilter={sportFilter}
              onToggleSport={makeToggleSet(setSportFilter)}
              bodyAreaFilter={bodyAreaFilter}
              onToggleBodyArea={makeToggleSet(setBodyAreaFilter)}
              goalFilter={goalFilter}
              onToggleGoal={makeToggleSet(setGoalFilter)}
              levelFilter={levelFilter}
              onToggleLevel={makeToggleSet(setLevelFilter)}
              durationFilter={durationFilter}
              onToggleDuration={makeToggleSet(setDurationFilter)}
              statusFilter={libraryStatusFilter}
              onToggleStatus={makeToggleSet(setLibraryStatusFilter)}
              schedulingPill={schedulingPill}
              onSchedulingPillChange={handleSchedulingPillChange}
              onReset={() => {
                handleResetFilters();
                handleSchedulingPillChange("all");
              }}
              onApply={() => setFiltersOpen(false)}
            />
          )}

          {filteredClinical.length === 0 && filteredGlobal.length === 0 ? (
            libraryNarrowed ? (
              <ProgramsEmptyState
                title="No programs match"
                description="Try a different search, or clear the filters to see your whole library."
                showCreateActions={false}
                onClearFilters={clearLibraryFilters}
              />
            ) : (
            <ProgramsEmptyState
              title={typeFilter === "global" ? "No global templates" : "Your library is empty"}
              description={
                typeFilter === "global"
                  ? "Your administrator hasn't added any global programs yet."
                  : "Build a program here, then assign it to a client when it's ready."
              }
              showCreateActions={typeFilter !== "global"}
            />
            )
          ) : (
            <div className="overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-border">
              <ul className="divide-y divide-border lg:hidden">
                {filteredClinical.map((program) => (
                  <LibraryProgramCard
                    key={program.id}
                    program={program}
                    updatableSet={updatableSet}
                    onDuplicate={handleDuplicate}
                    onArchive={handleArchive}
                    onRestore={handleRestore}
                    onRequestHardDelete={(id, name) => setPendingHardDelete({ id, name })}
                    onShareToUniversal={(id, name) => setPendingShare({ id, name })}
                    onToggleFavorite={handleToggleFavorite}
                    togglingFavoriteId={togglingFavoriteId}
                    onAddToCollection={openAddToCollections}
                    search={search}
                  />
                ))}
                {filteredGlobal.map((prog) => (
                  <GlobalProgramCard key={prog.id} program={prog} copying={copying} onCopy={handleCopyGlobal} />
                ))}
              </ul>
              <div className="hidden lg:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Program</TableHead>
                      <TableHead className="hidden sm:table-cell">Type</TableHead>
                      <TableHead className="hidden md:table-cell">Collection</TableHead>
                      <TableHead className="hidden lg:table-cell">Tags</TableHead>
                      <TableHead className="hidden sm:table-cell">Workouts</TableHead>
                      <TableHead className="hidden md:table-cell">Updated</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredClinical.map((program) => (
                      <LibraryProgramRow
                        key={program.id}
                        program={program}
                        updatableSet={updatableSet}
                        collectionsById={collectionsById}
                        onDuplicate={handleDuplicate}
                        onArchive={handleArchive}
                        onRestore={handleRestore}
                        onRequestHardDelete={(id, name) => setPendingHardDelete({ id, name })}
                        onShareToUniversal={(id, name) => setPendingShare({ id, name })}
                        onToggleFavorite={handleToggleFavorite}
                        togglingFavoriteId={togglingFavoriteId}
                        onAddToCollection={openAddToCollections}
                        search={search}
                      />
                    ))}
                    {filteredGlobal.map((prog) => (
                      <GlobalProgramRow
                        key={prog.id}
                        program={prog}
                        copying={copying}
                        onCopy={handleCopyGlobal}
                      />
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= ASSIGNED TAB ================= */}
      {activeTab === "programs" && (
        <div className="flex flex-col gap-4">
          {/* One status switcher with counts — replaces a row of stat cards plus
              a separate Status dropdown that did the same job. */}
          <div
            role="tablist"
            aria-label="Filter by status"
            className="-mx-4 flex scrollbar-none items-center gap-2 overflow-x-auto px-4 *:shrink-0 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
          >
            {([
              { value: "all", label: "All", count: assignedPrograms.length - assignedStatCounts.ARCHIVED },
              { value: "ACTIVE", label: "Active", count: assignedStatCounts.ACTIVE },
              { value: "STARTING_SOON", label: "Starting soon", count: assignedStatCounts.STARTING_SOON },
              { value: "ON_HOLD", label: "On hold", count: assignedStatCounts.ON_HOLD },
              { value: "COMPLETED", label: "Completed", count: assignedStatCounts.COMPLETED },
              { value: "ARCHIVED", label: "Archived", count: assignedStatCounts.ARCHIVED },
            ] as const).map((t) => {
              const active = assignedStatusFilter === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleAssignedStatusChange(t.value)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-foreground hover:bg-muted"
                  )}
                >
                  {t.label}
                  <span
                    className={cn(
                      "text-xs tabular-nums",
                      active ? "text-primary-foreground/80" : "text-muted-foreground"
                    )}
                  >
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>

          <PageToolbar
            end={
              <Button variant="outline" className="h-10 sm:h-9" onClick={handleExportAssigned}>
                <Download className="size-3.5" />
                Export
              </Button>
            }
          >
            <div className="relative basis-full sm:max-w-sm sm:min-w-48 sm:flex-1 sm:basis-auto">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search client or program..."
                value={assignedSearch}
                onChange={(e) => setAssignedSearch(e.target.value)}
                className="h-10 pl-9 sm:h-9"
              />
            </div>
            <SchedulingPillFilter value={schedulingPill} onChange={handleSchedulingPillChange} />
            <Select value={assignedSort} onValueChange={(v) => setAssignedSort((v as AssignedSort) ?? "updated_desc")}>
              <SelectTrigger className="h-10 min-w-0 grow basis-[calc(50%-0.25rem)] sm:h-9 sm:grow-0 sm:basis-auto sm:w-52 sm:flex-none">
                <SelectValue>
                  {(value: string | null) => (
                    // Phones drop the "Sort:" prefix so the option itself fits.
                    <>
                      <ArrowUpDown className="size-3.5 shrink-0 text-muted-foreground sm:hidden" aria-hidden />
                      <span className="truncate">
                        <span className="max-sm:sr-only">Sort: </span>
                        {SORT_OPTIONS.find((o) => o.value === value)?.label ?? "Recently updated"}
                      </span>
                    </>
                  )}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {SORT_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </PageToolbar>

          {schedulingPill === "resources" && !resourcesCalloutDismissed && (
            <ResourcesCallout onDismiss={() => setResourcesCalloutDismissed(true)} />
          )}

          {filteredAssigned.length === 0 ? (
            assignedPrograms.length > 0 && (!!assignedSearch || schedulingPill !== "all") ? (
              <ProgramsEmptyState
                title="No programs match"
                description="Try a different search, or clear the filters."
                showCreateActions={false}
                onClearFilters={() => {
                  setAssignedSearch("");
                  handleSchedulingPillChange("all");
                }}
              />
            ) : (
            <ProgramsEmptyState
              title={assignedStatusFilter === "ARCHIVED" ? "No archived client programs" : "No assigned programs"}
              description={
                assignedStatusFilter === "ARCHIVED"
                  ? "Client programs you archive show here, where you can restore them."
                  : "Assign a program from your Library to a client to see it here."
              }
              showCreateActions={assignedStatusFilter !== "ARCHIVED"}
              onUseTemplate={() => handleTabChange("templates")}
            />
            )
          ) : (
            <div className="overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-border">
              <ul className="divide-y divide-border lg:hidden">
                {filteredAssigned.map((program) => (
                  <AssignedProgramCard
                    key={program.id}
                    program={program}
                    progress={progressByProgramId[program.id]}
                    usage={usageByProgramId[program.id]}
                    onDuplicate={handleDuplicate}
                    onArchive={handleArchive}
                    onRestore={handleRestore}
                    onRequestHardDelete={(id, name) => setPendingHardDelete({ id, name, clientProgram: true })}
                  />
                ))}
              </ul>
              <div className="hidden lg:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Client</TableHead>
                      <TableHead>Program</TableHead>
                      <TableHead className="hidden md:table-cell">Type</TableHead>
                      <TableHead>Progress</TableHead>
                      <TableHead className="hidden sm:table-cell">Next workout</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="hidden lg:table-cell">Last updated</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredAssigned.map((program) => (
                      <AssignedProgramRow
                        key={program.id}
                        program={program}
                        progress={progressByProgramId[program.id]}
                        usage={usageByProgramId[program.id]}
                        onDuplicate={handleDuplicate}
                        onArchive={handleArchive}
                        onRestore={handleRestore}
                        onRequestHardDelete={(id, name) => setPendingHardDelete({ id, name, clientProgram: true })}
                      />
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!pendingShare}
        onOpenChange={(open) => !open && setPendingShare(null)}
        title={`Share "${pendingShare?.name ?? ""}" to Universal?`}
        description="A copy of this program will be added to the Universal library, where every trainer can see it and add it to their own library."
        confirmLabel="Share to Universal"
        pendingLabel="Sharing..."
        pending={sharing}
        onConfirm={handleConfirmShare}
      >
        <div className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2.5 text-sm text-warning-foreground">
          <Globe className="mt-0.5 size-4 shrink-0" />
          <p>
            <span className="font-semibold">Once shared, the Universal copy stays permanently.</span>{" "}
            Editing, archiving or deleting your own program won&apos;t change or remove it. Only a
            MIA administrator can remove it.
          </p>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={!!pendingHardDelete}
        onOpenChange={(open) => !open && setPendingHardDelete(null)}
        title={`Delete "${pendingHardDelete?.name ?? ""}" permanently?`}
        description="This permanently deletes the program and all of its workouts, scheduled and completed sessions, feedback, and voice memos. This cannot be undone."
        confirmLabel="Delete permanently"
        pendingLabel="Deleting..."
        pending={hardDeleting}
        variant="destructive"
        onConfirm={handleConfirmHardDelete}
      />

      <ConfirmDialog
        open={!!pendingArchive}
        onOpenChange={(open) => !open && setPendingArchive(null)}
        title={`Archive "${pendingArchive?.name ?? ""}"?`}
        description="The program moves to Archived and leaves the assign picker. Nothing is deleted — you can restore it from the Archived view at any time."
        confirmLabel="Archive"
        pendingLabel="Archiving..."
        pending={archiving}
        variant="destructive"
        onConfirm={handleConfirmArchive}
      />

      <Dialog open={createCollectionOpen} onOpenChange={setCreateCollectionOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create collection</DialogTitle>
            <DialogDescription>
              Group related programs together — a program can belong to more than one collection.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={newCollectionName}
            onChange={(e) => setNewCollectionName(e.target.value)}
            placeholder="e.g., Upper Body"
            onKeyDown={(e) => {
              if (e.key === "Enter" && newCollectionName.trim()) handleCreateCollection();
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateCollectionOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleCreateCollection}
              disabled={creatingCollection || !newCollectionName.trim()}
            >
              {creatingCollection ? "Creating..." : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!renamingCollection} onOpenChange={(open) => !open && setRenamingCollection(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename collection</DialogTitle>
          </DialogHeader>
          <Input
            value={renameCollectionValue}
            onChange={(e) => setRenameCollectionValue(e.target.value)}
            placeholder="e.g., Upper Body"
            onKeyDown={(e) => {
              if (e.key === "Enter" && renameCollectionValue.trim()) handleRenameCollection();
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenamingCollection(null)}>
              Cancel
            </Button>
            <Button
              onClick={handleRenameCollection}
              disabled={savingCollectionRename || !renameCollectionValue.trim()}
            >
              {savingCollectionRename ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!pendingDeleteCollection}
        onOpenChange={(open) => !open && setPendingDeleteCollection(null)}
        title={`Delete "${pendingDeleteCollection?.name ?? ""}"?`}
        description="This removes the collection. Programs in it are not deleted — they just lose this grouping. This cannot be undone."
        confirmLabel="Delete"
        pendingLabel="Deleting..."
        pending={deletingCollection}
        variant="destructive"
        onConfirm={handleDeleteCollection}
      />

      <Dialog open={manageMembersOpen} onOpenChange={setManageMembersOpen}>
        <DialogContent className="max-h-[85vh] flex flex-col sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              Add programs to &quot;{allCollections.find((c) => c.id === selectedCollectionId)?.name}&quot;
            </DialogTitle>
            <DialogDescription>
              Check any programs from your library that belong in this collection. A program can be in more than one.
            </DialogDescription>
          </DialogHeader>

          {programs.length > 0 && (
            <div className="relative shrink-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Search your library..."
                className="pl-9"
              />
            </div>
          )}

          <div className="flex-1 space-y-1 overflow-y-auto rounded-lg border border-border p-1.5">
            {programs.length === 0 && (
              <EmptyState size="compact" icon={Library} title="Your library is empty" description="Build a program first." />
            )}
            {programs.length > 0 &&
              programs.filter((p) => p.name.toLowerCase().includes(memberSearch.toLowerCase())).length === 0 && (
                <p className="py-10 text-center text-body text-muted-foreground">No programs match &quot;{memberSearch}&quot;.</p>
              )}
            {programs
              .filter((p) => p.name.toLowerCase().includes(memberSearch.toLowerCase()))
              .map((p) => {
                const id = `member-${p.id}`;
                return (
                  <div key={p.id} className="flex items-center gap-3 rounded-md px-2.5 py-2 hover:bg-muted">
                    <Checkbox
                      id={id}
                      checked={memberSelection.has(p.id)}
                      onCheckedChange={() =>
                        setMemberSelection((prev) => {
                          const next = new Set(prev);
                          if (next.has(p.id)) next.delete(p.id);
                          else next.add(p.id);
                          return next;
                        })
                      }
                    />
                    <Label htmlFor={id} className="flex flex-1 min-w-0 cursor-pointer items-center justify-between gap-3 font-normal">
                      <span className="truncate text-sm" title={p.name}>{p.name}</span>
                      <span className="flex shrink-0 items-center gap-2">
                        <StatusBadge status={p.status} size="sm" />
                        <WorkoutCount count={p._count.workouts} />
                      </span>
                    </Label>
                  </div>
                );
              })}
          </div>

          <DialogFooter className="items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              {pluralize(memberSelection.size, "program")} selected
            </p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setManageMembersOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleSaveMembers} disabled={savingMembers}>
                {savingMembers ? "Saving..." : "Save"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!addToCollectionsProgram} onOpenChange={(open) => !open && setAddToCollectionsProgram(null)}>
        <DialogContent className="max-h-[85vh] flex flex-col sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="truncate" title={addToCollectionsProgram?.name}>
              Add &quot;{addToCollectionsProgram?.name}&quot; to collections
            </DialogTitle>
            <DialogDescription>
              Check any collections this program belongs in. It can be in more than one, or none.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 space-y-1 overflow-y-auto">
            {allCollections.length === 0 && (
              <EmptyState size="compact" icon={Folder} title="No collections yet" />
            )}
            {allCollections.map((c) => {
              const id = `program-collection-${c.id}`;
              return (
                <div key={c.id} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted">
                  <Checkbox
                    id={id}
                    checked={addToCollectionsSelection.has(c.id)}
                    onCheckedChange={() =>
                      setAddToCollectionsSelection((prev) => {
                        const next = new Set(prev);
                        if (next.has(c.id)) next.delete(c.id);
                        else next.add(c.id);
                        return next;
                      })
                    }
                  />
                  <Label htmlFor={id} className="flex-1 cursor-pointer truncate text-sm font-normal">
                    {c.name}
                  </Label>
                </div>
              );
            })}
          </div>

          <div className="flex gap-2 border-t border-border pt-4">
            <Input
              value={inlineCollectionName}
              onChange={(e) => setInlineCollectionName(e.target.value)}
              placeholder="New collection name..."
              onKeyDown={(e) => {
                if (e.key === "Enter" && inlineCollectionName.trim()) handleCreateInlineCollection();
              }}
            />
            <Button
              type="button"
              variant="outline"
              className="shrink-0"
              disabled={creatingInlineCollection || !inlineCollectionName.trim()}
              onClick={handleCreateInlineCollection}
            >
              <FolderPlus className="size-4" />
              {creatingInlineCollection ? "Creating..." : "Create"}
            </Button>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setAddToCollectionsProgram(null)}>
              Cancel
            </Button>
            <Button onClick={handleSaveProgramCollections} disabled={savingProgramCollections}>
              {savingProgramCollections ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}
