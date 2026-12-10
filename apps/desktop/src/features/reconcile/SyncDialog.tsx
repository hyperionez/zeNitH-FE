import {
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type SubmitEvent,
} from "react";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { dialogClass, isOwnEvent } from "@/components/dialog";
import { inputClass } from "@/components/events/form-fields";
import { Button } from "@/components/ui/button";
import {
  customRange,
  customRangeProblem,
  defaultSyncPreset,
  presetRange,
  syncDayBounds,
  syncPresets,
  type CustomRangeProblem,
  type SyncPreset,
  type SyncRange,
} from "./sync-range";

export interface SyncDialogOpener {
  open: () => void;
}

type RangeChoice = SyncPreset | "custom";

const problemKeys = {
  missing: "reconcile.sync.errors.missing",
  order: "reconcile.sync.errors.order",
  tooLong: "reconcile.sync.errors.tooLong",
  outside: "reconcile.sync.errors.outside",
} as const satisfies Record<CustomRangeProblem, string>;

function fieldText(data: FormData, name: string) {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

export function SyncDialog({
  ref,
  onStart,
}: {
  ref?: Ref<SyncDialogOpener>;
  onStart: (range: SyncRange) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<RangeChoice>(defaultSyncPreset);
  const [problem, setProblem] = useState<CustomRangeProblem | null>(null);
  const [bounds, setBounds] = useState(() => syncDayBounds(new Date()));
  const errorId = `${id}-range-error`;

  useImperativeHandle(
    ref,
    () => ({
      open: () => {
        setChoice(defaultSyncPreset);
        setProblem(null);
        setBounds(syncDayBounds(new Date()));
        setOpen(true);
        dialogRef.current?.showModal();
      },
    }),
    [],
  );

  function check(form: HTMLFormElement | null) {
    if (form === null) {
      return null;
    }
    const data = new FormData(form);
    const next = customRangeProblem(
      fieldText(data, "from"),
      fieldText(data, "to"),
      new Date(),
    );
    setProblem(next);
    return next;
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const now = new Date();
    let range: SyncRange | null;
    if (choice === "custom") {
      if (check(event.currentTarget) !== null) {
        return;
      }
      const data = new FormData(event.currentTarget);
      range = customRange(fieldText(data, "from"), fieldText(data, "to"), now);
    } else {
      range = presetRange(choice, now);
    }
    if (range === null) {
      return;
    }
    dialogRef.current?.close();
    onStart(range);
  }

  const invalid = choice === "custom" && problem !== null;

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={`${id}-title`}
      onClose={(event) => {
        if (isOwnEvent(event)) {
          setProblem(null);
          setOpen(false);
        }
      }}
      className={`${dialogClass} w-[min(30rem,calc(100%-2rem))]`}
    >
      <h2 id={`${id}-title`} className="text-base font-medium">
        {t("reconcile.sync.title")}
      </h2>
      {open ? (
        <form noValidate onSubmit={submit} className="mt-4 flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-medium">
              {t("reconcile.sync.range")}
            </legend>
            {[...syncPresets, "custom" as const].map((option) => (
              <label
                key={option}
                className="flex min-h-6 w-fit items-center gap-2"
              >
                <input
                  type="radio"
                  name="range"
                  value={String(option)}
                  checked={choice === option}
                  onChange={() => {
                    setChoice(option);
                    setProblem(null);
                  }}
                  className="size-4 accent-primary"
                />
                {option === "custom"
                  ? t("reconcile.sync.custom")
                  : t("reconcile.sync.days", { count: option })}
              </label>
            ))}
          </fieldset>
          {choice === "custom" ? (
            <div className="flex flex-col gap-1">
              <div className="grid gap-3 sm:grid-cols-2">
                {(["from", "to"] as const).map((field) => (
                  <div key={field} className="flex flex-col gap-1">
                    <label htmlFor={`${id}-${field}`}>
                      {t(`reconcile.sync.${field}`)}
                    </label>
                    <input
                      id={`${id}-${field}`}
                      name={field}
                      type="date"
                      required
                      min={bounds.min}
                      max={bounds.max}
                      aria-invalid={invalid}
                      aria-describedby={invalid ? errorId : undefined}
                      onBlur={(event) => {
                        check(event.currentTarget.form);
                      }}
                      className={inputClass}
                    />
                  </div>
                ))}
              </div>
              <p
                id={errorId}
                hidden={!invalid}
                className="flex items-center gap-1 text-destructive"
              >
                <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
                {problem === null ? null : t(problemKeys[problem])}
              </p>
            </div>
          ) : null}
          <p>{t("reconcile.sync.readOnlyNote")}</p>
          <p className="text-muted-foreground">
            {t("reconcile.sync.durationNote")}
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => dialogRef.current?.close()}
            >
              {t("events.confirm.cancel")}
            </Button>
            <Button type="submit">{t("reconcile.sync.start")}</Button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
