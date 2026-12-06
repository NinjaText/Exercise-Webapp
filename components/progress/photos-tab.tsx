"use client";

import { useState } from "react";
import Image from "next/image";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Camera, ImageOff, Trash2 } from "lucide-react";
import { deleteProgressPhotoAction } from "@/actions/progress-actions";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { callAction } from "@/lib/utils/call-action";
import { formatDate, formatWith } from "@/lib/utils/dates";

interface ProgressPhoto {
  id: string;
  imageUrl: string;
  angle?: string | null;
  notes?: string | null;
  recordedAt: Date | string;
}

interface PhotosTabProps {
  photos: ProgressPhoto[];
  clientId: string;
  /** Only the client can delete their own photos (deleteProgressPhotoAction refuses staff). */
  canDelete?: boolean;
}

function groupByMonth(photos: ProgressPhoto[]): Map<string, ProgressPhoto[]> {
  const map = new Map<string, ProgressPhoto[]>();
  for (const photo of photos) {
    const key = formatWith(photo.recordedAt, "MMMM yyyy");
    const group = map.get(key) ?? [];
    group.push(photo);
    map.set(key, group);
  }
  return map;
}

export function PhotosTab({
  photos,
  clientId: _clientId,
  canDelete = false,
}: PhotosTabProps) {
  const [deleting, setDeleting] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [localPhotos, setLocalPhotos] = useState<ProgressPhoto[]>(photos);

  async function handleDelete() {
    const photoId = pendingDelete;
    setPendingDelete(null);
    if (!photoId) return;
    setDeleting(photoId);
    const result = await callAction(() => deleteProgressPhotoAction(photoId));
    if (result.success) {
      setLocalPhotos((prev) => prev.filter((p) => p.id !== photoId));
      toast.success("Photo deleted");
    } else {
      toast.error(result.error ?? "Couldn't delete the photo");
    }
    setDeleting(null);
  }

  if (localPhotos.length === 0) {
    return (
      <Card className="py-0">
        <EmptyState
          icon={Camera}
          title="No progress photos yet"
          description="Photos will appear here once the client uploads them."
        />
      </Card>
    );
  }

  const grouped = groupByMonth(localPhotos);

  return (
    <div className="space-y-8">
      {Array.from(grouped.entries()).map(([month, monthPhotos]) => (
        <div key={month}>
          <h3 className="mb-3 text-label text-muted-foreground">{month}</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4">
            {monthPhotos.map((photo) => (
              <div key={photo.id} className="group relative">
                <div className="relative aspect-square overflow-hidden rounded-xl border border-border/50 shadow-sm">
                  {photo.imageUrl ? (
                    <Image
                      src={photo.imageUrl}
                      alt={`Progress photo — ${photo.angle ?? "general"}`}
                      fill
                      className="object-cover rounded-xl transition-transform group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center bg-muted">
                      <ImageOff className="size-8 text-muted-foreground" />
                    </div>
                  )}

                  {/* Delete overlay */}
                  {/* Hover-revealed on mouse; always visible on touch, which has no hover. */}
                  {canDelete && (
                    <div className="absolute inset-0 flex items-start justify-end p-2 transition-opacity group-hover:opacity-100 pointer-fine:opacity-0">
                      <Button
                        size="icon"
                        variant="destructive"
                        className="size-9 shadow-md sm:size-7"
                        aria-label="Delete photo"
                        disabled={deleting === photo.id}
                        onClick={() => setPendingDelete(photo.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </div>

                {/* Meta below the image */}
                <div className="mt-1.5 space-y-0.5 px-0.5">
                  <p className="text-caption">{formatDate(photo.recordedAt)}</p>
                  {photo.angle && (
                    <Badge
                      variant="outline"
                      className="border-brand-border bg-brand-soft text-caption text-brand-foreground"
                    >
                      {photo.angle}
                    </Badge>
                  )}
                  {photo.notes && (
                    <p className="text-caption line-clamp-2">{photo.notes}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title="Delete this photo?"
        description="The photo is removed from this client's progress history. This cannot be undone."
        confirmLabel="Delete photo"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </div>
  );
}
