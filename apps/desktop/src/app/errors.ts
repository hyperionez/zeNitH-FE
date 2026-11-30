import type { CommandErrorKind } from "./api";

const messageKeys = {
  not_configured: "errors.kind.notConfigured",
  db_unavailable: "errors.kind.dbUnavailable",
  not_found: "errors.kind.notFound",
  invalid_query: "errors.kind.invalidQuery",
  invalid_settings: "errors.kind.invalidSettings",
  tampered: "errors.kind.tampered",
  credential: "errors.kind.credential",
  internal: "errors.kind.internal",
  rejected: "errors.kind.rejected",
  schema_outdated: "errors.kind.schemaOutdated",
  price_source: "errors.kind.priceSource",
  news_source: "errors.kind.newsSource",
} as const satisfies Record<CommandErrorKind, string>;

export function errorKind(error: unknown): CommandErrorKind | null {
  if (typeof error !== "object" || error === null || !("kind" in error)) {
    return null;
  }
  const { kind } = error;
  return typeof kind === "string" && Object.hasOwn(messageKeys, kind)
    ? (kind as CommandErrorKind)
    : null;
}

const passwordRequiredMessage =
  "password required when connection target changes";
const remoteNotAllowedMessage = "remote host requires allow_remote";

export function errorMessageKey(error: unknown) {
  const kind = errorKind(error);
  if (kind === null) {
    return "errors.kind.unknown";
  }
  if (
    kind === "invalid_settings" &&
    (error as { message?: unknown }).message === passwordRequiredMessage
  ) {
    return "errors.passwordRequired";
  }
  if (
    kind === "invalid_settings" &&
    (error as { message?: unknown }).message === remoteNotAllowedMessage
  ) {
    return "errors.remoteNotAllowed";
  }
  return messageKeys[kind];
}

export function isNotConfigured(error: unknown) {
  return errorKind(error) === "not_configured";
}
