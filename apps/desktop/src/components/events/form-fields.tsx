import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

export type Control =
  HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export type FieldRule = (control: Control) => string;

export const fieldClass =
  "h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm aria-invalid:border-2 aria-invalid:border-destructive";

export const inputClass = `${fieldClass} user-invalid:border-2 user-invalid:border-destructive`;

const supportsUserInvalid =
  "supports" in CSS && CSS.supports("selector(:user-invalid)");

export function useFieldErrors(
  describe: (name: string, message?: string) => string,
  rule?: FieldRule,
) {
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [announcement, setAnnouncement] = useState("");
  const edited = useRef(new Set<string>());
  const blurred = useRef(new Set<string>());
  const announceTimer = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      window.clearTimeout(announceTimer.current);
    },
    [],
  );

  function flagBlank(control: Control) {
    const blank = control.required && control.value.trim() === "";
    const message = blank ? "" : (rule?.(control) ?? "");
    control.setCustomValidity(blank ? describe(control.name) : message);
    return message;
  }

  function sync(
    control: Control,
    announce: boolean,
    forced?: boolean,
    clearOnly = false,
  ) {
    const message = flagBlank(control);
    const name = control.name;
    const previous = invalid[name] ?? false;
    const failing = supportsUserInvalid
      ? control.matches(":user-invalid")
      : edited.current.has(name) &&
        blurred.current.has(name) &&
        !control.validity.valid;
    const next = forced ?? (clearOnly ? previous && failing : failing);
    setInvalid((current) => ({ ...current, [name]: next }));
    setMessages((current) => ({ ...current, [name]: message }));
    if (next === previous) {
      return;
    }
    window.clearTimeout(announceTimer.current);
    if (!next) {
      setAnnouncement("");
    } else if (announce) {
      setAnnouncement("");
      announceTimer.current = window.setTimeout(() => {
        setAnnouncement(describe(name, message === "" ? undefined : message));
      }, 500);
    }
  }

  function bind(name: string) {
    return {
      name,
      "aria-invalid": invalid[name] ?? false,
      onInput: (event: { currentTarget: Control }) => {
        edited.current.add(name);
        sync(event.currentTarget, false, undefined, true);
      },
      onBlur: (event: { currentTarget: Control }) => {
        blurred.current.add(name);
        sync(event.currentTarget, true);
      },
      onInvalid: (event: { currentTarget: Control }) => {
        edited.current.add(name);
        blurred.current.add(name);
        sync(event.currentTarget, false, true);
      },
    };
  }

  function validate(form: HTMLFormElement) {
    for (const control of form.elements) {
      if (
        control instanceof HTMLInputElement ||
        control instanceof HTMLTextAreaElement
      ) {
        flagBlank(control);
      }
    }
    return form.reportValidity();
  }

  function refresh(control: Control) {
    sync(control, false, undefined, !blurred.current.has(control.name));
  }

  function reset() {
    edited.current.clear();
    blurred.current.clear();
    setInvalid({});
    setMessages({});
    setAnnouncement("");
  }

  return {
    isInvalid: (name: string) => invalid[name] ?? false,
    message: (name: string) => {
      const text = messages[name] ?? "";
      return text === "" ? null : text;
    },
    announcement,
    bind,
    validate,
    refresh,
    reset,
  };
}

export type FieldErrors = ReturnType<typeof useFieldErrors>;

export function describedBy(id: string, hint: boolean, invalid: boolean) {
  const ids = [hint && `${id}-hint`, invalid && `${id}-error`].filter(Boolean);
  return ids.length === 0 ? undefined : ids.join(" ");
}

export function FormField({
  id,
  label,
  required = false,
  hint,
  error,
  invalid,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error: string;
  invalid: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id}>
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </label>
      {hint === undefined ? null : (
        <p id={`${id}-hint`} className="text-muted-foreground">
          {hint}
        </p>
      )}
      {children}
      <p
        id={`${id}-error`}
        hidden={!invalid}
        className="flex items-center gap-1 text-destructive"
      >
        <CircleAlert className="size-4 shrink-0" />
        <span className="sr-only">{t("settings.connection.errorPrefix")}</span>
        {error}
      </p>
    </div>
  );
}
