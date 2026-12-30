import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Copy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Amount } from "@/components/Amount";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { EventTypeBadge } from "@/components/events/EventTypeBadge";
import type { EventDto } from "./types";

const linkClass = "text-link underline underline-offset-4";

function SeqLink({ seq }: { seq: number }) {
  return (
    <Link
      to="/events/$seq"
      params={{ seq }}
      search={true}
      className={linkClass}
    >
      #{seq}
    </Link>
  );
}

function orDash(value: ReactNode) {
  return value ?? "—";
}

function LegAmount({
  quantity,
  asset,
}: {
  quantity: string | null;
  asset: string | null;
}) {
  return (
    <>
      <Amount value={quantity} kind="quantity" />{" "}
      <span className="[overflow-wrap:anywhere]">{asset ?? "—"}</span>
    </>
  );
}

export function EventDetail({ event }: { event: EventDto }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<"leaf" | "chain" | null>(null);

  const legRows: [string, ReactNode][] =
    event.event_type === "SWAP"
      ? [
          [
            t("events.detail.from"),
            <LegAmount
              key="from"
              quantity={event.quantity}
              asset={event.asset}
            />,
          ],
          [
            t("events.detail.to"),
            <LegAmount
              key="to"
              quantity={event.to_quantity}
              asset={event.to_asset}
            />,
          ],
          [
            t("events.detail.marketValue"),
            <Amount key="amount" value={event.amount_usd} kind="usd" />,
          ],
        ]
      : [
          [t("events.detail.asset"), orDash(event.asset)],
          [
            t("events.detail.quantity"),
            <Amount key="quantity" value={event.quantity} kind="quantity" />,
          ],
          [
            t("events.detail.price"),
            <Amount key="price" value={event.price_usd} kind="usd" />,
          ],
          [
            t("events.detail.amount"),
            <Amount key="amount" value={event.amount_usd} kind="usd" />,
          ],
        ];

  const rows: [string, ReactNode][] = [
    [t("events.detail.eventId"), orDash(event.event_id)],
    [
      t("events.detail.type"),
      <EventTypeBadge key="type" type={event.event_type} />,
    ],
    [
      t("events.detail.occurredAt"),
      event.occurred_at === null ? "—" : formatDateTime(event.occurred_at),
    ],
    [
      t("events.detail.recordedAt"),
      event.recorded_at === null ? "—" : formatDateTime(event.recorded_at),
    ],
    ...legRows,
    [
      t("events.detail.fee"),
      <Amount key="fee" value={event.fee_usd} kind="usd" />,
    ],
    [t("events.detail.source"), orDash(event.source)],
    [t("events.detail.note"), orDash(event.note)],
    [
      t("events.detail.reverses"),
      event.reverses_seq === null ? (
        "—"
      ) : (
        <SeqLink key="reverses" seq={event.reverses_seq} />
      ),
    ],
    [
      t("events.detail.reversedBy"),
      event.reversed_by === null ? (
        "—"
      ) : (
        <SeqLink key="reversed" seq={event.reversed_by} />
      ),
    ],
    [t("events.detail.hashVersion"), `v${String(event.hash_version)}`],
  ];

  const hashes = [
    {
      id: "leaf",
      label: t("events.detail.leafHash"),
      copy: t("events.detail.copyLeaf"),
      value: event.leaf_hash,
    },
    {
      id: "chain",
      label: t("events.detail.chainHash"),
      copy: t("events.detail.copyChain"),
      value: event.chain_hash,
    },
  ] as const;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("events.detail.heading", { seq: event.seq })}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words">{value}</dd>
            </div>
          ))}
        </dl>
        <dl className="flex flex-col gap-3">
          {hashes.map((hash) => (
            <div key={hash.id} className="flex flex-col gap-1">
              <dt className="flex items-center justify-between gap-2 text-muted-foreground">
                {hash.label}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard.writeText(hash.value).then(
                      () => {
                        setCopied(hash.id);
                      },
                      () => {
                        setCopied(null);
                      },
                    );
                  }}
                >
                  <Copy />
                  {hash.copy}
                </Button>
              </dt>
              <dd className="rounded-lg bg-muted p-2 text-xs break-all tabular-nums">
                {hash.value}
              </dd>
            </div>
          ))}
        </dl>
        <p role="status" className="text-sm text-muted-foreground">
          {copied === null
            ? ""
            : t("events.detail.copied", {
                label: hashes.find((hash) => hash.id === copied)?.label,
              })}
        </p>
      </CardContent>
    </Card>
  );
}
