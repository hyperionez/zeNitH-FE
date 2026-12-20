import { useId, useRef, useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import { languages } from "./i18n";
import { toHex } from "./proof/hex";
import {
  maxPackageChars,
  parsePackage,
  type PackageError,
  type ProofPackage,
} from "./proof/package";
import { defaultRpcUrl, fetchTransport, validateRpcUrl } from "./proof/rpc";
import {
  isVerified,
  verifyPackage,
  type VerificationResult,
} from "./proof/verify";

type InputError = PackageError | "rpc_url" | "file_read";

interface Checked {
  proof: ProofPackage;
  result: VerificationResult;
}

function readFileText(file: File) {
  if (file.size > maxPackageChars) {
    return Promise.resolve(null);
  }
  return file.text().catch(() => null);
}

function anchoredTime(seconds: bigint, language: string | undefined) {
  const date = new Date(Number(seconds) * 1000);
  if (Number.isNaN(date.getTime())) {
    return seconds.toString();
  }
  return new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeStyle: "long",
  }).format(date);
}

function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  return (
    <fieldset className="language">
      <legend className="visually-hidden">{t("language")}</legend>
      {languages.map((language) => (
        <label key={language} lang={language}>
          <input
            type="radio"
            name="language"
            value={language}
            checked={i18n.resolvedLanguage === language}
            onChange={() => {
              void i18n.changeLanguage(language);
            }}
          />
          {language === "en" ? "English" : "Bahasa Indonesia"}
        </label>
      ))}
    </fieldset>
  );
}

function Step({ passed, label }: { passed: boolean; label: string }) {
  const { t } = useTranslation();
  return (
    <li className={passed ? "step pass" : "step fail"}>
      <span aria-hidden="true" className="step-mark">
        {passed ? "✓" : "✕"}
      </span>
      <span>{label}</span>
      <strong>{t(passed ? "result.pass" : "result.fail")}</strong>
    </li>
  );
}

function ChainDetails({ checked }: { checked: Checked }) {
  const { t, i18n } = useTranslation();
  const { proof, result } = checked;
  const rows: [string, string][] = [
    [t("result.batch"), proof.batchId.toString()],
    [t("result.chain"), proof.chainId.toString()],
    [t("result.contractAddress"), toHex(proof.contract)],
  ];
  if (result.chain.status === "checked") {
    const { anchor } = result.chain;
    rows.push(
      [
        t("result.seqRange"),
        `#${anchor.fromSeq.toString()}–#${anchor.toSeq.toString()}`,
      ],
      [t("result.block"), anchor.blockNumber.toString()],
      [t("result.time"), anchoredTime(anchor.timestamp, i18n.resolvedLanguage)],
    );
  }
  return (
    <dl className="details">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ResultView({ checked }: { checked: Checked }) {
  const { t } = useTranslation();
  const { proof, result } = checked;
  const verified = isVerified(result);
  const chain = result.chain;
  const summary = verified
    ? t("result.verified", {
        seq: proof.seq.toString(),
        batch: proof.batchId.toString(),
        chain: proof.chainId.toString(),
      })
    : chain.status === "failed"
      ? t("result.incomplete")
      : t("result.notVerified", { seq: proof.seq.toString() });
  return (
    <section aria-labelledby="result-heading" className="card">
      <h2 id="result-heading">{t("result.heading")}</h2>
      <p role="status" className={verified ? "summary pass" : "summary fail"}>
        {summary}
      </p>
      <ul className="steps">
        <Step passed={result.local.leafMatches} label={t("result.leaf")} />
        <Step passed={result.local.rootMatches} label={t("result.root")} />
        {chain.status === "checked" ? (
          <>
            <Step passed={chain.rootMatches} label={t("result.contract")} />
            <Step passed={chain.seqInRange} label={t("result.range")} />
          </>
        ) : null}
      </ul>
      {chain.status === "wrong_chain" ? (
        <p role="alert" className="error">
          {t("result.wrong_chain", {
            reported: chain.reportedChainId.toString(),
            expected: proof.chainId.toString(),
          })}
        </p>
      ) : null}
      {chain.status === "not_anchored" ? (
        <p role="alert" className="error">
          {t("result.not_anchored", { batch: proof.batchId.toString() })}
        </p>
      ) : null}
      {chain.status === "failed" ? (
        <p role="alert" className="error">
          {t(`result.failed.${chain.failure}`)}
        </p>
      ) : null}
      <ChainDetails checked={checked} />
    </section>
  );
}

export function App() {
  const { t } = useTranslation();
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [rpcUrl, setRpcUrl] = useState(defaultRpcUrl);
  const [error, setError] = useState<InputError | null>(null);
  const [pending, setPending] = useState(false);
  const [checked, setChecked] = useState<Checked | null>(null);
  const run = useRef(0);

  async function loadFile(file: File | undefined) {
    if (file === undefined) {
      return;
    }
    const content = await readFileText(file);
    if (content === null) {
      setError(file.size > maxPackageChars ? "too_large" : "file_read");
      setChecked(null);
      return;
    }
    setText(content);
    setError(null);
    setChecked(null);
  }

  async function verify() {
    const parsed = parsePackage(text);
    if (!parsed.ok) {
      setError(parsed.error);
      setChecked(null);
      return;
    }
    const url = validateRpcUrl(rpcUrl);
    if (url === null) {
      setError("rpc_url");
      setChecked(null);
      return;
    }
    setError(null);
    setPending(true);
    const current = run.current + 1;
    run.current = current;
    const result = await verifyPackage(parsed.value, url, fetchTransport);
    if (run.current === current) {
      setChecked({ proof: parsed.value, result });
      setPending(false);
    }
  }

  function onDrop(event: DragEvent<HTMLTextAreaElement>) {
    const file = event.dataTransfer.files.item(0);
    if (file !== null) {
      event.preventDefault();
      void loadFile(file);
    }
  }

  const errorId = `${id}-error`;
  return (
    <main className="page">
      <header className="header">
        <h1>{t("title")}</h1>
        <LanguageSwitch />
      </header>
      <p>{t("intro")}</p>
      <p className="muted">{t("privacy")}</p>
      <form
        className="card form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void verify();
        }}
      >
        <fieldset>
          <legend>{t("input.legend")}</legend>
          <label htmlFor={`${id}-package`}>{t("input.paste")}</label>
          <p id={`${id}-drop`} className="muted">
            {t("input.drop")}
          </p>
          <textarea
            id={`${id}-package`}
            value={text}
            rows={10}
            spellCheck={false}
            autoComplete="off"
            maxLength={maxPackageChars}
            aria-describedby={
              error === null ? `${id}-drop` : `${id}-drop ${errorId}`
            }
            aria-invalid={error !== null && error !== "rpc_url"}
            onChange={(event) => {
              setText(event.target.value);
              setChecked(null);
            }}
            onDragOver={(event) => {
              event.preventDefault();
            }}
            onDrop={onDrop}
          />
          <label htmlFor={`${id}-file`}>{t("input.file")}</label>
          <input
            ref={fileInput}
            id={`${id}-file`}
            type="file"
            accept=".json,application/json"
            onChange={(event) => {
              void loadFile(event.target.files?.item(0) ?? undefined);
            }}
          />
        </fieldset>
        <label htmlFor={`${id}-rpc`}>{t("input.rpc")}</label>
        <p id={`${id}-rpc-hint`} className="muted">
          {t("input.rpcHint")}
        </p>
        <input
          id={`${id}-rpc`}
          type="url"
          value={rpcUrl}
          spellCheck={false}
          autoComplete="off"
          aria-describedby={`${id}-rpc-hint`}
          aria-invalid={error === "rpc_url"}
          onChange={(event) => {
            setRpcUrl(event.target.value);
          }}
        />
        {error === null ? null : (
          <p id={errorId} role="alert" className="error">
            {t(`errors.${error}`)}
          </p>
        )}
        <div className="actions">
          <button type="submit" disabled={pending || text.trim() === ""}>
            {pending ? t("input.checking") : t("input.verify")}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              run.current += 1;
              setText("");
              setError(null);
              setChecked(null);
              setPending(false);
              if (fileInput.current !== null) {
                fileInput.current.value = "";
              }
            }}
          >
            {t("input.clear")}
          </button>
        </div>
      </form>
      {pending ? (
        <p role="status" className="muted">
          {t("input.checking")}
        </p>
      ) : null}
      {checked === null ? null : <ResultView checked={checked} />}
    </main>
  );
}
