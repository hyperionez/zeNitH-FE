import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Copy, ShieldAlert, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { Button } from "@/components/ui/button";
import { formatDateTime, shortHash } from "@/lib/format";
import type { EventDto, SummaryDto, VerificationDto } from "./types";

function VerificationStatus({
  verification,
  error,
  verifying,
}: {
  verification?: VerificationDto;
  error: unknown;
  verifying: boolean;
}) {
  const { t } = useTranslation();
  if (error && !verifying) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1 font-medium text-loss">
        <ShieldAlert className="size-4" />
        {t("summary.integrity.failed")}{" "}
        <span className="font-normal">{t(errorMessageKey(error))}</span>
      </span>
    );
  }
  if (verification === undefined) {
    return <>{t("summary.integrity.checking")}</>;
  }
  if (verification.status === "ok") {
    return (
      <span className="inline-flex items-center gap-1 text-gain">
        <ShieldCheck className="size-4" />
        {t("summary.integrity.ok")}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1 font-medium text-loss">
      <ShieldAlert className="size-4" />
      {verification.tampered_seq === null
        ? t("summary.integrity.tampered")
        : t("summary.integrity.tamperedAt", {
            seq: verification.tampered_seq,
          })}
      {verification.reason === null ? null : (
        <span className="font-normal">({verification.reason})</span>
      )}
    </span>
  );
}

function CopyHash({ hash }: { hash: string }) {
  const { t } = useTranslation();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={t("summary.integrity.copyHash")}
      onClick={() => {
        navigator.clipboard.writeText(hash).then(
          () => {
            notify({ tone: "success", title: t("settings.mcp.copied") });
          },
          () => {
            notify({ tone: "error", title: t("settings.mcp.copyFailed") });
          },
        );
      }}
    >
      <Copy aria-hidden="true" />
    </Button>
  );
}

function ChainStrip({
  events,
  tamperedSeq,
  wave,
}: {
  events: EventDto[];
  tamperedSeq: number | null;
  wave: number;
}) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<number | null>(null);
  const blocks = [...events].sort((left, right) => left.seq - right.seq);
  const selected =
    blocks.find((block) => block.seq === chosen) ?? blocks.at(-1);
  if (selected === undefined) {
    return null;
  }
  const typeLabel = (type: string) =>
    t(`events.types.${type as "BUY"}`, { defaultValue: type });
  const time = selected.occurred_at ?? selected.recorded_at;
  return (
    <div className="flex flex-col gap-2">
      <ol aria-label={t("summary.integrity.strip")} className="chain-strip">
        {blocks.map((block, position) => {
          const tampered = block.seq === tamperedSeq;
          return (
            <li key={`${String(block.seq)}-${String(wave)}`}>
              <button
                type="button"
                aria-pressed={block.seq === selected.seq}
                data-tampered={tampered ? "" : undefined}
                data-wave={wave > 0 ? "" : undefined}
                style={{ animationDelay: `${String(position * 75)}ms` }}
                className="chain-block"
                onClick={() => {
                  setChosen(block.seq);
                }}
                onFocus={() => {
                  setChosen(block.seq);
                }}
                onPointerEnter={() => {
                  setChosen(block.seq);
                }}
              >
                <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                  {tampered ? (
                    <ShieldAlert aria-hidden="true" className="size-3.5" />
                  ) : null}
                  #{block.seq}
                </span>
                <span>{typeLabel(block.event_type)}</span>
                <span className="text-muted-foreground">
                  {block.chain_hash.slice(-6)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
        <span className="tabular-nums">
          #{selected.seq} · {typeLabel(selected.event_type)} ·{" "}
          {time === null ? "—" : formatDateTime(time)} ·{" "}
          {shortHash(selected.chain_hash)}
        </span>
        <Link
          to="/events/$seq"
          params={{ seq: selected.seq }}
          className="text-link underline underline-offset-4"
        >
          {t("summary.integrity.openEvent")}
        </Link>
      </p>
    </div>
  );
}

export function IntegrityCard({
  summary,
  recentEvents,
  verification,
  verificationError,
  verifying,
  onVerify,
}: {
  summary: SummaryDto;
  recentEvents?: EventDto[];
  verification?: VerificationDto;
  verificationError: unknown;
  verifying: boolean;
  onVerify: () => void;
}) {
  const { t } = useTranslation();
  const [requested, setRequested] = useState(false);
  const [wasVerifying, setWasVerifying] = useState(verifying);
  const [wave, setWave] = useState(0);
  if (wasVerifying !== verifying) {
    setWasVerifying(verifying);
    if (!verifying && requested) {
      setRequested(false);
      if (verification?.status === "ok" && !verificationError) {
        setWave(wave + 1);
      }
    }
  }
  const hash = summary.head_chain_hash;
  return (
    <section
      aria-labelledby="overview-integrity-title"
      className="zenith-card flex flex-col gap-4 p-5 text-sm"
    >
      <h2 id="overview-integrity-title" className="text-lg font-medium">
        {t("summary.integrity.title")}
      </h2>
      <dl className="integrity-facts">
        <div>
          <dt className="text-muted-foreground">
            {t("summary.integrity.events")}
          </dt>
          <dd>{t("events.count", { count: summary.event_count })}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {t("summary.integrity.head")}
          </dt>
          <dd>
            {summary.head_seq === null ? "—" : `#${String(summary.head_seq)}`}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {t("summary.integrity.chainHash")}
          </dt>
          <dd className="flex items-center gap-1">
            <span>{hash === null ? "—" : shortHash(hash)}</span>
            {hash === null ? null : <CopyHash hash={hash} />}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {t("summary.integrity.status")}
          </dt>
          <dd role="status">
            <VerificationStatus
              verification={verification}
              error={verificationError}
              verifying={verifying}
            />
          </dd>
        </div>
        {verification === undefined ? null : (
          <div>
            <dt className="text-muted-foreground">
              {t("summary.integrity.checkedAt")}
            </dt>
            <dd>{formatDateTime(verification.checked_at)}</dd>
          </div>
        )}
      </dl>
      {recentEvents === undefined ? null : (
        <ChainStrip
          events={recentEvents}
          tamperedSeq={verification?.tampered_seq ?? null}
          wave={wave}
        />
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={verifying}
          onClick={() => {
            setRequested(true);
            onVerify();
          }}
        >
          {t(
            verifying
              ? "summary.integrity.verifying"
              : "summary.integrity.reverify",
          )}
        </Button>
      </div>
    </section>
  );
}
