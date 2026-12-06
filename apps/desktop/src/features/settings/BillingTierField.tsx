import { useId, useRef, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import type { AiSettingsDto } from "@/app/types";
import { dialogClass, isOwnEvent, markAutofocus } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { useSaveAiSettings } from "./api";

const tiers = ["free", "paid"] as const;

export function BillingTierField({
  settings,
  ref,
}: {
  settings: AiSettingsDto;
  ref?: Ref<HTMLFieldSetElement>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState<"paid" | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const save = useSaveAiSettings();
  const chosen = pending ?? settings.billing_tier;
  const failed = (error: unknown) => {
    notify({
      tone: "error",
      title: t("settings.ai.saveFailed"),
      description: t(errorMessageKey(error)),
    });
  };

  return (
    <>
      <fieldset
        ref={ref}
        tabIndex={-1}
        className="flex flex-col gap-3"
        disabled={save.isPending}
      >
        <legend className="mb-2 font-medium">
          {t("settings.ai.tierLegend")}
        </legend>
        {tiers.map((tier) => (
          <div key={tier} className="flex items-start gap-2">
            <input
              id={`${id}-${tier}`}
              type="radio"
              name={`${id}-tier`}
              value={tier}
              checked={chosen === tier}
              aria-describedby={`${id}-${tier}-hint`}
              onChange={() => {
                if (tier === "paid") {
                  setPending("paid");
                  setConfirmed(false);
                  dialogRef.current?.showModal();
                  return;
                }
                save.save(
                  { billing_tier: "free" },
                  {
                    onSuccess: (next) => {
                      if (next.database_class === "real") {
                        notify({
                          tone: "info",
                          title: t("settings.ai.freeBlocksReal"),
                        });
                      }
                    },
                    onError: failed,
                  },
                );
              }}
              className="mt-0.5 size-4 accent-primary"
            />
            <div className="flex flex-col gap-0.5">
              <label htmlFor={`${id}-${tier}`} className="font-medium">
                {t(
                  tier === "free"
                    ? "settings.ai.tierFree"
                    : "settings.ai.tierPaid",
                )}
              </label>
              <p id={`${id}-${tier}-hint`} className="text-muted-foreground">
                {t(
                  tier === "free"
                    ? "settings.ai.tierFreeHint"
                    : "settings.ai.tierPaidHint",
                )}
              </p>
            </div>
          </div>
        ))}
      </fieldset>
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby={`${id}-paid-title`}
        aria-describedby={`${id}-paid-body`}
        onClose={(event) => {
          if (!isOwnEvent(event)) {
            return;
          }
          const accepted = event.currentTarget.returnValue === "confirm";
          event.currentTarget.returnValue = "";
          if (!accepted) {
            setPending(null);
            return;
          }
          save.save(
            { billing_tier: "paid", paid_tier_confirmed: true },
            {
              onSuccess: () => {
                setPending(null);
              },
              onError: (error) => {
                setPending(null);
                failed(error);
              },
            },
          );
        }}
        className={`${dialogClass} w-[min(30rem,calc(100%-2rem))]`}
      >
        <h2 id={`${id}-paid-title`} className="text-base font-medium">
          {t("settings.ai.paidTitle")}
        </h2>
        <p id={`${id}-paid-body`} className="mt-2">
          {t("settings.ai.paidBody")}
        </p>
        <label className="mt-4 flex items-start gap-2">
          <input
            ref={markAutofocus}
            type="checkbox"
            checked={confirmed}
            onChange={(event) => {
              setConfirmed(event.currentTarget.checked);
            }}
            className="mt-0.5 size-4 accent-primary"
          />
          {t("settings.ai.paidConfirm")}
        </label>
        <form method="dialog" className="mt-6 flex justify-end gap-2">
          <Button type="submit" value="cancel" variant="outline">
            {t("events.confirm.cancel")}
          </Button>
          <Button type="submit" value="confirm" disabled={!confirmed}>
            {t("settings.ai.paidAction")}
          </Button>
        </form>
      </dialog>
    </>
  );
}
