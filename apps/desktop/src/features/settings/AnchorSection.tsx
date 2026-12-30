import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, FileKey, FileJson } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { FormSkeleton } from "@/components/Skeleton";
import { PendingState } from "@/components/StateCards";
import { Button } from "@/components/ui/button";
import {
  signerBalanceQueryOptions,
  useAnchorStatus,
  type AnchorStatusDto,
} from "@/app/api";
import {
  defaultRpcUrl,
  testnetChainId,
  useChooseAnchorEnvFile,
  useReadAnchorDeployment,
  useSaveAnchorSettings,
} from "./api";

const inputClass =
  "h-9 w-full rounded-lg border border-input bg-transparent px-2.5 user-invalid:border-2 user-invalid:border-destructive aria-invalid:border-2 aria-invalid:border-destructive";
const addressPattern = "0x[0-9a-fA-F]{40}";
const perpPattern = "\\s*([0-9]{1,9}\\s*(,\\s*[0-9]{1,9}\\s*)*)?";

function parsePerpIndices(text: string) {
  return text
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map(Number);
}

function SignerStatus({ status }: { status: AnchorStatusDto }) {
  const { t } = useTranslation();
  const choose = useChooseAnchorEnvFile();
  const found = status.signer.state === "found";
  const balance = useQuery({
    ...signerBalanceQueryOptions,
    enabled: found && status.settings !== null,
  });
  const Icon = found ? CircleCheck : CircleAlert;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <span className="font-medium">{t("settings.anchor.signer.label")}</span>
      <p className="text-muted-foreground">
        {t("settings.anchor.signer.hint")}
      </p>
      <p className="flex items-center gap-1">
        <Icon
          aria-hidden="true"
          className={`size-4 shrink-0 ${found ? "text-gain" : "text-caution"}`}
        />
        {t(`settings.anchor.signer.state.${status.signer.state}`)}
      </p>
      {status.signer.env_file === null ? null : (
        <p className="text-muted-foreground [overflow-wrap:anywhere]">
          {t("settings.anchor.signer.file", { path: status.signer.env_file })}
        </p>
      )}
      {status.signer.address === null ? null : (
        <p className="[overflow-wrap:anywhere]">
          {t("settings.anchor.signer.address")}{" "}
          <span className="text-xs break-all tabular-nums">
            {status.signer.address}
          </span>
        </p>
      )}
      {found && status.settings !== null ? (
        <p>
          {t("settings.anchor.signer.balance")}{" "}
          <span className="tabular-nums">
            {balance.data === undefined || balance.data === null
              ? balance.isError
                ? t(errorMessageKey(balance.error))
                : "…"
              : t("settings.anchor.signer.hype", { amount: balance.data })}
          </span>
        </p>
      ) : null}
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        disabled={choose.isPending}
        onClick={() => {
          choose.mutate(undefined, {
            onError: (error) => {
              notify({
                tone: "error",
                title: t("settings.anchor.signer.chooseFailed"),
                description: t(errorMessageKey(error)),
              });
            },
          });
        }}
      >
        <FileKey aria-hidden="true" />
        {t("settings.anchor.signer.choose")}
      </Button>
    </div>
  );
}

function AnchorSettingsForm({ status }: { status: AnchorStatusDto }) {
  const { t } = useTranslation();
  const id = useId();
  const save = useSaveAnchorSettings();
  const deployment = useReadAnchorDeployment();
  const saved = status.settings;
  const [chainId, setChainId] = useState(
    String(saved?.chain_id ?? testnetChainId),
  );
  const [contract, setContract] = useState(saved?.contract ?? "");
  const errorId = `${id}-error`;
  return (
    <form
      className="flex flex-col gap-3 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (name: string) => {
          const value = form.get(name);
          return typeof value === "string" ? value.trim() : "";
        };
        save.mutate(
          {
            rpc_url: text("rpc_url"),
            chain_id: Number(text("chain_id")),
            contract: text("contract"),
            perp_indices: parsePerpIndices(text("perp_indices")),
          },
          {
            onSuccess: () => {
              notify({ tone: "success", title: t("settings.anchor.saved") });
            },
          },
        );
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="font-medium">{t("settings.anchor.rpcUrl")}</span>
        <input
          name="rpc_url"
          type="url"
          required
          maxLength={1024}
          defaultValue={saved?.rpc_url ?? defaultRpcUrl}
          autoComplete="off"
          spellCheck={false}
          className={inputClass}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
        <label className="flex flex-col gap-1">
          <span className="font-medium">{t("settings.anchor.chainId")}</span>
          <input
            name="chain_id"
            type="number"
            inputMode="numeric"
            required
            min={1}
            step={1}
            value={chainId}
            onChange={(event) => {
              setChainId(event.target.value);
            }}
            className={`${inputClass} tabular-nums`}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium">{t("settings.anchor.contract")}</span>
          <input
            name="contract"
            type="text"
            required
            pattern={addressPattern}
            value={contract}
            onChange={(event) => {
              setContract(event.target.value);
            }}
            autoComplete="off"
            spellCheck={false}
            className={`${inputClass} text-xs tabular-nums`}
          />
        </label>
      </div>
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        disabled={deployment.isPending}
        onClick={() => {
          deployment.mutate(undefined, {
            onSuccess: (picked) => {
              if (picked !== null) {
                setChainId(String(picked.chain_id));
                setContract(picked.contract);
              }
            },
            onError: (error) => {
              notify({
                tone: "error",
                title: t("settings.anchor.deploymentFailed"),
                description: t(errorMessageKey(error)),
              });
            },
          });
        }}
      >
        <FileJson aria-hidden="true" />
        {t("settings.anchor.fromDeployment")}
      </Button>
      <label className="flex flex-col gap-1">
        <span className="font-medium">{t("settings.anchor.perps")}</span>
        <span id={`${id}-perps-hint`} className="text-muted-foreground">
          {t("settings.anchor.perpsHint")}
        </span>
        <input
          name="perp_indices"
          type="text"
          inputMode="numeric"
          pattern={perpPattern}
          defaultValue={saved?.perp_indices.join(", ") ?? ""}
          aria-describedby={`${id}-perps-hint`}
          className={`${inputClass} tabular-nums`}
        />
      </label>
      <div className="flex items-center gap-2">
        <Button type="submit" variant="outline" disabled={save.isPending}>
          {t("settings.anchor.save")}
        </Button>
      </div>
      {save.isError ? (
        <p id={errorId} role="alert" className="text-destructive">
          {t(errorMessageKey(save.error))}
        </p>
      ) : null}
    </form>
  );
}

export function AnchorSection() {
  const { t } = useTranslation();
  const status = useAnchorStatus();
  if (status.data === undefined) {
    return status.error ? (
      <p className="text-sm text-muted-foreground">
        {t(errorMessageKey(status.error))}
      </p>
    ) : (
      <PendingState skeleton={<FormSkeleton fields={5} />} />
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {status.data.demo ? (
        <p className="text-sm text-muted-foreground">
          {t("verify.summary.demoHint")}
        </p>
      ) : null}
      <AnchorSettingsForm
        key={status.data.settings?.contract ?? "new"}
        status={status.data}
      />
      <SignerStatus status={status.data} />
    </div>
  );
}
