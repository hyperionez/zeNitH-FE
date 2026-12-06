import { useId, useState, type SubmitEvent } from "react";
import { ChevronDown, ListFilter } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { EventTypeIcon } from "@/components/events/EventTypeBadge";
import type { EventSearch } from "./search";
import { eventTypes, type EventType } from "./types";

export type EventFilters = Pick<
  EventSearch,
  "types" | "asset" | "from" | "to" | "q"
>;

const inputClass =
  "h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm";

function optional(value: FormDataEntryValue | null) {
  const text = typeof value === "string" ? value.trim() : "";
  return text === "" ? undefined : text;
}

function TypeFilter({ selected }: { selected: EventType[] }) {
  const { t } = useTranslation();
  const id = useId();
  const [count, setCount] = useState(selected.length);
  const labelId = `${id}-label`;
  const triggerId = `${id}-trigger`;
  const panelId = `${id}-panel`;

  return (
    <div className="flex flex-col gap-1">
      <span id={labelId}>{t("events.filter.types")}</span>
      <button
        id={triggerId}
        type="button"
        popoverTarget={panelId}
        aria-labelledby={`${labelId} ${triggerId}`}
        className="type-filter-trigger flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-transparent px-2.5 text-start"
      >
        <ListFilter className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          {count === 0
            ? t("events.filter.allTypes")
            : t("events.filter.typesSelected", { count })}
        </span>
        <ChevronDown className="size-4 shrink-0" />
      </button>
      <div id={panelId} popover="auto" className="type-filter-panel">
        <fieldset>
          <legend className="mb-2 font-medium">
            {t("events.filter.types")}
          </legend>
          <div className="grid gap-x-2 sm:grid-cols-2">
            {eventTypes.map((type) => (
              <label
                key={type}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-accent"
              >
                <input
                  type="checkbox"
                  name="types"
                  value={type}
                  defaultChecked={selected.includes(type)}
                  onChange={(event) => {
                    setCount(
                      event.currentTarget
                        .closest("fieldset")
                        ?.querySelectorAll("input:checked").length ?? 0,
                    );
                  }}
                  className="size-4 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2"
                />
                <EventTypeIcon type={type} />
                {t(`events.types.${type}`)}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </div>
  );
}

export function FilterBar({
  filters,
  onApply,
}: {
  filters: EventFilters;
  onApply: (filters: EventFilters) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [generation, setGeneration] = useState(0);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onApply({
      types: data.getAll("types") as EventType[],
      asset: optional(data.get("asset")),
      from: optional(data.get("from")),
      to: optional(data.get("to")),
      q: optional(data.get("q")),
    });
  }

  return (
    <search>
      <form
        key={`${String(generation)}:${JSON.stringify(filters)}`}
        aria-label={t("events.filter.label")}
        onSubmit={submit}
        className="flex flex-col gap-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <TypeFilter selected={filters.types} />
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-asset`}>{t("events.filter.asset")}</label>
            <input
              id={`${id}-asset`}
              name="asset"
              defaultValue={filters.asset}
              autoComplete="off"
              spellCheck={false}
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-from`}>{t("events.filter.from")}</label>
            <input
              id={`${id}-from`}
              name="from"
              type="date"
              defaultValue={filters.from}
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-to`}>{t("events.filter.to")}</label>
            <input
              id={`${id}-to`}
              name="to"
              type="date"
              defaultValue={filters.to}
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-q`}>{t("events.filter.note")}</label>
            <input
              id={`${id}-q`}
              name="q"
              type="search"
              defaultValue={filters.q}
              className={inputClass}
            />
          </div>
        </div>
        <div className="flex gap-2">
          <Button type="submit">{t("events.filter.apply")}</Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setGeneration(generation + 1);
              onApply({ types: [] });
            }}
          >
            {t("events.filter.reset")}
          </Button>
        </div>
      </form>
    </search>
  );
}
