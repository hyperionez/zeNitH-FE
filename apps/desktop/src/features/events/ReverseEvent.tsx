import { useEffect, useId, useRef, useState, type SubmitEvent } from "react";
import { CircleAlert, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { dialogClass } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  eventSources,
  ledgerErrorMessage,
  readSource,
  readText,
} from "@/components/events/draft";
import {
  describedBy,
  FormField,
  inputClass,
  useFieldErrors,
} from "@/components/events/form-fields";
import { EventTypeBadge } from "@/components/events/EventTypeBadge";
import { PreviewPanel } from "@/components/events/PreviewPanel";
import { SwapPair } from "@/components/events/SwapLegs";
import type { EventSource, PreviewDto } from "@/components/events/record-types";
import type { EventDto } from "./types";

export interface ReverseHandlers {
  onPreview: (seq: number, note: string) => Promise<PreviewDto>;
  onReverse: (
    seq: number,
    note: string,
    source: EventSource,
  ) => Promise<unknown>;
}

interface ReversalInput {
  note: string;
  source: EventSource;
}

interface Preview {
  key: string;
  input: ReversalInput;
  result: PreviewDto;
}

function readReversal(form: HTMLFormElement): ReversalInput {
  const data = new FormData(form);
  return { note: readText(data, "note"), source: readSource(data) };
}

export function ReverseEvent({
  event,
  blocked = false,
  ...handlers
}: { event: EventDto; blocked?: boolean } & ReverseHandlers) {
  if (event.event_type === "REVERSAL" || event.reversed_by !== null) {
    return null;
  }
  return (
    <ReverseEventDialog
      key={event.seq}
      seq={event.seq}
      swap={
        event.event_type === "SWAP"
          ? { from: event.asset, to: event.to_asset }
          : null
      }
      blocked={blocked}
      {...handlers}
    />
  );
}

function ReverseEventDialog({
  seq,
  swap,
  blocked,
  onPreview,
  onReverse,
}: {
  seq: number;
  swap: { from: string | null; to: string | null } | null;
  blocked: boolean;
} & ReverseHandlers) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);
  const discardRef = useRef<HTMLButtonElement>(null);
  const [generation, setGeneration] = useState(0);
  const [draftKey, setDraftKey] = useState("");
  const [dirty, setDirty] = useState(false);
  const [armed, setArmed] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState<"preview" | "reverse" | null>(null);
  const errors = useFieldErrors(
    () => `${t("events.reverse.note")}: ${t("events.reverse.noteError")}`,
  );
  const canReverse = preview !== null && preview.key === draftKey;

  useEffect(() => {
    if (armed) {
      discardRef.current?.focus();
    }
  }, [armed]);

  function track(form: HTMLFormElement) {
    const input = readReversal(form);
    setDraftKey(JSON.stringify(input));
    setDirty(input.note !== "" || input.source !== "manual");
    setArmed(false);
  }

  function submit(submitEvent: SubmitEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    if (!errors.validate(submitEvent.currentTarget)) {
      return;
    }
    const input = readReversal(submitEvent.currentTarget);
    const key = JSON.stringify(input);
    setDraftKey(key);
    setPreview(null);
    setError(null);
    setPending("preview");
    onPreview(seq, input.note)
      .then(
        (result) => {
          setPreview({ key, input, result });
        },
        (reason: unknown) => {
          setError(reason);
        },
      )
      .finally(() => {
        setPending(null);
      });
  }

  function reverse() {
    if (preview === null || pending !== null) {
      return;
    }
    setError(null);
    setPending("reverse");
    onReverse(seq, preview.input.note, preview.input.source)
      .then(
        () => {
          dialogRef.current?.close();
        },
        (reason: unknown) => {
          setPreview(null);
          setError(reason);
        },
      )
      .finally(() => {
        setPending(null);
      });
  }

  function reset() {
    setGeneration(generation + 1);
    setDraftKey("");
    setDirty(false);
    setArmed(false);
    setPreview(null);
    setError(null);
    errors.reset();
  }

  const titleId = `${id}-title`;
  const noteId = `${id}-note`;
  const sourceId = `${id}-source`;
  const unsavedId = `${id}-unsaved`;
  const noteInvalid = errors.isInvalid("note");

  return (
    <>
      <div>
        <Button
          type="button"
          variant="destructive"
          disabled={blocked}
          onClick={() => dialogRef.current?.showModal()}
        >
          <Undo2 />
          {t("events.reverse.open")}
        </Button>
      </div>
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby={titleId}
        onCancel={(cancelEvent) => {
          if (dirty && !armed) {
            cancelEvent.preventDefault();
            setArmed(true);
          }
        }}
        onClose={(closeEvent) => {
          closeEvent.currentTarget.returnValue = "";
          reset();
        }}
        className={`${dialogClass} w-[min(42rem,calc(100%-2rem))]`}
      >
        <h2 id={titleId} className="text-base font-medium">
          {t("events.reverse.title", { seq })}
        </h2>
        <p className="mt-2 text-muted-foreground">
          {t("events.reverse.intro", { seq })}
        </p>
        {swap === null ? null : (
          <p className="mt-2 flex flex-wrap items-center gap-2">
            <EventTypeBadge type="SWAP" />
            <SwapPair from={swap.from} to={swap.to} />
          </p>
        )}
        <form
          key={generation}
          aria-labelledby={titleId}
          onSubmit={submit}
          onInput={(inputEvent) => {
            track(inputEvent.currentTarget);
          }}
          className="mt-4 flex flex-col gap-4"
        >
          <FormField
            id={noteId}
            label={t("events.reverse.note")}
            required
            hint={t("events.reverse.noteHint")}
            error={t("events.reverse.noteError")}
            invalid={noteInvalid}
          >
            <textarea
              id={noteId}
              required
              maxLength={500}
              rows={3}
              aria-describedby={describedBy(noteId, true, noteInvalid)}
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm user-invalid:border-2 user-invalid:border-destructive aria-invalid:border-2 aria-invalid:border-destructive"
              {...errors.bind("note")}
            />
          </FormField>
          <div className="flex flex-col gap-1">
            <label htmlFor={sourceId}>{t("events.record.source")}</label>
            <p id={`${sourceId}-hint`} className="text-muted-foreground">
              {t("events.record.sourceHint")}
            </p>
            <select
              id={sourceId}
              name="source"
              defaultValue="manual"
              aria-describedby={`${sourceId}-hint`}
              className={inputClass}
            >
              {eventSources.map((source) => (
                <option key={source} value={source}>
                  {t(`events.record.sources.${source}`)}
                </option>
              ))}
            </select>
          </div>
          {error === null || pending !== null ? null : (
            <p
              role="alert"
              className="flex items-center gap-1 text-destructive"
            >
              <CircleAlert className="size-4 shrink-0" />
              {ledgerErrorMessage(t, error, "reversal")}
            </p>
          )}
          {canReverse ? <PreviewPanel preview={preview.result} /> : null}
          <p role="status" className="sr-only">
            {canReverse ? t("events.record.previewReady") : ""}
          </p>
          <p
            id={unsavedId}
            className={armed ? "text-destructive" : "invisible"}
          >
            {t("events.reverse.unsaved")}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            {armed ? (
              <Button
                ref={discardRef}
                type="button"
                variant="destructive"
                aria-describedby={unsavedId}
                onClick={() => dialogRef.current?.close()}
              >
                {t("events.reverse.discard")}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              onClick={() => dialogRef.current?.requestClose()}
            >
              {t("events.confirm.cancel")}
            </Button>
            <Button type="submit" variant="outline" disabled={pending !== null}>
              {t(
                pending === "preview"
                  ? "events.record.previewing"
                  : "events.record.preview",
              )}
            </Button>
            <Button
              type="button"
              disabled={!canReverse || pending !== null}
              onClick={() => confirmRef.current?.showModal()}
            >
              {t("events.reverse.submit")}
            </Button>
          </div>
          <p aria-live="polite" className="sr-only">
            {errors.announcement}
          </p>
        </form>
      </dialog>
      <ConfirmDialog
        ref={confirmRef}
        title={t("events.reverse.confirmTitle", { seq })}
        body={t("events.reverse.confirmBody")}
        confirmLabel={t("events.reverse.confirm")}
        busy={pending !== null}
        onConfirm={reverse}
      />
    </>
  );
}
