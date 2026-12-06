import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpenCheck, KeyRound, Network } from "lucide-react";
import { useTranslation } from "react-i18next";
import { mcpLaunchInfoQueryOptions } from "@/app/api";
import { CopyButton } from "@/components/CopyButton";

export function mcpSnippet(command: string, readOnly: boolean, demo: boolean) {
  const args = [
    ...(readOnly ? ["--read-only"] : []),
    ...(demo ? ["--demo"] : []),
  ];
  return JSON.stringify(
    { mcpServers: { "zenith-ledger": { command, args } } },
    null,
    2,
  );
}

export function McpAccessSection() {
  const { t } = useTranslation();
  const id = useId();
  const launch = useQuery(mcpLaunchInfoQueryOptions);
  const [readOnly, setReadOnly] = useState(true);
  const [demo, setDemo] = useState(false);
  const path = launch.data?.executable_path ?? null;
  const snippet = mcpSnippet(
    path ?? t("settings.mcp.placeholderPath"),
    readOnly,
    demo,
  );
  const points = [
    { icon: BookOpenCheck, text: "settings.mcp.pointRead" },
    { icon: KeyRound, text: "settings.mcp.pointPropose" },
    { icon: Network, text: "settings.mcp.pointLocal" },
  ] as const;

  return (
    <div className="flex flex-col gap-5 text-sm">
      <ul className="flex flex-col gap-2">
        {points.map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-start gap-2">
            <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {t(text)}
          </li>
        ))}
      </ul>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-medium">
          {t("settings.mcp.options")}
        </legend>
        <label className="flex w-fit items-center gap-2">
          <input
            type="checkbox"
            checked={readOnly}
            onChange={(event) => {
              setReadOnly(event.currentTarget.checked);
            }}
            className="size-4 accent-primary"
          />
          {t("settings.mcp.readOnly")}
        </label>
        <label className="flex w-fit items-center gap-2">
          <input
            type="checkbox"
            checked={demo}
            onChange={(event) => {
              setDemo(event.currentTarget.checked);
            }}
            className="size-4 accent-primary"
          />
          {t("settings.mcp.demo")}
        </label>
      </fieldset>
      <div className="flex flex-col gap-2">
        <p id={`${id}-snippet`} className="font-medium">
          {t("settings.mcp.snippetLabel")}
        </p>
        <pre
          tabIndex={0}
          role="region"
          aria-labelledby={`${id}-snippet`}
          className="overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs"
        >
          <code>{snippet}</code>
        </pre>
        <CopyButton text={snippet} label={t("settings.mcp.copy")} />
        <p className="text-muted-foreground">{t("settings.mcp.snippetHint")}</p>
        {launch.isSuccess && path === null ? (
          <p className="text-muted-foreground">{t("settings.mcp.devBuild")}</p>
        ) : null}
      </div>
      <p>{t("settings.mcp.noSecret")}</p>
      <p className="text-muted-foreground">
        {t("settings.mcp.proposalSource")}
      </p>
    </div>
  );
}
