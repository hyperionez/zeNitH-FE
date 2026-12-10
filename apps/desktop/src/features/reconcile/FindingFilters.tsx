import { useEffect, useId, useRef } from "react";
import { ChevronDown, ListFilter } from "lucide-react";
import { useTranslation } from "react-i18next";
import { assetPattern } from "@/components/events/draft";
import { inputClass } from "@/components/events/form-fields";
import { Switch } from "@/components/Switch";
import { Button } from "@/components/ui/button";
import type { FindingKindDto } from "./api";
import { familyIcons, findingFamily, findingKinds } from "./finding-kinds";
import {
  exchangeFilters,
  hasActiveFilters,
  type ReconcileSearch,
} from "./search";

const assetDebounce = 300;
const assetInput = new RegExp(`^(?:${assetPattern})?$`);

function KindFilter({
  selected,
  onChange,
}: {
  selected: FindingKindDto[];
  onChange: (kinds: FindingKindDto[]) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const labelId = `${id}-label`;
  const triggerId = `${id}-trigger`;
  const panelId = `${id}-panel`;
  return (
    <div className="flex flex-col gap-1">
      <span id={labelId}>{t("reconcile.filters.kinds")}</span>
      <button
        id={triggerId}
        type="button"
        popoverTarget={panelId}
        aria-labelledby={`${labelId} ${triggerId}`}
        className="finding-filter-trigger flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-transparent px-2.5 text-start"
      >
        <ListFilter aria-hidden="true" className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          {selected.length === 0
            ? t("reconcile.filters.allKinds")
            : t("reconcile.filters.kindsSelected", { count: selected.length })}
        </span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
      </button>
      <div id={panelId} popover="auto" className="finding-filter-panel">
        <fieldset>
          <legend className="mb-2 font-medium">
            {t("reconcile.filters.kinds")}
          </legend>
          <div className="grid gap-x-2 sm:grid-cols-2">
            {findingKinds.map((kind) => {
              const Icon = familyIcons[findingFamily(kind)];
              return (
                <label
                  key={kind}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-accent"
                >
                  <input
                    type="checkbox"
                    value={kind}
                    checked={selected.includes(kind)}
                    onChange={(event) => {
                      const next = event.currentTarget.checked
                        ? [...selected, kind]
                        : selected.filter((known) => known !== kind);
                      onChange(
                        findingKinds.filter((known) => next.includes(known)),
                      );
                    }}
                    className="size-4 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2"
                  />
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  {t(`reconcile.kinds.${kind}.label`)}
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>
    </div>
  );
}

export function FindingFilters({
  search,
  onChange,
}: {
  search: ReconcileSearch;
  onChange: (next: ReconcileSearch) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const assetRef = useRef<HTMLInputElement>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );

  useEffect(() => {
    const input = assetRef.current;
    if (input !== null && document.activeElement !== input) {
      input.value = search.asset ?? "";
    }
  }, [search.asset]);

  function update(patch: Partial<ReconcileSearch>) {
    const next = { ...search, ...patch };
    onChange({
      ...(next.kind === undefined || next.kind.length === 0
        ? {}
        : { kind: next.kind }),
      ...(next.asset === undefined ? {} : { asset: next.asset }),
      ...(next.exchange === undefined ? {} : { exchange: next.exchange }),
      ...(next.resolved === true ? { resolved: true } : {}),
    });
  }

  return (
    <search>
      <form
        aria-label={t("reconcile.filters.label")}
        onSubmit={(event) => {
          event.preventDefault();
        }}
        className="finding-filters"
      >
        <KindFilter
          selected={search.kind ?? []}
          onChange={(kinds) => {
            update({ kind: kinds });
          }}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-asset`}>{t("reconcile.filters.asset")}</label>
          <input
            ref={assetRef}
            id={`${id}-asset`}
            name="asset"
            defaultValue={search.asset}
            pattern={assetPattern}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              const value = event.currentTarget.value.trim().toUpperCase();
              window.clearTimeout(timer.current);
              if (!assetInput.test(value)) {
                return;
              }
              timer.current = window.setTimeout(() => {
                update({ asset: value === "" ? undefined : value });
              }, assetDebounce);
            }}
            className={inputClass}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-exchange`}>
            {t("reconcile.filters.exchange")}
          </label>
          <select
            id={`${id}-exchange`}
            value={search.exchange ?? ""}
            onChange={(event) => {
              const value = event.currentTarget.value;
              update({
                exchange: exchangeFilters.find((known) => known === value),
              });
            }}
            className={inputClass}
          >
            <option value="">{t("reconcile.filters.allExchanges")}</option>
            {exchangeFilters.map((exchange) => (
              <option key={exchange} value={exchange}>
                {t(`reconcile.exchanges.${exchange}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col justify-end gap-2">
          <Switch
            checked={search.resolved === true}
            label={t("reconcile.filters.resolved")}
            hint={t("reconcile.filters.resolvedHint")}
            onChange={(next) => {
              update({ resolved: next ? true : undefined });
            }}
          />
        </div>
        {hasActiveFilters(search) ? (
          <div className="flex items-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                window.clearTimeout(timer.current);
                if (assetRef.current !== null) {
                  assetRef.current.value = "";
                }
                onChange({});
              }}
            >
              {t("reconcile.filters.reset")}
            </Button>
          </div>
        ) : null}
      </form>
    </search>
  );
}
