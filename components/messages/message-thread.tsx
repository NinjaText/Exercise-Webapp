"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  sendMessageAction,
  markMessagesReadAction,
  editMessageAction,
  deleteMessageAction,
} from "@/actions/message-actions";
import { formatRelativeTime } from "@/lib/utils/formatting";
import { toast } from "sonner";
import { Send, Loader2, Check, CheckCheck, Mic, MoreVertical, Pencil, Trash2, Dumbbell, ArrowLeft } from "lucide-react";
import type {
  ThreadItem,
  ThreadMessage,
  ThreadVoiceNoteItem,
} from "@/lib/types/thread-item";
import { getPusherClient } from "@/lib/pusher-client";
import { threadChannel } from "@/lib/pusher-channels";
import { VoiceMessageRecorder } from "./voice-message-recorder";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Message = ThreadMessage;

/** Fields a realtime edit/delete event can change on an already-rendered message. */
type MessagePatch = Pick<Message, "content" | "editedAt" | "deletedAt">;

/** Segmented filter above the thread — purely local view state, no URL param. */
type ItemFilter = "all" | "messages" | "voice_notes";

const ITEM_FILTERS: { key: ItemFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "messages", label: "Messages" },
  { key: "voice_notes", label: "Voice Notes" },
];

interface MessageThreadProps {
  /** Chat messages and workout voice notes, already interleaved by createdAt. */
  items: ThreadItem[];
  currentUserId: string;
  recipientId: string;
  recipientName: string;
  /** Renders a "Message" / "Note (internal)" composer switch — trainer-only. */
  allowInternalNotes?: boolean;
  /** Extra content rendered on the right side of the thread header. */
  headerRight?: React.ReactNode;
  /**
   * Below md the thread fills the screen on its own, so its header carries the
   * back-to-inbox arrow instead of a separate page header.
   */
  backHref?: string;
}

export function MessageThread({
  items: initialItems,
  currentUserId,
  recipientId,
  recipientName,
  allowInternalNotes = false,
  headerRight,
  backHref,
}: MessageThreadProps) {
  const [items, setItems] = useState<ThreadItem[]>(initialItems);
  const [filter, setFilter] = useState<ItemFilter>("all");
  const [content, setContent] = useState("");
  const [sending, setSending] = useState(false);
  const [recipientTyping, setRecipientTyping] = useState(false);
  const [showRecorder, setShowRecorder] = useState(false);
  const [composeMode, setComposeMode] = useState<"message" | "note">("message");

  const scrollRef = useRef<HTMLDivElement>(null);
  // First scroll is a jump: a smooth scroll started during mount is cut short
  // by the page transition and lands mid-thread with the last bubble clipped.
  const hasScrolledRef = useRef(false);
  const typingClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visibleItems = useMemo(() => {
    if (filter === "all") return items;
    const wanted = filter === "messages" ? "message" : "voice_note";
    return items.filter((item) => item.kind === wanted);
  }, [items, filter]);

  const hasVoiceNotes = useMemo(
    () => items.some((item) => item.kind === "voice_note"),
    [items],
  );

  useEffect(() => {
    const anchor = scrollRef.current;
    if (!anchor) return;
    const behavior: ScrollBehavior = hasScrolledRef.current ? "smooth" : "instant";
    hasScrolledRef.current = true;
    // Scroll the thread's own viewport rather than scrollIntoView, which also
    // nudges every scrollable ancestor (the page) and can leave the list
    // offset inside its container.
    const viewport = anchor.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (viewport) viewport.scrollTo({ top: viewport.scrollHeight, behavior });
    else anchor.scrollIntoView({ behavior });
  }, [visibleItems.length, recipientTyping]);

  /** Applies a realtime patch to one message item, leaving voice notes untouched. */
  const patchMessage = useCallback((id: string, patch: Partial<MessagePatch>) => {
    setItems((prev) =>
      prev.map((item) =>
        item.kind === "message" && item.id === id ? { ...item, ...patch } : item,
      ),
    );
  }, []);

  const appendMessage = useCallback((message: Message) => {
    setItems((prev) =>
      prev.some((item) => item.kind === "message" && item.id === message.id)
        ? prev
        : [...prev, { kind: "message" as const, ...message }],
    );
  }, []);

  useEffect(() => {
    const pusher = getPusherClient();
    const channel = pusher.subscribe(threadChannel(currentUserId, recipientId));

    channel.bind(
      "new-message",
      (data: Omit<Message, "createdAt"> & { createdAt: string }) => {
        const msg: Message = { ...data, createdAt: new Date(data.createdAt) };
        appendMessage(msg);
        setRecipientTyping(false);
        if (typingClearRef.current) clearTimeout(typingClearRef.current);

        // Immediately mark as read — user is actively viewing this thread
        if (msg.senderId === recipientId) {
          markMessagesReadAction(recipientId).catch(() => {});
        }
      },
    );

    channel.bind(
      "message-updated",
      (data: { id: string; content: string; editedAt: string | null; deletedAt: string | null }) => {
        patchMessage(data.id, {
          content: data.content,
          editedAt: data.editedAt ? new Date(data.editedAt) : null,
          deletedAt: data.deletedAt ? new Date(data.deletedAt) : null,
        });
      },
    );

    channel.bind("messages-read", (data: { readByUserId: string }) => {
      if (data.readByUserId !== recipientId) return;
      const now = new Date();
      setItems((prev) =>
        prev.map((item) =>
          item.kind === "message" && item.senderId === currentUserId && !item.isRead
            ? { ...item, isRead: true, readAt: now }
            : item,
        ),
      );
    });

    channel.bind("client-typing", (data: { userId: string }) => {
      if (data.userId !== recipientId) return;
      setRecipientTyping(true);
      if (typingClearRef.current) clearTimeout(typingClearRef.current);
      typingClearRef.current = setTimeout(() => setRecipientTyping(false), 2000);
    });

    return () => {
      if (typingClearRef.current) clearTimeout(typingClearRef.current);
      if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
      pusher.unsubscribe(threadChannel(currentUserId, recipientId));
    };
  }, [currentUserId, recipientId, appendMessage, patchMessage]);

  const triggerTyping = useCallback(() => {
    if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
    typingDebounceRef.current = setTimeout(() => {
      const ch = getPusherClient().channel(threadChannel(currentUserId, recipientId));
      ch?.trigger("client-typing", { userId: currentUserId });
    }, 300);
  }, [currentUserId, recipientId]);

  async function handleSend() {
    if (!content.trim()) return;
    const isInternal = allowInternalNotes && composeMode === "note";
    setSending(true);
    const result = await sendMessageAction({ recipientId, content: content.trim(), isInternal });
    setSending(false);
    if (result.success) {
      setContent("");
      // Internal notes are never broadcast over the shared thread channel
      // (the client is subscribed to it), so append it here instead of
      // waiting for a Pusher echo that will never arrive.
      if (isInternal) {
        appendMessage(result.data);
      }
    } else {
      toast.error(result.error);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  const recipientInitials = recipientName
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className={cn("flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-2.5", backHref && "pl-1.5 md:pl-4")}>
        <div className="flex min-w-0 items-center gap-3">
          {backHref && (
            <Link
              href={backHref}
              scroll={false}
              aria-label="Back to inbox"
              className="-mr-1 inline-flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:hidden"
            >
              <ArrowLeft className="size-5" />
            </Link>
          )}
          <Avatar className="size-8 shrink-0">
            <AvatarFallback className="bg-surface-muted text-caption font-medium text-foreground">
              {recipientInitials}
            </AvatarFallback>
          </Avatar>
          <h2 className="min-w-0 truncate text-heading text-foreground">{recipientName}</h2>
        </div>
        {headerRight}
      </div>

      {/* Filter: chat messages vs. voice notes left against a workout.
          Only offered once the thread actually contains both kinds. */}
      {hasVoiceNotes && (
        <div className="flex shrink-0 gap-1 border-b border-border px-4 py-2" role="group" aria-label="Filter thread">
          {ITEM_FILTERS.map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => setFilter(option.key)}
              aria-pressed={filter === option.key}
              className={cn(
                "h-9 rounded-md px-3 text-caption font-medium outline-none transition-colors sm:h-7 sm:px-2.5 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                filter === option.key
                  ? "bg-brand-soft text-brand-foreground"
                  : "text-muted-foreground hover:bg-surface-muted hover:text-foreground"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}

      {/* Messages */}
      <ScrollArea className="min-h-0 flex-1 bg-canvas/40">
        <div className="flex flex-col gap-4 p-4 sm:px-6">
          {visibleItems.length === 0 && (
            <p className="py-8 text-center text-body text-muted-foreground">
              Nothing to show for this filter.
            </p>
          )}

          {visibleItems.map((item) =>
            item.kind === "voice_note" ? (
              <VoiceNoteBubble
                key={`voice-${item.id}`}
                item={item}
                isOwn={item.authorId === currentUserId}
              />
            ) : (
              <MessageBubble
                key={item.id}
                message={item}
                isOwn={item.senderId === currentUserId}
                onPatch={patchMessage}
              />
            ),
          )}

          {/* Typing indicator */}
          {recipientTyping && (
            <div className="flex items-center gap-3">
              <Avatar className="h-8 w-8 flex-shrink-0">
                <AvatarFallback className="bg-muted text-xs">{recipientInitials}</AvatarFallback>
              </Avatar>
              <div className="inline-flex items-center gap-1 rounded-2xl bg-muted px-4 py-3">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/60 [animation-delay:0ms]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/60 [animation-delay:150ms]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/60 [animation-delay:300ms]" />
              </div>
            </div>
          )}

          <div ref={scrollRef} />
        </div>
      </ScrollArea>

      {/* Composer: one bordered field holding the textarea and its actions,
          so the input, mode switch and send read as a single control. */}
      <div className="shrink-0 border-t border-border bg-surface p-3 sm:p-4">
        {showRecorder ? (
          <VoiceMessageRecorder
            recipientId={recipientId}
            onSent={() => setShowRecorder(false)}
            onCancel={() => setShowRecorder(false)}
          />
        ) : (
          <div
            data-slot="message-composer"
            className={cn(
              "flex flex-col rounded-xl border bg-surface shadow-xs transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 motion-reduce:transition-none",
              composeMode === "note" ? "border-warning-border bg-warning-soft" : "border-input hover:border-border-strong"
            )}
          >
            <Textarea
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                triggerTyping();
              }}
              onKeyDown={handleKeyDown}
              placeholder={composeMode === "note" ? "Write a note only you can see..." : "Type a message..."}
              aria-label={composeMode === "note" ? "Internal note" : "Message"}
              rows={1}
              className="max-h-40 min-h-11 resize-none border-0 bg-transparent px-3 pt-2.5 pb-1 shadow-none hover:border-0 focus-visible:ring-0 disabled:bg-transparent"
            />
            <div className="flex items-center justify-between gap-2 px-2 pb-2">
              {allowInternalNotes ? (
                <div role="group" aria-label="Compose mode" className="flex gap-1">
                  {(["message", "note"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setComposeMode(mode)}
                      aria-pressed={composeMode === mode}
                      className={cn(
                        "h-9 rounded-md px-3 text-caption font-medium outline-none transition-colors sm:h-7 sm:px-2.5 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                        composeMode === mode
                          ? mode === "note"
                            ? "bg-warning-soft text-warning-foreground ring-1 ring-warning-border"
                            : "bg-brand-soft text-brand-foreground"
                          : "text-muted-foreground hover:bg-surface-muted hover:text-foreground"
                      )}
                    >
                      {mode === "message" ? "Message" : "Note (internal)"}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="hidden px-1 text-caption sm:inline">Enter to send · Shift+Enter for a new line</span>
              )}
              <div className="ml-auto flex items-center gap-1.5">
                {composeMode === "message" && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="size-11 sm:size-8"
                    onClick={() => setShowRecorder(true)}
                    aria-label="Record a voice note"
                  >
                    <Mic />
                  </Button>
                )}
                <Button
                  onClick={handleSend}
                  disabled={sending || !content.trim()}
                  size="icon-sm"
                  className="size-11 sm:size-8"
                  aria-label={composeMode === "note" ? "Save note" : "Send message"}
                >
                  {sending ? <Loader2 className="animate-spin" /> : <Send />}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * A `VoiceMemo` recorded against a workout. Visually mirrors the in-thread
 * voice-message bubble so the thread reads consistently, but is labelled and
 * deep-linked to the session it belongs to — these are workout notes, not chat.
 */
function VoiceNoteBubble({ item, isOwn }: { item: ThreadVoiceNoteItem; isOwn: boolean }) {
  const initials = item.author
    ? `${item.author.firstName[0] ?? ""}${item.author.lastName[0] ?? ""}`
    : "?";

  return (
    <div className={`flex gap-3 ${isOwn ? "flex-row-reverse" : ""}`}>
      <Avatar className="h-8 w-8 flex-shrink-0">
        <AvatarImage src={item.author?.imageUrl || undefined} />
        <AvatarFallback className="text-xs">{initials}</AvatarFallback>
      </Avatar>

      <div className={`min-w-0 max-w-[78%] sm:max-w-[70%] ${isOwn ? "text-right" : ""}`}>
        <div
          className={`inline-block rounded-lg px-3 py-2 text-left ${
            isOwn ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
          }`}
        >
          <p
            className={`mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide ${
              isOwn ? "text-primary-foreground/80" : "text-muted-foreground"
            }`}
          >
            <Dumbbell className="h-3 w-3 shrink-0" />
            Session Voice Note
          </p>
          <p className={`mb-1.5 text-xs ${isOwn ? "text-primary-foreground/90" : "text-muted-foreground"}`}>
            {item.workoutName}
          </p>
          <div className="flex items-center gap-2">
            <Mic className={`h-3.5 w-3.5 shrink-0 ${isOwn ? "text-primary-foreground" : "text-muted-foreground"}`} />
            <audio src={item.audioUrl} controls className="h-8 min-w-0 max-w-[220px]" />
          </div>
          {item.sessionId && (
            <Link
              href={`/sessions/${item.sessionId}`}
              className={`mt-1.5 inline-block text-xs font-medium underline underline-offset-2 ${
                isOwn ? "text-primary-foreground/90 hover:text-primary-foreground" : "text-primary hover:text-primary/80"
              }`}
            >
              View workout
            </Link>
          )}
        </div>

        <div
          className={`mt-1 flex items-center gap-1 text-caption ${
            isOwn ? "justify-end" : ""
          }`}
        >
          <span>{formatRelativeTime(item.createdAt)}</span>
          {isOwn && <ReadIndicator isRead={item.isRead} />}
        </div>
      </div>
    </div>
  );
}

function MessageBubble({
  message,
  isOwn,
  onPatch,
}: {
  message: Message;
  isOwn: boolean;
  onPatch: (id: string, patch: Partial<MessagePatch>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const isDeleted = !!message.deletedAt;
  const isVoice = !!message.audioUrl;
  // Voice notes have no editable text; deleted messages lose all affordances.
  const canEdit = isOwn && !isDeleted && !isVoice;
  const canDelete = isOwn && !isDeleted;
  const hasQuote = !!message.replyToExerciseName && !!message.replyToNoteExcerpt;
  const hasContext = !hasQuote && !!message.contextTitle;

  function startEditing() {
    setDraft(message.content);
    setEditing(true);
  }

  async function handleSave() {
    const next = draft.trim();
    if (!next) {
      toast.error("Message cannot be empty");
      return;
    }
    if (next === message.content) {
      setEditing(false);
      return;
    }

    setSaving(true);
    const result = await editMessageAction(message.id, next);
    setSaving(false);

    if (result.success) {
      onPatch(message.id, { content: next, editedAt: result.data.editedAt ?? new Date() });
      setEditing(false);
    } else {
      toast.error(result.error);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    const result = await deleteMessageAction(message.id);
    setDeleting(false);
    setConfirmingDelete(false);

    if (result.success) {
      onPatch(message.id, { content: "", deletedAt: result.data.deletedAt ?? new Date() });
    } else {
      toast.error(result.error);
    }
  }

  function handleEditKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSave();
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setEditing(false);
    }
  }

  return (
    <div className={`group flex gap-3 ${isOwn ? "flex-row-reverse" : ""}`}>
      <Avatar className="h-8 w-8 flex-shrink-0">
        <AvatarImage src={message.sender.imageUrl || undefined} />
        <AvatarFallback className="text-xs">
          {message.sender.firstName[0]}
          {message.sender.lastName[0]}
        </AvatarFallback>
      </Avatar>

      <div className={`min-w-0 max-w-[78%] sm:max-w-[70%] ${isOwn ? "text-right" : ""}`}>
        {/* Quoted client note this message is replying to */}
        {hasQuote && !isDeleted && (
          <div className="mb-1 rounded border-l-2 border-primary/40 bg-muted/40 px-2 py-1 text-left text-xs">
            <p className="font-semibold text-muted-foreground">
              {message.replyToExerciseName}
            </p>
            <p className="italic text-muted-foreground/80">{message.replyToNoteExcerpt}</p>
          </div>
        )}

        {/* Shared reflection / follow-along check-in this message came from */}
        {hasContext && !isDeleted && (
          <div className="mb-1 rounded border-l-2 border-primary/40 bg-muted/40 px-2 py-1 text-left text-xs">
            <p className="font-semibold text-muted-foreground">{message.contextTitle}</p>
            {message.contextExcerpt && (
              <p className="italic text-muted-foreground/80">{message.contextExcerpt}</p>
            )}
          </div>
        )}

        {isDeleted ? (
          <div className="inline-block rounded-2xl px-3.5 py-2 text-body italic text-muted-foreground ring-1 ring-border">
            This message was deleted
          </div>
        ) : editing ? (
          <div className="space-y-2 text-left">
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleEditKeyDown}
              rows={2}
              autoFocus
              className="min-h-[3rem] resize-none"
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setEditing(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button size="sm" onClick={handleSave} disabled={saving || !draft.trim()}>
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}
              </Button>
            </div>
          </div>
        ) : isVoice ? (
          <div
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 ${
              isOwn ? "bg-primary" : "bg-muted"
            }`}
          >
            <Mic
              className={`h-3.5 w-3.5 shrink-0 ${isOwn ? "text-primary-foreground" : "text-muted-foreground"}`}
            />
            <audio src={message.audioUrl ?? undefined} controls className="h-8 max-w-[220px]" />
          </div>
        ) : (
          <div>
            {message.isInternal && (
              <p className={`mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-warning-foreground ${isOwn ? "text-right" : ""}`}>
                Internal note
              </p>
            )}
            <div
              className={`inline-block whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-left text-body ${
                message.isInternal
                  ? "bg-warning-soft text-warning-foreground ring-1 ring-warning-border"
                  : isOwn
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface text-foreground ring-1 ring-border"
              }`}
            >
              {message.content}
            </div>
          </div>
        )}

        <div
          className={`mt-1 flex items-center gap-1 text-caption ${
            isOwn ? "justify-end" : ""
          }`}
        >
          <span>{formatRelativeTime(message.createdAt)}</span>
          {message.editedAt && !isDeleted && <span>(edited)</span>}
          {message.sentByAdminName && <span>sent by {message.sentByAdminName}</span>}
          {isOwn && <ReadIndicator isRead={!!message.isRead} readAt={message.readAt} />}
        </div>
      </div>

      {(canEdit || canDelete) && !editing && (
        <>
          <DropdownMenu>
            {/* base-ui triggers do not support asChild — the icon is passed as children. */}
            <DropdownMenuTrigger
              className="-mx-2 inline-flex size-10 shrink-0 items-center justify-center self-start rounded-md text-muted-foreground outline-none transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 sm:mx-0 sm:mt-1 sm:size-6 pointer-fine:opacity-0"
              aria-label="Message actions"
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align={isOwn ? "start" : "end"}>
              {canEdit && (
                <DropdownMenuItem onClick={startEditing}>
                  <Pencil className="mr-1.5 h-3.5 w-3.5" />
                  Edit
                </DropdownMenuItem>
              )}
              {canDelete && (
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => setConfirmingDelete(true)}
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Rendered as a sibling rather than nested in the menu so closing the
              dropdown does not unmount the confirmation. */}
          <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete message?</AlertDialogTitle>
                <AlertDialogDescription>
                  This message will be replaced with &ldquo;This message was deleted&rdquo; for
                  both you and the recipient. This cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleDelete}
                  variant="destructive"
                  disabled={deleting}
                >
                  {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Delete"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  );
}

function ReadIndicator({ isRead, readAt }: { isRead: boolean; readAt?: Date | string | null }) {
  if (!isRead) {
    return <Check className="h-3.5 w-3.5" aria-label="Sent" />;
  }

  const readLabel = readAt
    ? `Read ${new Date(readAt).toLocaleString()}`
    : "Read";

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={<span className="inline-flex items-center" aria-label={readLabel} />}
        >
          <CheckCheck className="h-3.5 w-3.5 text-info" />
        </TooltipTrigger>
        <TooltipContent>{readLabel}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
