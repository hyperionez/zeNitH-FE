import { useId, useState, type SubmitEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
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
        <fieldset>
          <legend className="mb-2 font-medium">
            {t("events.filter.types")}
          </legend>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
            {eventTypes.map((type) => (
              <label key={type} className="flex min-h-6 items-center gap-2">
                <input
                  type="checkbox"
                  name="types"
                  value={type}
                  defaultChecked={filters.types.includes(type)}
                  className="size-4 accent-primary"
                />
                {t(`events.types.${type}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-4">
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
