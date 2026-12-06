import type { ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import { useTranslation } from "react-i18next";
import remarkGfm from "remark-gfm";
import { TableRegion } from "@/components/TableRegion";

const allowedElements = [
  "p",
  "ul",
  "ol",
  "li",
  "strong",
  "em",
  "del",
  "code",
  "pre",
  "blockquote",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "hr",
  "br",
  "a",
];

const remarkPlugins = [remarkGfm];

function AnswerTable({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <TableRegion caption={t("assistant.tableCaption")}>{children}</TableRegion>
  );
}

const components: Components = {
  h1: ({ children }) => <h4>{children}</h4>,
  h2: ({ children }) => <h5>{children}</h5>,
  h3: ({ children }) => <h6>{children}</h6>,
  h4: ({ children }) => <h6>{children}</h6>,
  h5: ({ children }) => <h6>{children}</h6>,
  h6: ({ children }) => <h6>{children}</h6>,
  a: ({ children, href }) => (
    <span>
      {children}
      {href === undefined || href === "" ? null : ` (${href})`}
    </span>
  ),
  table: ({ children }) => <AnswerTable>{children}</AnswerTable>,
};

export function SafeMarkdown({ text }: { text: string }) {
  return (
    <div className="assistant-markdown">
      <Markdown
        remarkPlugins={remarkPlugins}
        skipHtml
        allowedElements={allowedElements}
        unwrapDisallowed
        components={components}
      >
        {text}
      </Markdown>
    </div>
  );
}
