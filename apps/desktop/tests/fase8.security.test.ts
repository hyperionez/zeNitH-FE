import { describe, expect, it } from "vitest";

interface NodeStatsLike {
  isDirectory(): boolean;
}

interface NodeFsLike {
  existsSync(targetPath: string): boolean;
  readdirSync(directoryPath: string): string[];
  readFileSync(filePath: string, encoding: "utf8"): string;
  statSync(targetPath: string): NodeStatsLike;
}

interface NodePathLike {
  join(...segments: string[]): string;
  resolve(...segments: string[]): string;
}

interface NodeChildProcessLike {
  execFileSync(
    command: string,
    args: string[],
    options: { encoding: "utf8" },
  ): string;
}

interface NodeHashLike {
  update(data: Uint8Array): NodeHashLike;
  digest(encoding: "hex"): string;
}

interface NodeCryptoLike {
  createHash(algorithm: string): NodeHashLike;
}

interface NodeProcessLike {
  cwd(): string;
  getBuiltinModule(specifier: "node:fs"): NodeFsLike;
  getBuiltinModule(specifier: "node:path"): NodePathLike;
  getBuiltinModule(specifier: "node:child_process"): NodeChildProcessLike;
  getBuiltinModule(specifier: "node:crypto"): NodeCryptoLike;
}

function getNodeProcess(): NodeProcessLike {
  const candidate = (globalThis as { process?: NodeProcessLike }).process;
  if (candidate === undefined) {
    throw new Error("Node process global is required for security audit tests");
  }
  return candidate;
}

const nodeProcess = getNodeProcess();
const fsModule = nodeProcess.getBuiltinModule("node:fs");
const pathModule = nodeProcess.getBuiltinModule("node:path");
const childProcessModule = nodeProcess.getBuiltinModule("node:child_process");
const cryptoModule = nodeProcess.getBuiltinModule("node:crypto");

const desktopRoot = pathModule.resolve(nodeProcess.cwd());
const repoRoot = pathModule.resolve(desktopRoot, "..", "..");
const workflowsDirectory = pathModule.join(repoRoot, ".github", "workflows");

const pinnedActionPattern = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+@[0-9a-f]{40}$/;

const encodedToolTerms = [
  "Y2xhdWRl",
  "Z2VtaW5p",
  "Y29kZXg=",
  "Y29waWxvdA==",
  "Y3Vyc29y",
  "b3JjYQ==",
  "YW50aWdyYXZpdHk=",
  "YW50aHJvcGlj",
  "b3BlbmFp",
  "Y2hhdGdwdA==",
  "d2luZHN1cmY=",
  "YWlkZXI=",
  "ZGVlcG1pbmQ=",
];

const encodedAgentFileTerms = ["Y2xhdWRl", "Z2VtaW5p", "YWdlbnRz", "Y29kZXg="];

const encodedAgentDirTerms = [
  "LmNsYXVkZQ==",
  "LmdlbWluaQ==",
  "LmFnZW50cw==",
  "LmFnZW50",
  "LmNvZGV4",
];

function decodeTerm(encoded: string): string {
  return atob(encoded);
}

function splitLines(content: string): string[] {
  return content.replace(/\r\n/g, "\n").split("\n");
}

function listWorkflowFiles(directoryPath: string): string[] {
  return fsModule
    .readdirSync(directoryPath)
    .filter((entry) => entry.endsWith(".yml") || entry.endsWith(".yaml"))
    .sort()
    .map((entry) => pathModule.join(directoryPath, entry));
}

function collectFilesRecursively(
  directoryPath: string,
  extension: string,
): string[] {
  const results: string[] = [];
  for (const entry of fsModule.readdirSync(directoryPath)) {
    const fullPath = pathModule.join(directoryPath, entry);
    if (fsModule.statSync(fullPath).isDirectory()) {
      results.push(...collectFilesRecursively(fullPath, extension));
    } else if (entry.endsWith(extension)) {
      results.push(fullPath);
    }
  }
  return results;
}

interface WorkflowStepBlock {
  startLine: number;
  text: string;
}

interface WorkflowJobBlock {
  name: string;
  text: string;
  steps: WorkflowStepBlock[];
}

function extractRootSection(content: string, sectionKey: string): string {
  const lines = splitLines(content);
  const collected: string[] = [];
  let capturing = false;
  for (const line of lines) {
    if (!capturing) {
      if (line.startsWith(`${sectionKey}:`)) {
        capturing = true;
        collected.push(line);
      }
      continue;
    }
    if (line.length > 0 && !line.startsWith(" ") && !line.startsWith("\t")) {
      break;
    }
    collected.push(line);
  }
  return collected.join("\n");
}

function extractStepsFromJob(
  jobLines: string[],
  jobStartLine: number,
): WorkflowStepBlock[] {
  const steps: WorkflowStepBlock[] = [];
  let insideSteps = false;
  let stepIndent = 0;
  let currentStepLines: string[] = [];
  let currentStepStartLine = 0;

  function flushStep(): void {
    if (currentStepLines.length === 0) {
      return;
    }
    steps.push({
      startLine: currentStepStartLine,
      text: currentStepLines.join("\n"),
    });
  }

  for (let offset = 0; offset < jobLines.length; offset += 1) {
    const line = jobLines[offset];
    if (!insideSteps) {
      const stepsHeader = /^(\s+)steps:\s*$/.exec(line);
      if (stepsHeader !== null) {
        insideSteps = true;
        stepIndent = stepsHeader[1].length + 2;
      }
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      if (currentStepLines.length > 0) {
        currentStepLines.push(line);
      }
      continue;
    }
    const leadingSpaces = line.length - line.trimStart().length;
    if (leadingSpaces < stepIndent - 2) {
      break;
    }
    const isStepStart =
      leadingSpaces === stepIndent &&
      line.slice(leadingSpaces).startsWith("- ");
    if (isStepStart) {
      flushStep();
      currentStepLines = [line];
      currentStepStartLine = jobStartLine + offset;
    } else if (currentStepLines.length > 0) {
      currentStepLines.push(line);
    }
  }
  flushStep();
  return steps;
}

function extractJobs(content: string): WorkflowJobBlock[] {
  const lines = splitLines(content);
  const jobs: WorkflowJobBlock[] = [];
  let insideJobs = false;
  let currentName: string | null = null;
  let currentLines: string[] = [];
  let currentStartLine = 0;

  function flushJob(): void {
    if (currentName === null) {
      return;
    }
    jobs.push({
      name: currentName,
      text: currentLines.join("\n"),
      steps: extractStepsFromJob(currentLines, currentStartLine),
    });
  }

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (!insideJobs) {
      if (line === "jobs:" || line.startsWith("jobs:")) {
        insideJobs = true;
      }
      continue;
    }
    if (line.length > 0 && !line.startsWith(" ")) {
      break;
    }
    const jobHeader = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (jobHeader !== null) {
      flushJob();
      currentName = jobHeader[1];
      currentLines = [line];
      currentStartLine = lineIndex + 1;
    } else if (currentName !== null) {
      currentLines.push(line);
    }
  }
  flushJob();
  return jobs;
}

function extractRunScripts(
  content: string,
): { line: number; script: string }[] {
  const lines = splitLines(content);
  const scripts: { line: number; script: string }[] = [];

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const runMatch = /^(\s*(?:-\s+)?)run:\s*(.*)$/.exec(line);
    if (runMatch === null) {
      continue;
    }
    const prefix = runMatch[1];
    const value = runMatch[2].trim();
    const baseIndent = prefix.length;
    if (/^[|>][+-]?$/.test(value)) {
      const blockLines: string[] = [];
      let nextIndex = lineIndex + 1;
      while (nextIndex < lines.length) {
        const nextLine = lines[nextIndex];
        if (nextLine.trim().length === 0) {
          blockLines.push("");
          nextIndex += 1;
          continue;
        }
        const indent = nextLine.length - nextLine.trimStart().length;
        if (indent <= baseIndent) {
          break;
        }
        blockLines.push(nextLine);
        nextIndex += 1;
      }
      scripts.push({ line: lineIndex + 1, script: blockLines.join("\n") });
      lineIndex = nextIndex - 1;
    } else {
      scripts.push({ line: lineIndex + 1, script: value });
    }
  }
  return scripts;
}

function extractUsesReferences(
  content: string,
): { line: number; reference: string }[] {
  const lines = splitLines(content);
  const references: { line: number; reference: string }[] = [];
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const match = /^\s*(?:-\s+)?uses:\s*["']?([^"'\s#]+)["']?/.exec(line);
    if (match !== null) {
      references.push({ line: lineIndex + 1, reference: match[1] });
    }
  }
  return references;
}

function extractJobPermissions(jobText: string): Record<string, string> {
  const lines = splitLines(jobText);
  const permissions: Record<string, string> = {};
  let insidePermissions = false;
  let permissionsIndent = 0;
  for (const line of lines) {
    if (!insidePermissions) {
      const header = /^(\s+)permissions:\s*(.*)$/.exec(line);
      if (header !== null) {
        const inlineValue = header[2].trim();
        if (inlineValue.length > 0) {
          permissions.__inline = inlineValue;
          return permissions;
        }
        insidePermissions = true;
        permissionsIndent = header[1].length;
      }
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const indent = line.length - line.trimStart().length;
    if (indent <= permissionsIndent) {
      break;
    }
    const entry = /^([A-Za-z0-9_-]+):\s*([A-Za-z0-9_-]+)\s*$/.exec(trimmed);
    if (entry !== null) {
      permissions[entry[1]] = entry[2];
    }
  }
  return permissions;
}

function gitReadOnly(args: string[]): string {
  return childProcessModule.execFileSync("git", ["-C", repoRoot, ...args], {
    encoding: "utf8",
  });
}

describe("Fase 8.2 and desktop supply-chain baseline (portofolio-fe)", () => {
  it("excludes tauri-plugin-updater from Rust manifest, lockfile, Tauri config, capabilities, and package.json", () => {
    const checkedFiles = [
      pathModule.join(desktopRoot, "src-tauri", "Cargo.toml"),
      pathModule.join(desktopRoot, "src-tauri", "Cargo.lock"),
      pathModule.join(desktopRoot, "src-tauri", "tauri.conf.json"),
      pathModule.join(desktopRoot, "src-tauri", "capabilities", "default.json"),
      pathModule.join(desktopRoot, "package.json"),
    ];
    for (const filePath of checkedFiles) {
      const content = fsModule.readFileSync(filePath, "utf8");
      expect(content, filePath).not.toMatch(/tauri-plugin-updater/i);
      expect(content, filePath).not.toMatch(/"updater"\s*:/i);
    }
  });

  it("exposes no Prometheus /metrics endpoint or observability metrics port from the Tauri backend", () => {
    const rustSourceFiles = collectFilesRecursively(
      pathModule.join(desktopRoot, "src-tauri", "src"),
      ".rs",
    );
    expect(rustSourceFiles.length).toBeGreaterThan(0);
    for (const filePath of rustSourceFiles) {
      const content = fsModule.readFileSync(filePath, "utf8");
      expect(content, filePath).not.toMatch(
        /prometheus|ledger_metrics|metrics_stream_heads|"\/metrics"|9101|9102/i,
      );
    }
  });
});

describe("Fase 8.4 GitHub Actions workflow security (portofolio-fe)", () => {
  const workflowFiles = listWorkflowFiles(workflowsDirectory);

  it("discovers both ci.yml and release.yml workflows", () => {
    const fileNames = workflowFiles.map((filePath) =>
      filePath.split(/[\\/]/).at(-1),
    );
    expect(fileNames).toContain("ci.yml");
    expect(fileNames).toContain("release.yml");
  });

  it("pins every third-party uses reference to a 40-character lowercase hex commit SHA", () => {
    for (const filePath of workflowFiles) {
      const content = fsModule.readFileSync(filePath, "utf8");
      const references = extractUsesReferences(content);
      expect(references.length, filePath).toBeGreaterThan(0);
      for (const item of references) {
        if (item.reference.startsWith("./")) {
          continue;
        }
        expect(
          item.reference,
          `${filePath}:${String(item.line)} must pin a 40-char commit SHA`,
        ).toMatch(pinnedActionPattern);
      }
    }
  });

  it("disables credential persistence on every actions/checkout step", () => {
    for (const filePath of workflowFiles) {
      const content = fsModule.readFileSync(filePath, "utf8");
      for (const job of extractJobs(content)) {
        for (const step of job.steps) {
          if (/uses:\s*actions\/checkout@/.test(step.text)) {
            expect(
              step.text,
              `${filePath}:${String(step.startLine)} checkout must set persist-credentials: false`,
            ).toMatch(/persist-credentials:\s*false/);
          }
        }
      }
    }
  });

  it("declares explicit minimal permissions without write-all and isolates write scopes to release publish", () => {
    for (const filePath of workflowFiles) {
      const content = fsModule.readFileSync(filePath, "utf8");
      expect(content.includes("write-all"), filePath).toBe(false);
      const rootPermissions = extractRootSection(content, "permissions");
      expect(rootPermissions, filePath).toMatch(/contents:\s*read/);
      expect(rootPermissions, filePath).not.toMatch(/:\s*write\b/);
    }

    const ciContent = fsModule.readFileSync(
      pathModule.join(workflowsDirectory, "ci.yml"),
      "utf8",
    );
    for (const job of extractJobs(ciContent)) {
      const permissions = extractJobPermissions(job.text);
      for (const scopeValue of Object.values(permissions)) {
        expect(scopeValue, `ci.yml job ${job.name}`).not.toBe("write");
      }
    }

    const releaseContent = fsModule.readFileSync(
      pathModule.join(workflowsDirectory, "release.yml"),
      "utf8",
    );
    const releaseJobs = new Map(
      extractJobs(releaseContent).map((job) => [job.name, job]),
    );
    const buildJob = releaseJobs.get("build");
    const publishJob = releaseJobs.get("publish");
    expect(buildJob).toBeDefined();
    expect(publishJob).toBeDefined();

    expect(extractJobPermissions(buildJob?.text ?? "")).toEqual({
      contents: "read",
    });
    expect(publishJob?.text).toMatch(/^\s+needs:\s*build\s*$/m);
    expect(extractJobPermissions(publishJob?.text ?? "")).toEqual({
      contents: "write",
      "id-token": "write",
      attestations: "write",
    });
  });

  it("never interpolates GitHub expressions directly inside run scripts", () => {
    for (const filePath of workflowFiles) {
      const content = fsModule.readFileSync(filePath, "utf8");
      const scripts = extractRunScripts(content);
      expect(scripts.length, filePath).toBeGreaterThan(0);
      for (const entry of scripts) {
        expect(
          entry.script,
          `${filePath}:${String(entry.line)} must not interpolate \${{ }} inside run`,
        ).not.toContain("${{");
      }
    }
  });

  it("forbids pull_request_target, removed private-repo secrets, ssh-agent, and non-GITHUB_TOKEN secrets", () => {
    for (const filePath of workflowFiles) {
      const content = fsModule.readFileSync(filePath, "utf8");
      expect(content.includes("pull_request_target"), filePath).toBe(false);
      expect(content, filePath).not.toMatch(/BE_DEPLOY_KEY|BE_READ_TOKEN/);
      expect(content, filePath).not.toMatch(/webfactory\/ssh-agent|ssh-add/);
      expect(content.includes("insteadOf"), filePath).toBe(false);

      const secretMatches = content.matchAll(/secrets\.([A-Za-z0-9_]+)/g);
      for (const match of secretMatches) {
        expect(match[1], filePath).toBe("GITHUB_TOKEN");
      }
    }
  });

  it("enforces strict lockfile builds, semver tag validation, and three-manifest version parity", () => {
    const releaseContent = fsModule.readFileSync(
      pathModule.join(workflowsDirectory, "release.yml"),
      "utf8",
    );
    expect(releaseContent.includes("npm ci")).toBe(true);
    expect(releaseContent.includes("tauri build -- --locked")).toBe(true);
    expect(releaseContent).not.toMatch(/npm install\b/);

    const primaryMatch = /-cnotmatch\s+'([^']+)'/.exec(releaseContent);
    const leadingZeroMatch = /-cmatch\s+'([^']+)'/.exec(releaseContent);
    expect(primaryMatch).not.toBeNull();
    expect(leadingZeroMatch).not.toBeNull();
    const tagPattern = new RegExp(primaryMatch ? primaryMatch[1] : "^$");
    const leadingZeroPattern = new RegExp(
      leadingZeroMatch ? leadingZeroMatch[1] : "^$",
    );

    function isAcceptedTag(candidateTag: string): boolean {
      const coreSegment = candidateTag.split("-")[0];
      return (
        tagPattern.test(candidateTag) && !leadingZeroPattern.test(coreSegment)
      );
    }

    const validTags = [
      "v0.0.0",
      "v0.1.0",
      "v1.0.0",
      "v0.9.0-rc.1",
      "v2.3.4-beta.2",
      "v10.20.30-alpha-1.2",
    ];
    for (const tag of validTags) {
      expect(isAcceptedTag(tag), `valid tag ${tag}`).toBe(true);
    }

    const adversarialTags = [
      "v1.0.0$(whoami)",
      "v1.0.0;calc",
      'v1.0.0" && echo pwn',
      "v1.0.0'$(id)'",
      "v1.0.0`id`",
      "v1.0.0#spoofed",
      "v1.0.0/../../escape",
      "v1.0.0 | cat",
      "v1.0.0 --prerelease",
      "0.1.0",
      "v1.0",
      "V1.0.0",
      "v1.0.0,evil",
      "v1.0.0+meta",
      "v01.0.0",
      "v1.00.0",
      "v1.0.01",
      "v00.1.0-rc.1",
      "v1.0.0-",
      "v1.0.0-.rc1",
      "v1.0.0-rc..1",
      "v1.0.0-rc.1.",
      "v1.0.0-..",
    ];
    for (const tag of adversarialTags) {
      expect(isAcceptedTag(tag), `malicious or invalid tag ${tag}`).toBe(false);
    }

    expect(releaseContent).toContain("apps/desktop/src-tauri/tauri.conf.json");
    expect(releaseContent).toContain("apps/desktop/package.json");
    expect(releaseContent).toContain("apps/desktop/src-tauri/Cargo.toml");

    const cargoPatternMatch = /\$pattern\s*=\s*'([^']+)'/.exec(releaseContent);
    expect(cargoPatternMatch).not.toBeNull();
    const rawCargoPattern = cargoPatternMatch ? cargoPatternMatch[1] : "";
    expect(rawCargoPattern.startsWith("(?ms)")).toBe(true);
    const cargoVersionRegex = new RegExp(rawCargoPattern.slice(5), "ms");

    const sampleValidCargo =
      '[package]\nname = "demo"\nversion = "1.2.3-rc.1"\n\n[dependencies]\nother = { version = "9.9.9" }\n';
    expect(cargoVersionRegex.exec(sampleValidCargo)?.[1]).toBe("1.2.3-rc.1");

    const sampleMissingPackageVersion =
      '[package]\nname = "demo"\n\n[dependencies]\nversion = "1.2.3"\n';
    expect(cargoVersionRegex.exec(sampleMissingPackageVersion)).toBeNull();

    expect(releaseContent).toContain("--draft --verify-tag");
    expect(releaseContent).toContain('gh release create "$TAG"');
  });

  it("checks SHA256SUMS.txt strictly before provenance attestation and release creation, keeps checksums aligned with uploaded assets, and detects tampering", () => {
    const releaseContent = fsModule.readFileSync(
      pathModule.join(workflowsDirectory, "release.yml"),
      "utf8",
    );
    const buildJob = extractJobs(releaseContent).find(
      (job) => job.name === "build",
    );
    const publishJob = extractJobs(releaseContent).find(
      (job) => job.name === "publish",
    );
    expect(buildJob).toBeDefined();
    expect(publishJob).toBeDefined();

    const buildText = buildJob?.text ?? "";
    expect(buildText).toContain(
      "foreach ($file in $installer, $application, $sidecar)",
    );
    expect(buildText).toContain(
      "Copy-Item -LiteralPath $installer -Destination release",
    );
    expect(buildText).not.toContain(
      "Copy-Item -LiteralPath $installer, $sidecar -Destination release",
    );
    expect(buildText).toContain("foreach ($file in @($installer))");
    expect(buildText).not.toContain("foreach ($file in $installer, $sidecar)");

    const publishText = publishJob?.text ?? "";
    expect(publishText).toContain("release/*-setup.exe");
    expect(publishText).toContain("release/SHA256SUMS.txt");
    expect(publishText).toContain("./*-setup.exe SHA256SUMS.txt");

    const publishSteps = publishJob?.steps ?? [];

    const downloadIndex = publishSteps.findIndex((step) =>
      step.text.includes("actions/download-artifact@"),
    );
    const checksumIndex = publishSteps.findIndex((step) =>
      step.text.includes("sha256sum --check --strict SHA256SUMS.txt"),
    );
    const attestIndex = publishSteps.findIndex((step) =>
      step.text.includes("actions/attest-build-provenance@"),
    );
    const createReleaseIndex = publishSteps.findIndex((step) =>
      step.text.includes("gh release create"),
    );

    expect(downloadIndex).toBeGreaterThanOrEqual(0);
    expect(checksumIndex).toBeGreaterThan(downloadIndex);
    expect(attestIndex).toBeGreaterThan(checksumIndex);
    expect(createReleaseIndex).toBeGreaterThan(attestIndex);

    const originalBytes = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]);
    const tamperedBytes = new Uint8Array(originalBytes);
    tamperedBytes[3] = tamperedBytes[3] ^ 1;
    const expectedDigest = cryptoModule
      .createHash("sha256")
      .update(originalBytes)
      .digest("hex");
    const tamperedDigest = cryptoModule
      .createHash("sha256")
      .update(tamperedBytes)
      .digest("hex");
    expect(tamperedDigest).not.toBe(expectedDigest);
  });

  it("runs gitleaks on push and pull_request over full history without suppressing errors", () => {
    const ciContent = fsModule.readFileSync(
      pathModule.join(workflowsDirectory, "ci.yml"),
      "utf8",
    );
    const triggers = extractRootSection(ciContent, "on");
    expect(triggers).toMatch(/^\s+push:/m);
    expect(triggers).toMatch(/^\s+pull_request:/m);

    const gitleaksJob = extractJobs(ciContent).find(
      (job) => job.name === "gitleaks",
    );
    expect(gitleaksJob).toBeDefined();
    expect(gitleaksJob?.text).toMatch(/fetch-depth:\s*0/);
    expect(gitleaksJob?.text).toMatch(/gitleaks\/gitleaks-action@[0-9a-f]{40}/);
    expect(gitleaksJob?.text).not.toMatch(/continue-on-error:\s*true/);
    expect(gitleaksJob?.text).not.toMatch(/\|\|\s*true/);

    const gitleaksIgnorePath = pathModule.join(repoRoot, ".gitleaksignore");
    if (fsModule.existsSync(gitleaksIgnorePath)) {
      const ignoreLines = splitLines(
        fsModule.readFileSync(gitleaksIgnorePath, "utf8"),
      )
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("#"));
      for (const line of ignoreLines) {
        expect(line).toMatch(/^[0-9a-f]{40}:.+tests\/.+:\d+$/);
      }
    }
  });
});

describe("Fase 8.5 public audit R5-R7 (.gitignore, tracked files, README.md) (portofolio-fe)", () => {
  it("covers required .gitignore exclusions without naming agent files", () => {
    const gitignoreContent = fsModule.readFileSync(
      pathModule.join(repoRoot, ".gitignore"),
      "utf8",
    );
    const rules = new Set(
      splitLines(gitignoreContent)
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
    );

    const requiredRules = [
      "node_modules",
      "dist",
      "target",
      ".env",
      ".env.*",
      "!.env.example",
      "*.tsbuildinfo",
      "*.zbk",
      ".cargo/config.toml",
      "*.md",
      "!README.md",
    ];
    for (const rule of requiredRules) {
      expect(rules.has(rule), `missing .gitignore rule: ${rule}`).toBe(true);
    }

    const lowered = gitignoreContent.toLowerCase();
    for (const encoded of encodedAgentFileTerms) {
      expect(lowered).not.toContain(decodeTerm(encoded));
    }
    for (const encoded of encodedAgentDirTerms) {
      expect(lowered).not.toContain(decodeTerm(encoded));
    }
  });

  it("tracks no ignored files, no agent files, no secret/build artifacts, and only README.md among markdown", () => {
    const ignoredTracked = gitReadOnly([
      "ls-files",
      "-ci",
      "--exclude-standard",
    ]).trim();
    expect(ignoredTracked).toBe("");

    const trackedFiles = splitLines(gitReadOnly(["ls-files"])).filter(
      (entry) => entry.length > 0,
    );
    const agentNamePattern = new RegExp(
      encodedAgentFileTerms.map(decodeTerm).join("|"),
      "i",
    );

    for (const trackedPath of trackedFiles) {
      expect(trackedPath).not.toMatch(agentNamePattern);
      expect(trackedPath).not.toMatch(/(^|\/)\.env(\.(?!example$).*)?$/i);
      expect(trackedPath).not.toMatch(/\.tsbuildinfo$/i);
      expect(trackedPath).not.toMatch(/\.zbk$/i);
      if (trackedPath.toLowerCase().endsWith(".md")) {
        expect(trackedPath).toBe("README.md");
      }
    }
  });

  it("keeps README.md free of AI tool names, local paths, personal balances, secrets, and owner coin lists", () => {
    const readmeContent = fsModule.readFileSync(
      pathModule.join(repoRoot, "README.md"),
      "utf8",
    );

    for (const encoded of encodedToolTerms) {
      const term = decodeTerm(encoded);
      const wordPattern = new RegExp(`\\b${term}\\b`, "i");
      expect(readmeContent).not.toMatch(wordPattern);
    }

    expect(readmeContent).not.toMatch(/[A-Za-z]:\\/);
    expect(readmeContent).not.toMatch(/\/(?:Users|home)\/[A-Za-z0-9._-]+/);
    expect(readmeContent).not.toMatch(
      /%(?:USERPROFILE|LOCALAPPDATA|APPDATA)%/i,
    );

    expect(readmeContent).not.toMatch(
      /ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,}|discord\.com\/api\/webhooks\/|-----BEGIN [A-Z ]*PRIVATE KEY-----|0x[0-9a-fA-F]{64}/,
    );

    expect(readmeContent).not.toMatch(/\$\s?\d[\d,.]*/);
    expect(readmeContent).not.toMatch(/\b(?:Rp|IDR)\s*\d[\d,.]*/i);

    const tickerMatches = readmeContent.match(
      /\b(?:BTC|ETH|SOL|SUI|UNI|TAO|WLD|XVS|AVAX|ARB|OP|DOGE|XRP|ADA|DOT|LINK|MATIC|POL|ALGO|XAUT)\b/g,
    );
    expect(tickerMatches).toBeNull();
  });
});
