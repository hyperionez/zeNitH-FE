import {
  useEffect,
  useId,
  useRef,
  useState,
  type SubmitEvent,
  type InputHTMLAttributes,
} from "react";
import { CircleAlert, Eye, EyeOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import type { HealthDto } from "@/app/types";
import { Button } from "@/components/ui/button";
import type { ConnectionSettingsDto, ConnectionSettingsInput } from "./types";

type Field = "host" | "port" | "database" | "user";

const targetFields = [
  "host",
  "port",
  "database",
  "user",
  "allow_remote",
] as const;

const defaultSettings: ConnectionSettingsDto = {
  host: "127.0.0.1",
  port: 5432,
  database: "ledger",
  user: "ledger_runtime",
  allow_remote: false,
  has_password: false,
};

const inputClass =
  "h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm user-invalid:border-2 user-invalid:border-destructive aria-invalid:border-2 aria-invalid:border-destructive";

const supportsUserInvalid =
  "supports" in CSS && CSS.supports("selector(:user-invalid)");

export function connectionErrorField(error: unknown) {
  const key = errorMessageKey(error);
  if (key === "errors.passwordRequired") {
    return "password";
  }
  if (key === "errors.remoteNotAllowed") {
    return "allow_remote";
  }
  return null;
}

function readTarget(form: HTMLFormElement): ConnectionSettingsInput {
  const data = new FormData(form);
  const text = (key: string) => {
    const value = data.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  return {
    host: text("host"),
    port: Number(text("port")),
    database: text("database"),
    user: text("user"),
    allow_remote: data.get("allow_remote") === "on",
  };
}

export function ConnectionForm({
  settings = defaultSettings,
  pending = false,
  health,
  error,
  labelledBy,
  onSubmit,
}: {
  settings?: ConnectionSettingsDto;
  pending?: boolean;
  health?: HealthDto;
  error?: unknown;
  labelledBy?: string;
  onSubmit: (input: ConnectionSettingsInput, password: string | null) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [invalid, setInvalid] = useState<Partial<Record<Field, boolean>>>({});
  const [announcement, setAnnouncement] = useState("");
  const [passwordShown, setPasswordShown] = useState(false);
  const settingsKey = JSON.stringify(settings);
  const [targetEdit, setTargetEdit] = useState({
    key: settingsKey,
    changed: false,
  });
  const targetChanged = targetEdit.key === settingsKey && targetEdit.changed;
  const edited = useRef(new Set<string>());
  const blurred = useRef(new Set<string>());
  const announceTimer = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      window.clearTimeout(announceTimer.current);
    },
    [],
  );

  function sync(input: HTMLInputElement, announce: boolean, forced?: boolean) {
    const field = input.name as Field;
    const next =
      forced ??
      (supportsUserInvalid
        ? input.matches(":user-invalid")
        : edited.current.has(field) &&
          blurred.current.has(field) &&
          !input.validity.valid);
    const previous = invalid[field] ?? false;
    setInvalid((current) => ({ ...current, [field]: next }));
    if (next === previous) {
      return;
    }
    window.clearTimeout(announceTimer.current);
    if (!next) {
      setAnnouncement("");
    } else if (announce) {
      setAnnouncement("");
      announceTimer.current = window.setTimeout(() => {
        setAnnouncement(
          `${t(`settings.connection.${field}`)}: ${t(`settings.connection.${field}Error`)}`,
        );
      }, 500);
    }
  }

  function field(
    name: Field,
    props: InputHTMLAttributes<HTMLInputElement>,
    defaultValue: string | number,
  ) {
    const inputId = `${id}-${name}`;
    const errorId = `${inputId}-error`;
    const isInvalid = invalid[name] ?? false;
    return (
      <div className="field flex flex-col gap-1.5">
        <label htmlFor={inputId} className="font-medium">
          {t(`settings.connection.${name}`)}
          <span aria-hidden="true"> *</span>
        </label>
        <input
          id={inputId}
          name={name}
          required
          defaultValue={defaultValue}
          aria-invalid={isInvalid}
          aria-describedby={isInvalid ? errorId : undefined}
          onInput={(event) => {
            edited.current.add(name);
            sync(event.currentTarget, false);
          }}
          onBlur={(event) => {
            blurred.current.add(name);
            sync(event.currentTarget, true);
          }}
          onInvalid={(event) => {
            edited.current.add(name);
            blurred.current.add(name);
            sync(event.currentTarget, false, true);
          }}
          className={inputClass}
          {...props}
        />
        <p
          id={errorId}
          hidden={!isInvalid}
          className="flex items-center gap-1 text-destructive"
        >
          <CircleAlert className="size-4 shrink-0" />
          <span className="sr-only">
            {t("settings.connection.errorPrefix")}
          </span>
          {t(`settings.connection.${name}Error`)}
        </p>
      </div>
    );
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    onSubmit(
      readTarget(event.currentTarget),
      typeof password === "string" && password !== "" ? password : null,
    );
  }

  function trackTarget(form: HTMLFormElement) {
    const target = readTarget(form);
    setTargetEdit({
      key: settingsKey,
      changed: targetFields.some((name) => target[name] !== settings[name]),
    });
  }

  const passwordId = `${id}-password`;
  const passwordHintId = `${passwordId}-hint`;
  const remoteId = `${id}-allow-remote`;
  const remoteHintId = `${remoteId}-hint`;
  const serverErrorId = `${id}-server-error`;
  const serverErrorField = pending ? null : connectionErrorField(error);
  const PasswordIcon = passwordShown ? EyeOff : Eye;
  const identifier = {
    autoCapitalize: "none",
    autoCorrect: "off",
    spellCheck: false,
  } as const;
  const serverError = (
    <p
      id={serverErrorId}
      role="alert"
      className="flex items-center gap-1 text-destructive"
    >
      <CircleAlert className="size-4 shrink-0" />
      <span className="sr-only">{t("settings.connection.errorPrefix")}</span>
      {t(errorMessageKey(error))}
    </p>
  );
  const passwordDescribedBy = [
    (targetChanged || settings.has_password) && passwordHintId,
    serverErrorField === "password" && serverErrorId,
  ].filter(Boolean);

  return (
    <form
      key={settingsKey}
      aria-labelledby={labelledBy}
      onSubmit={submit}
      onInput={(event) => {
        trackTarget(event.currentTarget);
      }}
      className="flex max-w-xl flex-col gap-6 text-sm"
    >
      <p className="text-muted-foreground">
        {t("settings.connection.requiredNote")}
      </p>
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t("settings.connection.serverGroup")}
        </legend>
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
          {field("host", { autoComplete: "off", ...identifier }, settings.host)}
          {field(
            "port",
            {
              type: "number",
              min: 1,
              max: 65535,
              step: 1,
              inputMode: "numeric",
            },
            settings.port,
          )}
        </div>
        {field(
          "database",
          { autoComplete: "off", ...identifier },
          settings.database,
        )}
        <div className="field flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <input
              id={remoteId}
              name="allow_remote"
              type="checkbox"
              defaultChecked={settings.allow_remote}
              aria-invalid={serverErrorField === "allow_remote"}
              aria-describedby={
                serverErrorField === "allow_remote"
                  ? `${remoteHintId} ${serverErrorId}`
                  : remoteHintId
              }
              className="size-4 accent-primary"
            />
            <label htmlFor={remoteId} className="font-medium">
              {t("settings.connection.allowRemote")}
            </label>
          </div>
          <p id={remoteHintId} className="ps-6 text-muted-foreground">
            {t("settings.connection.allowRemoteHint")}
          </p>
          {serverErrorField === "allow_remote" ? serverError : null}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t("settings.connection.credentialsGroup")}
        </legend>
        {field(
          "user",
          { autoComplete: "username", ...identifier },
          settings.user,
        )}
        <div className="field flex flex-col gap-1.5">
          <label htmlFor={passwordId} className="font-medium">
            {t("settings.connection.password")}
            {targetChanged ? <span aria-hidden="true"> *</span> : null}
          </label>
          {targetChanged || settings.has_password ? (
            <p id={passwordHintId} className="text-muted-foreground">
              {t(
                targetChanged
                  ? "settings.connection.passwordReenter"
                  : "settings.connection.passwordKeep",
              )}
            </p>
          ) : null}
          <div className="flex gap-2">
            <input
              id={passwordId}
              name="password"
              type={passwordShown ? "text" : "password"}
              autoComplete="current-password"
              required={targetChanged}
              aria-invalid={serverErrorField === "password"}
              aria-describedby={
                passwordDescribedBy.length === 0
                  ? undefined
                  : passwordDescribedBy.join(" ")
              }
              className={inputClass}
            />
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              aria-pressed={passwordShown}
              aria-label={t("settings.connection.showPassword")}
              onClick={() => {
                setPasswordShown(!passwordShown);
              }}
            >
              <PasswordIcon />
            </Button>
          </div>
          {serverErrorField === "password" ? serverError : null}
        </div>
      </fieldset>
      <div>
        <Button type="submit" size="lg" disabled={pending}>
          {t(
            pending
              ? "settings.connection.pending"
              : "settings.connection.submit",
          )}
        </Button>
      </div>
      <div>
        {health === undefined || pending ? null : (
          <p>
            {t("settings.connection.result", {
              status: t(`dbStatus.${health.status}`),
            })}
            {health.detail === null ? null : (
              <span className="block text-muted-foreground">
                {health.detail}
              </span>
            )}
          </p>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </form>
  );
}
