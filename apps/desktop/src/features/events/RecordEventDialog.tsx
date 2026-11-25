import { useEffect, useId, useRef, useState, type SyntheticEvent } from "react";
import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { notify } from "@/app/notifications";
import { Button } from "@/components/ui/button";
import { dialogClass } from "./ConfirmDialog";
import { ledgerErrorMessage } from "./draft";
import type { EventDraftInput, PreviewDto } from "./record-types";
import { RecordEventForm } from "./RecordEventForm";

function isOwnEvent(event: SyntheticEvent<HTMLDialogElement>) {
  return event.target === event.currentTarget;
}

export function RecordEventDialog({
  onPreview,
  onRecord,
}: {
  onPreview: (draft: EventDraftInput) => Promise<PreviewDto>;
  onRecord: (draft: EventDraftInput) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const discardRef = useRef<HTMLButtonElement>(null);
  const [generation, setGeneration] = useState(0);
  const currentGeneration = useRef(0);
  const [dirty, setDirty] = useState(false);
  const [armed, setArmed] = useState(false);
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (armed) {
      discardRef.current?.focus();
    }
  }, [armed]);

  const titleId = `${id}-title`;
  const unsavedId = `${id}-unsaved`;

  return (
    <>
      <div className="flex justify-end">
        <Button type="button" onClick={() => dialogRef.current?.showModal()}>
          <Plus />
          {t("events.record.open")}
        </Button>
      </div>
      <dialog
        ref={dialogRef}
        closedby="closerequest"
        aria-labelledby={titleId}
        onCancel={(cancelEvent) => {
          if (!isOwnEvent(cancelEvent)) {
            return;
          }
          if (recording) {
            cancelEvent.preventDefault();
          } else if (dirty && !armed) {
            cancelEvent.preventDefault();
            setArmed(true);
          }
        }}
        onClose={(closeEvent) => {
          if (!isOwnEvent(closeEvent)) {
            return;
          }
          closeEvent.currentTarget.returnValue = "";
          currentGeneration.current = generation + 1;
          setGeneration(generation + 1);
          setDirty(false);
          setArmed(false);
          setRecording(false);
        }}
        className={`${dialogClass} (100%-2rem))]`}
      >
        <div className="mb-4 flex items-start justify-between gap-2">
          <h2 id={titleId} className="text-base font-medium">
            {t("events.record.open")}
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("events.record.close")}
            disabled={recording}
            onClick={() => dialogRef.current?.requestClose()}
          >
            <X />
          </Button>
        </div>
        <RecordEventForm
          key={generation}
          labelledBy={titleId}
          onPreview={onPreview}
          onRecord={async (draft) => {
            const started = currentGeneration.current;
            try {
              await onRecord(draft);
            } catch (reason) {
              if (started !== currentGeneration.current) {
                notify({
                  tone: "error",
                  title: t("events.record.failed"),
                  description: ledgerErrorMessage(t, reason, "record"),
                });
              }
              throw reason;
            }
            if (started === currentGeneration.current) {
              dialogRef.current?.close();
            }
          }}
          onDirtyChange={(next) => {
            setDirty(next);
            setArmed(false);
          }}
          onRecordingChange={(next) => {
            if (generation === currentGeneration.current) {
              setRecording(next);
            }
          }}
        />
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <p
            id={unsavedId}
            className={armed ? "text-destructive" : "invisible"}
          >
            {t("events.reverse.unsaved")}
          </p>
          {armed ? (
            <Button
              ref={discardRef}
              type="button"
              variant="destructive"
              aria-describedby={unsavedId}
              disabled={recording}
              onClick={() => dialogRef.current?.close()}
            >
              {t("events.reverse.discard")}
            </Button>
          ) : null}
        </div>
      </dialog>
    </>
  );
}
