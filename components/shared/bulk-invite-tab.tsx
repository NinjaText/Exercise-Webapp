"use client";

import { useRef, useState, useCallback } from "react";
import Papa from "papaparse";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  UploadCloud,
  FileSpreadsheet,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Download,
  X,
  Mail,
  ClipboardPaste,
} from "lucide-react";
import { validateCsvInviteRows, parseEmailList, type CsvRowError } from "@/lib/validators/csv-invite";
import type { InviteEmailResult } from "@/actions/bulk-invite-action";
import { DataList, type Column } from "@/components/shared/data-list";
import { StatusBadge } from "@/components/shared/status-badge";
import { pluralize } from "@/lib/utils/formatting";

const ERROR_COLUMNS: Column<CsvRowError>[] = [
  {
    key: "row",
    header: "Row",
    className: "w-20",
    render: (err) => <span className="font-mono text-caption">{err.row}</span>,
  },
  { key: "message", header: "Error", render: (err) => <span className="text-foreground">{err.message}</span> },
];

const RESULT_COLUMNS: Column<InviteEmailResult>[] = [
  { key: "email", header: "Email", render: (r) => <span className="break-all text-foreground">{r.email}</span> },
  {
    key: "status",
    header: "Status",
    render: (r) =>
      r.success ? (
        <StatusBadge status="SENT" label="Sent" role="success" size="sm" />
      ) : (
        <span title={r.error}>
          <StatusBadge status="FAILED" label="Failed" role="danger" size="sm" />
        </span>
      ),
  },
];

type TabState = "idle" | "errors" | "preview" | "sending" | "results";
type Source = "csv" | "paste";

interface Props {
  onInvite: (emails: string[]) => Promise<InviteEmailResult[]>;
  onDone?: () => void;
}

export function BulkInviteTab({ onInvite, onDone }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<Source>("csv");
  const [state, setState] = useState<TabState>("idle");
  const [fileName, setFileName] = useState("");
  const [pastedText, setPastedText] = useState("");
  const [errors, setErrors] = useState<CsvRowError[]>([]);
  const [validEmails, setValidEmails] = useState<string[]>([]);
  const [results, setResults] = useState<InviteEmailResult[]>([]);
  /** Inline problem with the uploaded file or pasted text (UI standard 2). */
  const [inputError, setInputError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setState("idle");
    setFileName("");
    setPastedText("");
    setErrors([]);
    setValidEmails([]);
    setResults([]);
    setInputError(null);
    if (inputRef.current) inputRef.current.value = "";
  }, []);

  const handleFile = useCallback((file: File) => {
    if (!file.name.endsWith(".csv")) {
      setInputError("Upload a .csv file");
      return;
    }
    setInputError(null);
    setFileName(file.name);

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      const parsed = Papa.parse<Record<string, string>>(text, {
        header: true,
        skipEmptyLines: true,
        transformHeader: (h) => h.trim().toLowerCase(),
        transform: (v) => v.trim(),
      });

      if (parsed.data.length === 0) {
        setInputError("Add at least one email row to the CSV");
        return;
      }

      const result = validateCsvInviteRows(parsed.data);

      if (result.errors.length > 0) {
        setErrors(result.errors);
        setValidEmails([]);
        setState("errors");
      } else {
        setErrors([]);
        setValidEmails(result.valid);
        setState("preview");
      }
    };
    reader.readAsText(file);
  }, []);

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  const handleParsePasted = useCallback(() => {
    const result = parseEmailList(pastedText);

    if (result.valid.length === 0 && result.errors.length === 0) {
      setInputError("Paste at least one email address");
      document.getElementById("bulk-invite-paste")?.focus();
      return;
    }

    if (result.errors.length > 0) {
      setErrors(result.errors);
      setValidEmails([]);
      setState("errors");
    } else {
      setErrors([]);
      setValidEmails(result.valid);
      setState("preview");
    }
  }, [pastedText]);

  const handleSend = useCallback(async () => {
    setState("sending");
    try {
      const inviteResults = await onInvite(validEmails);
      setResults(inviteResults);
      setState("results");
      const succeeded = inviteResults.filter((r) => r.success).length;
      if (succeeded > 0) {
        toast.success(`${pluralize(succeeded, "invitation")} sent`);
      }
    } catch {
      toast.error("Something went wrong. Try again");
      setState("preview");
    }
  }, [validEmails, onInvite]);

  return (
    <div className="space-y-4">
      {state === "idle" && (
        <div className="inline-flex w-fit gap-1 rounded-lg bg-muted p-[3px]">
          <button
            type="button"
            onClick={() => setSource("csv")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium sm:py-1 transition-colors ${
              source === "csv" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
            }`}
          >
            Upload CSV
          </button>
          <button
            type="button"
            onClick={() => setSource("paste")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium sm:py-1 transition-colors ${
              source === "paste" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
            }`}
          >
            Paste emails
          </button>
        </div>
      )}

      {/* Template download */}
      {state === "idle" && source === "csv" && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">
              Download the CSV template
            </p>
            <p className="text-xs text-muted-foreground">
              One email per row, single column.
            </p>
          </div>
          <a
            href="/invite-template.csv"
            download
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-background px-3 py-2 text-sm sm:py-1.5 font-medium text-foreground ring-1 ring-border hover:bg-muted transition-colors"
          >
            <Download className="size-4" />
            Template
          </a>
        </div>
      )}

      {/* Upload area */}
      {state === "idle" && source === "csv" && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-border bg-muted/20 px-4 py-8 text-center sm:px-8 sm:py-12 hover:border-primary/40 hover:bg-muted/40 transition-colors"
        >
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10">
            <UploadCloud className="size-6 text-primary" />
          </div>
          <div>
            <p className="font-medium text-foreground">
              Drop your CSV here, or click to browse
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              .csv files only · one email per row
            </p>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".csv"
            className="hidden"
            onChange={handleInputChange}
          />
        </div>
      )}
      {state === "idle" && source === "csv" && inputError && (
        <p role="alert" className="text-caption text-danger-foreground">
          {inputError}
        </p>
      )}

      {/* Paste emails area */}
      {state === "idle" && source === "paste" && (
        <div className="space-y-3">
          <Textarea
            id="bulk-invite-paste"
            value={pastedText}
            aria-invalid={inputError ? true : undefined}
            aria-describedby={inputError ? "bulk-invite-paste-error" : undefined}
            onChange={(e) => {
              setPastedText(e.target.value);
              setInputError(null);
            }}
            placeholder={"client1@example.com, client2@example.com\nclient3@example.com"}
            className="min-h-32 resize-y"
            autoFocus
          />
          {inputError ? (
            <p id="bulk-invite-paste-error" role="alert" className="text-caption text-danger-foreground">
              {inputError}
            </p>
          ) : (
            <p className="text-caption">Separate emails with commas, spaces, or new lines.</p>
          )}
          <div className="flex justify-end">
            <Button onClick={handleParsePasted} disabled={!pastedText.trim()}>
              <ClipboardPaste className="mr-2 size-4" />
              Continue
            </Button>
          </div>
        </div>
      )}

      {/* Error state */}
      {state === "errors" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <AlertCircle className="size-5 shrink-0 text-destructive" />
              <p className="font-medium text-foreground">
                {pluralize(errors.length, "error")} found
                {fileName ? (
                  <>
                    {" "}
                    in <span className="text-muted-foreground">{fileName}</span>
                  </>
                ) : null}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={reset}>
              <X className="size-4 mr-1" />
              Try again
            </Button>
          </div>
          <DataList
            columns={ERROR_COLUMNS}
            data={errors}
            keyExtractor={(err) => `${err.row}-${err.message}`}
            density="compact"
            className="ring-danger-border"
          />
          <p className="text-sm text-muted-foreground">
            Fix these errors and upload again. Nothing has been sent.
          </p>
        </div>
      )}

      {/* Preview state */}
      {(state === "preview" || state === "sending") && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <CheckCircle2 className="size-5 shrink-0 text-success" />
              <p className="font-medium text-foreground">
                <span className="text-success-foreground">{pluralize(validEmails.length, "email")}</span>{" "}
                ready to invite
                {fileName ? (
                  <>
                    {" "}
                    from <span className="text-muted-foreground">{fileName}</span>
                  </>
                ) : null}
              </p>
            </div>
            {state === "preview" && (
              <Button variant="ghost" size="sm" onClick={reset}>
                <X className="size-4 mr-1" />
                Cancel
              </Button>
            )}
          </div>
          <div className="rounded-xl border border-border overflow-hidden">
            <div className="border-b border-border px-4 py-2.5 flex items-center gap-2">
              <FileSpreadsheet className="size-4 text-muted-foreground" />
              <span className="text-xs font-medium text-muted-foreground">
                Preview — first {Math.min(5, validEmails.length)} of {pluralize(validEmails.length, "email")}
              </span>
            </div>
            <div className="divide-y divide-border">
              {validEmails.slice(0, 5).map((email, i) => (
                <div key={i} className="flex items-center gap-2 px-4 py-2.5">
                  <Mail className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate text-sm text-foreground">{email}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-end">
            {state === "preview" ? (
              <Button onClick={handleSend} className="w-full sm:w-auto sm:min-w-44">
                Send {pluralize(validEmails.length, "invitation")}
              </Button>
            ) : (
              <Button disabled className="w-full sm:w-auto sm:min-w-44">
                <Loader2 className="mr-2 size-4 animate-spin" />
                Sending…
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Results state */}
      {state === "results" && (
        <div className="space-y-4">
          <p className="font-medium text-foreground">
            <span className="text-success-foreground">
              {results.filter((r) => r.success).length} sent
            </span>
            {results.some((r) => !r.success) && (
              <>
                {" · "}
                <span className="text-destructive">
                  {results.filter((r) => !r.success).length} failed
                </span>
              </>
            )}
          </p>
          <DataList
            columns={RESULT_COLUMNS}
            data={results}
            keyExtractor={(r) => r.email}
            density="compact"
            stickyHeader
            maxHeight="14rem"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={reset}>
              Invite more
            </Button>
            <Button onClick={onDone}>Done</Button>
          </div>
        </div>
      )}
    </div>
  );
}
