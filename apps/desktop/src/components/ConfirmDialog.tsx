import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { dialogClass, isOwnEvent, markAutofocus } from "@/components/dialog";

export function ConfirmDialog({
  ref,
  title,
  body,
  confirmLabel,
  cancelLabel,
  busy,
  onConfirm,
}: {
  ref: Ref<HTMLDialogElement>;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <dialog
      ref={ref}
      closedby="any"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      onClose={(event) => {
        if (!isOwnEvent(event)) {
          return;
        }
        const dialog = event.currentTarget;
        const confirmed = dialog.returnValue === "confirm";
        dialog.returnValue = "";
        if (confirmed) {
          onConfirm();
        }
      }}
      className={`${dialogClass} w-[min(28rem,calc(100%-2rem))]`}
    >
      <h2 id={`${id}-title`} className="text-base font-medium">
        {title}
      </h2>
      <p id={`${id}-body`} className="mt-2">
        {body}
      </p>
      <form method="dialog" className="mt-6 flex justify-end gap-2">
        <Button
          ref={markAutofocus}
          type="submit"
          value="cancel"
          variant="outline"
        >
          {cancelLabel ?? t("events.confirm.cancel")}
        </Button>
        <Button type="submit" value="confirm" disabled={busy}>
          {confirmLabel}
        </Button>
      </form>
    </dialog>
  );
}
