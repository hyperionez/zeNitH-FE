import { useId, useRef, useState, type SubmitEvent } from "react";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { dialogClass, isOwnEvent, markAutofocus } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { useSetCoinId, type CoinCandidateDto } from "./api";

export function CoinIdDialog({
  asset,
  candidates,
  onSaved,
  label,
}: {
  asset: string;
  candidates: CoinCandidateDto[];
  onSaved: () => void;
  label: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const save = useSetCoinId();
  const [failed, setFailed] = useState(false);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("coin-id");
    if (typeof value !== "string") {
      return;
    }
    const coinId = value.trim();
    setFailed(false);
    save.mutate(
      { asset, coinId },
      {
        onSuccess: () => {
          dialogRef.current?.close();
          onSaved();
        },
        onError: () => {
          setFailed(true);
        },
      },
    );
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setFailed(false);
          dialogRef.current?.showModal();
        }}
      >
        {label}
      </Button>
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        onClose={(event) => {
          if (isOwnEvent(event)) {
            event.currentTarget.returnValue = "";
          }
        }}
        className={`${dialogClass} w-[min(30rem,calc(100%-2rem))]`}
      >
        <form onSubmit={submit} className="flex flex-col gap-4">
          <h2 id={`${id}-title`} className="text-base font-medium">
            {t("summary.attention.coinIdTitle", { asset })}
          </h2>
          <p id={`${id}-body`}>{t("summary.attention.coinIdBody")}</p>
          {candidates.length === 0 ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-manual`} className="font-medium">
                {t("summary.attention.manualLabel")}
              </label>
              <p id={`${id}-manual-hint`} className="text-muted-foreground">
                {t("summary.attention.manualHint")}
              </p>
              <input
                id={`${id}-manual`}
                name="coin-id"
                type="text"
                required
                pattern="[a-z0-9_\-]+"
                maxLength={128}
                autoComplete="off"
                spellCheck={false}
                aria-describedby={`${id}-manual-hint`}
                className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm tabular-nums user-invalid:border-2 user-invalid:border-destructive"
              />
            </div>
          ) : (
            <fieldset className="flex flex-col gap-1">
              <legend className="sr-only">
                {t("summary.attention.coinIdTitle", { asset })}
              </legend>
              {candidates.map((candidate) => (
                <label
                  key={candidate.id}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 has-checked:bg-accent has-checked:font-medium"
                >
                  <input
                    type="radio"
                    name="coin-id"
                    value={candidate.id}
                    required
                    className="size-4 accent-(--link)"
                  />
                  <span className="flex flex-col">
                    {candidate.name} ({candidate.symbol.toUpperCase()})
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {candidate.id}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {failed ? (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-destructive"
            >
              <CircleAlert className="size-4" />
              {t("summary.attention.saveFailed")}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              ref={markAutofocus}
              type="button"
              variant="outline"
              onClick={() => dialogRef.current?.close()}
            >
              {t("events.confirm.cancel")}
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {t("summary.attention.saveCoin")}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
