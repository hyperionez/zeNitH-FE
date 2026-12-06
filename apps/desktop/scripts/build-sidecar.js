import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const desktop = dirname(dirname(fileURLToPath(import.meta.url)));
const manifest = readFileSync(join(desktop, "src-tauri", "Cargo.toml"), "utf8");
const toolchainFile = readFileSync(
  join(desktop, "..", "..", "rust-toolchain.toml"),
  "utf8",
);

function capture(source, pattern, what) {
  const match = pattern.exec(source);
  if (match?.[1] === undefined) {
    throw new Error(`${what} not found`);
  }
  return match[1];
}

const repository = capture(
  manifest,
  /^ledger-app = \{ git = "([^"]+)"/m,
  "backend repository",
);
const tag = capture(
  manifest,
  /^ledger-app = \{ git = "[^"]+", tag = "([^"]+)" \}/m,
  "backend tag",
);
const toolchain = capture(
  toolchainFile,
  /^channel = "([^"]+)"/m,
  "rust toolchain",
);
const workDir = join(tmpdir(), "zenith-ledger-mcp");
const environment = { ...process.env, CARGO_NET_GIT_FETCH_WITH_CLI: "true" };
mkdirSync(workDir, { recursive: true });

const host = capture(
  execFileSync("rustc", [`+${toolchain}`, "-vV"], {
    cwd: workDir,
    encoding: "utf8",
    env: environment,
  }),
  /^host: (\S+)$/m,
  "rust host triple",
);

execFileSync(
  "cargo",
  [
    `+${toolchain}`,
    "install",
    "--git",
    repository,
    "--tag",
    tag,
    "--locked",
    "--force",
    "--root",
    workDir,
    "ledger-mcp",
  ],
  { cwd: workDir, stdio: "inherit", env: environment },
);

const extension = process.platform === "win32" ? ".exe" : "";
const binaries = join(desktop, "src-tauri", "binaries");
mkdirSync(binaries, { recursive: true });
copyFileSync(
  join(workDir, "bin", `ledger-mcp${extension}`),
  join(binaries, `ledger-mcp-${host}${extension}`),
);
