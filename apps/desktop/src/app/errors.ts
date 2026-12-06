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
  backup: "errors.kind.backup",
  demo_mode: "errors.kind.demoMode",
  ai_not_configured: "errors.kind.aiNotConfigured",
  llm_auth: "errors.kind.llmAuth",
  privacy_blocked: "errors.kind.privacyBlocked",
  llm_rate_limited: "errors.kind.llmRateLimited",
  llm_quota_exhausted: "errors.kind.llmQuotaExhausted",
  llm_unavailable: "errors.kind.llmUnavailable",
  proposal_conflict: "errors.kind.proposalConflict",
} as const satisfies Record<CommandErrorKind, string>;

const backupMessageKeys = {
  "backup folder is not set": "errors.backup.folderNotSet",
  "backup passphrase is not set": "errors.backup.passphraseNotSet",
  "no backup file is chosen": "errors.backup.fileNotChosen",
  "backup folder is not available": "errors.backup.folderUnavailable",
  "wrong passphrase or damaged file": "errors.backup.wrongPassphrase",
  "passphrase is too short": "errors.backup.passphraseTooShort",
  "passphrase is too long": "errors.backup.passphraseTooLong",
  "file is not a supported backup": "errors.backup.notBackup",
  "backup file is damaged": "errors.backup.damaged",
  "backup history check failed": "errors.backup.historyBroken",
} as const;

export const wrongPassphraseMessage = "wrong passphrase or damaged file";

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
  const message = (error as { message?: unknown }).message;
  if (
    (kind === "backup" || kind === "tampered") &&
    typeof message === "string" &&
    Object.hasOwn(backupMessageKeys, message)
  ) {
    return backupMessageKeys[message as keyof typeof backupMessageKeys];
  }
  return messageKeys[kind];
}

export function isNotConfigured(error: unknown) {
  return errorKind(error) === "not_configured";
}
