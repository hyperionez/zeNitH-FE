import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
} from "react";
import { useTranslation } from "react-i18next";
import { markAutofocus } from "./dialog";

export interface PaletteOpener {
  open: () => void;
}

export type PaletteGroup = "navigate" | "actions" | "view" | "assets";

export interface PaletteCommand {
  id: string;
  group: PaletteGroup;
  label: string;
  disabled?: boolean;
  run: () => void;
}

const groups: PaletteGroup[] = ["navigate", "actions", "view", "assets"];

function matches(command: PaletteCommand, query: string) {
  if (command.disabled === true) {
    return false;
  }
  if (query === "") {
    return command.group !== "assets";
  }
  return command.label.toLocaleLowerCase().includes(query);
}

export function CommandPalette({
  ref,
  commands,
}: {
  ref: Ref<PaletteOpener>;
  commands: PaletteCommand[];
}) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const normalized = query.trim().toLocaleLowerCase();
  const results = groups.flatMap((group) =>
    commands.filter(
      (command) => command.group === group && matches(command, normalized),
    ),
  );
  const optionId = (command: PaletteCommand) => `${id}-${command.id}`;
  const active = results.at(Math.min(activeIndex, results.length - 1));
  const titleId = `${id}-title`;
  const inputId = `${id}-input`;
  const listId = `${id}-list`;

  function show() {
    if (
      dialogRef.current?.closest("[inert]") != null ||
      document.querySelector("dialog:modal") !== null
    ) {
      return;
    }
    setQuery("");
    setActiveIndex(0);
    setOpen(true);
    dialogRef.current?.showModal();
  }

  useImperativeHandle(ref, () => ({ open: show }));

  useEffect(() => {
    function openOnShortcut(event: KeyboardEvent) {
      if (
        !event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        event.metaKey ||
        event.key.toLowerCase() !== "k" ||
        event.isComposing ||
        event.repeat
      ) {
        return;
      }
      event.preventDefault();
      show();
    }
    document.addEventListener("keydown", openOnShortcut);
    return () => {
      document.removeEventListener("keydown", openOnShortcut);
    };
  }, []);

  function execute(command: PaletteCommand) {
    dialogRef.current?.close();
    setOpen(false);
    command.run();
  }

  function move(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (active !== undefined) {
        execute(active);
      }
      return;
    }
    let step = 0;
    if (event.key === "ArrowDown") {
      step = 1;
    } else if (event.key === "ArrowUp") {
      step = -1;
    }
    if (step === 0 || results.length === 0) {
      return;
    }
    event.preventDefault();
    const next =
      (Math.min(activeIndex, results.length - 1) + step + results.length) %
      results.length;
    setActiveIndex(next);
    const target = results.at(next);
    if (target !== undefined) {
      const option = document.getElementById(optionId(target));
      if (option !== null && "scrollIntoView" in option) {
        option.scrollIntoView({ block: "nearest" });
      }
    }
  }

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={titleId}
      className="command-palette"
      onClose={() => {
        setOpen(false);
      }}
    >
      {open ? (
        <div className="flex max-h-[inherit] flex-col gap-2 p-3">
          <h2 id={titleId} className="sr-only">
            {t("palette.title")}
          </h2>
          <label htmlFor={inputId} className="sr-only">
            {t("palette.search")}
          </label>
          <input
            id={inputId}
            ref={markAutofocus}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={
              active === undefined ? undefined : optionId(active)
            }
            autoComplete="off"
            spellCheck={false}
            placeholder={t("palette.search")}
            value={query}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setActiveIndex(0);
            }}
            onKeyDown={move}
            className="h-10 w-full rounded-lg border border-input bg-transparent px-3 text-sm"
          />
          <div
            id={listId}
            role="listbox"
            aria-labelledby={titleId}
            className="min-h-0 overflow-auto"
          >
            {groups.map((group) => {
              const items = results.filter(
                (command) => command.group === group,
              );
              if (items.length === 0) {
                return null;
              }
              return (
                <div
                  key={group}
                  role="group"
                  aria-label={t(`palette.groups.${group}`)}
                >
                  <p
                    aria-hidden="true"
                    className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground"
                  >
                    {t(`palette.groups.${group}`)}
                  </p>
                  {items.map((command) => (
                    <button
                      key={command.id}
                      id={optionId(command)}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={command === active}
                      className="command-option"
                      onClick={() => {
                        execute(command);
                      }}
                    >
                      {command.label}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
          {results.length === 0 ? (
            <p role="status" className="px-2 py-3 text-sm">
              {t("palette.empty")}
            </p>
          ) : null}
        </div>
      ) : null}
    </dialog>
  );
}
