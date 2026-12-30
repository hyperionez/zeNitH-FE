import { useId, useRef, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

export const maxQuestionLength = 2000;
const imeProcessKeyCode = 229;

function isComposing(event: KeyboardEvent) {
  return (
    event.isComposing ||
    event.key === "Process" ||
    Reflect.get(event, "keyCode") === imeProcessKeyCode
  );
}
const counterFrom = 1800;

export function Composer({
  busy,
  halted,
  initialText = "",
  ref,
  onAsk,
  onNewConversation,
}: {
  busy: boolean;
  halted: boolean;
  initialText?: string;
  ref?: Ref<HTMLTextAreaElement>;
  onAsk: (question: string) => void;
  onNewConversation: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState(initialText);
  const formRef = useRef<HTMLFormElement>(null);
  const blank = text.trim() === "";
  const counted = text.length >= counterFrom;
  const disabled = busy || halted || blank;

  function submit() {
    if (disabled) {
      return;
    }
    onAsk(text.trim());
    setText("");
  }

  return (
    <form
      ref={formRef}
      aria-labelledby={`${id}-label`}
      className="assistant-composer zenith-glass-card"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label
        id={`${id}-label`}
        htmlFor={`${id}-question`}
        className="text-sm font-medium"
      >
        {t("assistant.composerLabel")}
      </label>
      <div className="flex items-end gap-2">
        <textarea
          ref={ref}
          id={`${id}-question`}
          value={text}
          maxLength={maxQuestionLength}
          rows={2}
          placeholder={t("assistant.placeholder")}
          aria-describedby={counted ? `${id}-counter` : undefined}
          onChange={(event) => {
            setText(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey) {
              return;
            }
            if (isComposing(event.nativeEvent)) {
              return;
            }
            event.preventDefault();
            submit();
          }}
          className="assistant-textarea"
        />
        <div className="flex flex-col items-stretch gap-1">
          <Button type="submit" disabled={disabled}>
            {t(busy ? "assistant.sending" : "assistant.send")}
          </Button>
          {busy ? (
            <progress
              aria-label={t("assistant.sending")}
              className="h-1 w-full"
            />
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p className="assistant-key-hint">{t("assistant.keyHint")}</p>
        {counted ? (
          <p id={`${id}-counter`} className="tabular-nums">
            {t("assistant.counter", { count: text.length })}
          </p>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onNewConversation}
        >
          {t("assistant.newConversation")}
        </Button>
      </div>
    </form>
  );
}
