import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { notify } from "@/app/notifications";
import { isOwnEvent } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ledgerErrorMessage } from "./draft";
import type { EventDraftInput, PreviewDto } from "./record-types";
import { RecordEventForm } from "./RecordEventForm";

export interface DialogOpener {
  open: () => void;
}

export function RecordEventDialog({
  onTradeAmount,
  onPreview,
  onRecord,
  blocked = false,
  showTrigger = true,
  ref,
}: {
  onTradeAmount: (quantity: string, price: string) => Promise<string | null>;
  onPreview: (draft: EventDraftInput) => Promise<PreviewDto>;
  onRecord: (draft: EventDraftInput) => Promise<unknown>;
  blocked?: boolean;
  showTrigger?: boolean;
  ref?: Ref<DialogOpener>;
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

  useImperativeHandle(
    ref,
    () => ({
      open: () => {
        dialogRef.current?.showModal();
      },
    }),
    [],
  );

  const titleId = `${id}-title`;
  const unsavedId = `${id}-unsaved`;

  return (
    <>
      {showTrigger ? (
        <div className="flex justify-end">
          <Button
            type="button"
            disabled={blocked}
            onClick={() => dialogRef.current?.showModal()}
          >
            <Plus />
            {t("events.record.open")}
          </Button>
        </div>
      ) : null}
      <dialog
        ref={dialogRef}
        closedby="any"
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
        className="record-dialog m-auto max-w-[calc(100%-2rem)] bg-transparent p-0 text-card-foreground backdrop:bg-black/50"
      >
        <RecordEventForm
          key={generation}
          labelledBy={titleId}
          onTradeAmount={onTradeAmount}
          header={
            <div className="relative mb-5 px-10">
              <h2
                id={titleId}
                className="text-center font-heading text-xl font-semibold tracking-tight"
              >
                {t("events.record.open")}
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("events.record.close")}
                disabled={recording}
                onClick={() => dialogRef.current?.requestClose()}
                className="absolute end-0 top-0"
              >
                <X />
              </Button>
            </div>
          }
          footer={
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
          }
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
      </dialog>
    </>
  );
}
