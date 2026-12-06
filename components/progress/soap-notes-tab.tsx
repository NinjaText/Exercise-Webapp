"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ClipboardList, Edit2, Plus, Trash2 } from "lucide-react";
import { ClinicalNoteForm } from "@/components/progress/clinical-note-form";
import { deleteClinicalNoteAction } from "@/actions/clinical-note-actions";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { callAction } from "@/lib/utils/call-action";
import { formatDate, formatDateTime } from "@/lib/utils/dates";

interface ClinicalNote {
  id: string;
  appointmentDate: Date | string;
  createdAt: Date | string;
  subjective?: string | null;
  objective?: string | null;
  assessment?: string | null;
  plan?: string | null;
  privateNotes?: string | null;
}

interface SoapNotesTabProps {
  notes: ClinicalNote[];
  clientId: string;
}

const SECTION_STYLES = {
  subjective: "border border-border rounded-md px-4 py-3 bg-muted/20",
  objective: "border border-border rounded-md px-4 py-3 bg-muted/20",
  assessment: "border border-border rounded-md px-4 py-3 bg-muted/20",
  plan: "border border-border rounded-md px-4 py-3 bg-muted/20",
  private: "border border-border rounded-md px-4 py-3 bg-muted/20",
} as const;

function NoteCard({
  note,
  onEdit,
  onDelete,
}: {
  note: ClinicalNote;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const hasSections =
    note.subjective || note.objective || note.assessment || note.plan;

  return (
    <div className="rounded-xl border-0 shadow-sm ring-1 ring-border/50 bg-card p-4 sm:p-5 space-y-3">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-label font-semibold text-foreground">
            Appointment: {formatDate(note.appointmentDate)}
          </p>
          <p className="mt-0.5 text-caption">Recorded {formatDateTime(note.createdAt)}</p>
        </div>
        <div className="flex gap-1.5 shrink-0">
          <Button
            size="icon"
            variant="ghost"
            className="size-9 sm:size-7"
            aria-label="Edit note"
            onClick={onEdit}
          >
            <Edit2 className="size-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="size-9 text-destructive hover:text-destructive sm:size-7"
            aria-label="Delete note"
            onClick={onDelete}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* SOAP sections */}
      {hasSections ? (
        <div className="space-y-2">
          {note.subjective && (
            <div className={SECTION_STYLES.subjective}>
              <Badge variant="outline" className="mb-1.5 text-caption">
                S — Subjective
              </Badge>
              <p className="whitespace-pre-wrap text-body">{note.subjective}</p>
            </div>
          )}
          {note.objective && (
            <div className={SECTION_STYLES.objective}>
              <Badge variant="outline" className="mb-1.5 text-caption">
                O — Objective
              </Badge>
              <p className="whitespace-pre-wrap text-body">{note.objective}</p>
            </div>
          )}
          {note.assessment && (
            <div className={SECTION_STYLES.assessment}>
              <Badge variant="outline" className="mb-1.5 text-caption">
                A — Assessment
              </Badge>
              <p className="whitespace-pre-wrap text-body">{note.assessment}</p>
            </div>
          )}
          {note.plan && (
            <div className={SECTION_STYLES.plan}>
              <Badge variant="outline" className="mb-1.5 text-caption">
                P — Plan
              </Badge>
              <p className="whitespace-pre-wrap text-body">{note.plan}</p>
            </div>
          )}
          {note.privateNotes && (
            <div className={SECTION_STYLES.private}>
              <Badge variant="outline" className="mb-1.5 text-caption">
                Private notes
              </Badge>
              <p className="whitespace-pre-wrap text-body text-muted-foreground">
                {note.privateNotes}
              </p>
            </div>
          )}
        </div>
      ) : (
        <p className="text-body text-muted-foreground italic">No content recorded.</p>
      )}
    </div>
  );
}

export function SoapNotesTab({ notes: initialNotes, clientId }: SoapNotesTabProps) {
  const [notes, setNotes] = useState<ClinicalNote[]>(initialNotes);
  const [showNewForm, setShowNewForm] = useState(false);
  const [editingNote, setEditingNote] = useState<ClinicalNote | null>(null);
  const [deletingNoteId, setDeletingNoteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  async function handleDeleteConfirm() {
    if (!deletingNoteId || isDeleting) return;
    const noteId = deletingNoteId;
    setIsDeleting(true);
    const result = await callAction(() => deleteClinicalNoteAction(noteId, clientId));
    if (result.success) {
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
      toast.success("Note deleted");
    } else {
      toast.error(result.error ?? "Couldn't delete the note");
    }
    setDeletingNoteId(null);
    setIsDeleting(false);
  }

  return (
    <div className="space-y-5">
      {/* Top action bar */}
      <div className="flex justify-end">
        <Button
          size="sm"
          onClick={() => {
            setEditingNote(null);
            setShowNewForm(true);
          }}
        >
          <Plus className="mr-1.5 size-4" />
          New note
        </Button>
      </div>

      {/* Inline new note form */}
      {showNewForm && !editingNote && (
        <div className="rounded-xl border-0 shadow-sm ring-1 ring-border/50 bg-card p-4 sm:p-5">
          <h3 className="mb-4 text-heading text-foreground">New SOAP note</h3>
          <ClinicalNoteForm
            clientId={clientId}
            onSuccess={() => setShowNewForm(false)}
            onCancel={() => setShowNewForm(false)}
          />
        </div>
      )}

      {/* Edit form */}
      {editingNote && (
        <div className="rounded-xl border-0 shadow-sm ring-1 ring-border/50 bg-card p-4 sm:p-5">
          <h3 className="mb-4 text-heading text-foreground">Edit SOAP note</h3>
          <ClinicalNoteForm
            clientId={clientId}
            existingNote={editingNote}
            onSuccess={() => setEditingNote(null)}
            onCancel={() => setEditingNote(null)}
          />
        </div>
      )}

      {/* Notes list */}
      {notes.length === 0 && !showNewForm ? (
        <Card className="py-0">
          <EmptyState
            icon={ClipboardList}
            title="No SOAP notes yet"
            description="Select New note above to document your first session note."
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {notes.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              onEdit={() => {
                setShowNewForm(false);
                setEditingNote(note);
              }}
              onDelete={() => setDeletingNoteId(note.id)}
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingNoteId)}
        onOpenChange={(open) => !open && !isDeleting && setDeletingNoteId(null)}
        title="Delete SOAP note?"
        description="The clinical note will be permanently removed from the client record. This cannot be undone."
        confirmLabel={isDeleting ? "Deleting…" : "Delete note"}
        variant="destructive"
        onConfirm={handleDeleteConfirm}
      />
    </div>
  );
}
