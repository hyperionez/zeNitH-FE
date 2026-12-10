import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type SubmitEvent,
} from "react";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { dialogClass, isOwnEvent } from "@/components/dialog";
import {
  describedBy,
  fieldClass,
  useFieldErrors,
} from "@/components/events/form-fields";
import { Button } from "@/components/ui/button";
import {
  useResolveFinding,
  type ReconciliationFindingDto,
  type ResolutionStatusDto,
} from "./api";
import { findingAsset, findingTime } from "./FindingCells";

export const maxResolutionNote = 500;

const statuses = [
  "ignored",
  "resolved",
] as const satisfies readonly ResolutionStatusDto[];

export interface ResolveDialogOpener {
  open: (finding: ReconciliationFindingDto) => void;
}

export function ResolveDialog({
  ref,
  onResolved,
}: {
  ref?: Ref<ResolveDialogOpener>;
  onResolved: (finding: ReconciliationFindingDto) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const discardRef = useRef<HTMLButtonElement>(null);
  const [finding, setFinding] = useState<ReconciliationFindingDto | null>(null);
  const [status, setStatus] = useState<ResolutionStatusDto>("ignored");
  const [length, setLength] = useState(0);
  const [armed, setArmed] = useState(false);
  const [generation, setGeneration] = useState(0);
  const resolve = useResolveFinding();
  const fields = useFieldErrors(() => t("reconcile.resolve.noteError"));
  const noteId = `${id}-note`;
  const noteInvalid = fields.isInvalid("note");
  const dirty = length > 0 || status !== "ignored";

  useImperativeHandle(
    ref,
    () => ({
      open: (next) => {
        resolve.reset();
        fields.reset();
        setFinding(next);
        setStatus("ignored");
        setLength(0);
        setArmed(false);
        setGeneration((current) => current + 1);
        dialogRef.current?.showModal();
      },
    }),
    [resolve, fields],
  );

  useEffect(() => {
    if (armed) {
      discardRef.current?.focus();
    }
  }, [armed]);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (finding === null || resolve.isPending) {
      return;
    }
    const form = event.currentTarget;
    if (!fields.validate(form)) {
      return;
    }
    const value = new FormData(form).get("note");
    const note = typeof value === "string" ? value.trim() : "";
    resolve.mutate(
      { fingerprint: finding.fingerprint, status, note },
      {
        onSuccess: () => {
          dialogRef.current?.close();
          notify({
            tone: "success",
            title: t("reconcile.resolve.done", {
              status: t(`reconcile.status.${status}`),
            }),
          });
          onResolved(finding);
        },
      },
    );
  }

  return (
    <dialog
      ref={dialogRef}
      closedby="closerequest"
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        if (!isOwnEvent(event)) {
          return;
        }
        if (resolve.isPending) {
          event.preventDefault();
        } else if (dirty && !armed) {
          event.preventDefault();
          setArmed(true);
        }
      }}
      onClose={(event) => {
        if (isOwnEvent(event)) {
          setArmed(false);
          setFinding(null);
        }
      }}
      className={`${dialogClass} w-[min(32rem,calc(100%-2rem))]`}
    >
      <h2 id={`${id}-title`} className="text-base font-medium">
        {t("reconcile.resolve.title")}
      </h2>
      {finding === null ? null : (
        <form
          key={generation}
          noValidate
          onSubmit={submit}
          className="mt-4 flex flex-col gap-4"
        >
          <p className="text-muted-foreground">
            {`${t(`reconcile.kinds.${finding.kind}.label`)} · ${findingAsset(finding)} · ${findingTime(finding)}`}
          </p>
          <fieldset
            className="flex flex-col gap-2"
            disabled={resolve.isPending}
          >
            <legend className="mb-1 font-medium">
              {t("reconcile.resolve.status")}
            </legend>
            {statuses.map((option) => (
              <label
                key={option}
                className="flex min-h-6 w-fit items-center gap-2"
              >
                <input
                  type="radio"
                  name="status"
                  value={option}
                  checked={status === option}
                  onChange={() => {
                    setStatus(option);
                  }}
                  className="size-4 accent-primary"
                />
                {t(`reconcile.resolve.${option}`)}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-col gap-1">
            <label htmlFor={noteId}>
              {t("reconcile.resolve.note")}
              <span aria-hidden="true"> *</span>
            </label>
            <textarea
              id={noteId}
              {...fields.bind("note")}
              required
              maxLength={maxResolutionNote}
              rows={3}
              readOnly={resolve.isPending}
              aria-describedby={describedBy(noteId, true, noteInvalid)}
              onChange={(event) => {
                setLength(event.currentTarget.value.length);
                setArmed(false);
              }}
              className={`${fieldClass} h-auto min-h-20 py-2`}
            />
            <p
              id={`${noteId}-hint`}
              className="text-muted-foreground tabular-nums"
            >
              {t("reconcile.resolve.counter", {
                count: length,
                max: maxResolutionNote,
              })}
            </p>
            <p
              id={`${noteId}-error`}
              hidden={!noteInvalid}
              className="flex items-center gap-1 text-destructive"
            >
              <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
              {t("reconcile.resolve.noteError")}
            </p>
            <p role="status" className="sr-only">
              {fields.announcement}
            </p>
          </div>
          {resolve.isError ? (
            <p
              role="alert"
              className="flex items-center gap-1 text-destructive"
            >
              <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
              {t(errorMessageKey(resolve.error))}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {armed ? (
              <>
                <p className="me-auto text-destructive">
                  {t("events.reverse.unsaved")}
                </p>
                <Button
                  ref={discardRef}
                  type="button"
                  variant="outline"
                  onClick={() => dialogRef.current?.close()}
                >
                  {t("events.reverse.discard")}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={resolve.isPending}
                onClick={() => dialogRef.current?.requestClose()}
              >
                {t("events.confirm.cancel")}
              </Button>
            )}
            <Button type="submit" disabled={resolve.isPending}>
              {t("reconcile.resolve.submit")}
            </Button>
          </div>
        </form>
      )}
    </dialog>
  );
}
