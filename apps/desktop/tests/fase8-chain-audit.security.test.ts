import { describe, expect, it } from "vitest";

interface NodeFsLike {
  existsSync(targetPath: string): boolean;
  readdirSync(directoryPath: string): string[];
  readFileSync(filePath: string, encoding: "utf8"): string;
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

interface NodeProcessLike {
  cwd(): string;
  getBuiltinModule(specifier: "node:fs"): NodeFsLike;
  getBuiltinModule(specifier: "node:path"): NodePathLike;
  getBuiltinModule(specifier: "node:child_process"): NodeChildProcessLike;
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

const desktopRoot = pathModule.resolve(nodeProcess.cwd());
const frontendRepoRoot = pathModule.resolve(desktopRoot, "..", "..");
const chainRepoRoot = pathModule.resolve(
  frontendRepoRoot,
  "..",
  "portofolio-chain",
);
const chainExists = fsModule.existsSync(chainRepoRoot);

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

function gitChainReadOnly(args: string[]): string {
  return childProcessModule.execFileSync(
    "git",
    ["-C", chainRepoRoot, ...args],
    {
      encoding: "utf8",
    },
  );
}

describe.skipIf(!chainExists)(
  "Fase 8.4 and 8.5 security audit (portofolio-chain)",
  () => {
    const workflowsDirectory = pathModule.join(
      chainRepoRoot,
      ".github",
      "workflows",
    );

    it("discovers both ci.yml and release.yml workflows", () => {
      const workflowFiles = listWorkflowFiles(workflowsDirectory);
      const fileNames = workflowFiles.map((filePath) =>
        filePath.split(/[\\/]/).at(-1),
      );
      expect(fileNames).toContain("ci.yml");
      expect(fileNames).toContain("release.yml");
    });

    it("pins every third-party uses reference to a 40-character lowercase hex commit SHA", () => {
      for (const filePath of listWorkflowFiles(workflowsDirectory)) {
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
      for (const filePath of listWorkflowFiles(workflowsDirectory)) {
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
      for (const filePath of listWorkflowFiles(workflowsDirectory)) {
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
      for (const filePath of listWorkflowFiles(workflowsDirectory)) {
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

    it("forbids pull_request_target, private key secrets, and hardcoded credentials in workflows", () => {
      for (const filePath of listWorkflowFiles(workflowsDirectory)) {
        const content = fsModule.readFileSync(filePath, "utf8");
        expect(content.includes("pull_request_target"), filePath).toBe(false);
        expect(content.includes("DEPLOYER_PRIVATE_KEY"), filePath).toBe(false);
        expect(content, filePath).not.toMatch(/0x[0-9a-fA-F]{64}/);

        const secretMatches = content.matchAll(/secrets\.([A-Za-z0-9_]+)/g);
        for (const match of secretMatches) {
          expect(match[1], filePath).toBe("GITHUB_TOKEN");
        }
      }
    });

    it("validates release TAG against a strict semver pattern in both build and publish before packaging or releasing", () => {
      const releaseContent = fsModule.readFileSync(
        pathModule.join(workflowsDirectory, "release.yml"),
        "utf8",
      );
      const jobs = new Map(
        extractJobs(releaseContent).map((job) => [job.name, job]),
      );
      const buildJob = jobs.get("build");
      const publishJob = jobs.get("publish");
      expect(buildJob).toBeDefined();
      expect(publishJob).toBeDefined();

      const buildSteps = buildJob?.steps ?? [];
      const tagCheckStepIndex = buildSteps.findIndex((step) =>
        step.text.includes('[[ "$TAG" =~ '),
      );
      const checkoutStepIndex = buildSteps.findIndex((step) =>
        step.text.includes("actions/checkout@"),
      );
      const packageStepIndex = buildSteps.findIndex((step) =>
        step.text.includes("tar -czf"),
      );
      expect(tagCheckStepIndex).toBeGreaterThanOrEqual(0);
      expect(tagCheckStepIndex).toBeLessThan(checkoutStepIndex);
      expect(tagCheckStepIndex).toBeLessThan(packageStepIndex);

      const publishText = publishJob?.text ?? "";
      const publishGuardIndex = publishText.indexOf('[[ "$TAG" =~ ');
      const publishReleaseIndex = publishText.indexOf("gh release create");
      expect(publishGuardIndex).toBeGreaterThanOrEqual(0);
      expect(publishGuardIndex).toBeLessThan(publishReleaseIndex);

      const buildText = buildJob?.text ?? "";
      const primaryRegexPattern = /\[\[\s*"\$TAG"\s*=~\s*(\S+)\s*\]\]/;
      const leadingZeroRegexPattern =
        /\[\[\s*"\$\{TAG%%-\*\}"\s*=~\s*(\S+)\s*\]\]/;

      const buildPrimaryMatch = primaryRegexPattern.exec(buildText);
      const buildLeadingZeroMatch = leadingZeroRegexPattern.exec(buildText);
      const publishPrimaryMatch = primaryRegexPattern.exec(publishText);
      const publishLeadingZeroMatch = leadingZeroRegexPattern.exec(publishText);

      expect(buildPrimaryMatch).not.toBeNull();
      expect(buildLeadingZeroMatch).not.toBeNull();
      expect(publishPrimaryMatch?.[1]).toBe(buildPrimaryMatch?.[1]);
      expect(publishLeadingZeroMatch?.[1]).toBe(buildLeadingZeroMatch?.[1]);

      const tagPattern = new RegExp(
        buildPrimaryMatch ? buildPrimaryMatch[1] : "^$",
      );
      const leadingZeroPattern = new RegExp(
        buildLeadingZeroMatch ? buildLeadingZeroMatch[1] : "^$",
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
        "v1.0.0#spoofed",
        "v1.0.0/sub",
        "v1.0.0/../../escape",
        "v1.0.0$(id)",
        "v1.0.0;id",
        'v1.0.0" && id',
        "v1.0.0'$(id)'",
        "v1.0.0`id`",
        "v1.0.0,evil",
        "v1.0.0+meta",
        "v1.0.0 --prerelease",
        "v1.0.0 | cat",
        "0.1.0",
        "v1.0",
        "V1.0.0",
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
        expect(isAcceptedTag(tag), `malicious or invalid tag ${tag}`).toBe(
          false,
        );
      }
    });

    it("verifies SHA256SUMS.txt strictly before provenance attestation and draft release creation, with aligned archive assets", () => {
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

      expect(buildJob?.text).toContain("sha256sum ./*.tar.gz");
      expect(publishJob?.text).toContain("release/*.tar.gz");
      expect(publishJob?.text).toContain("release/SHA256SUMS.txt");
      expect(publishJob?.text).toContain("./*.tar.gz SHA256SUMS.txt");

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
      expect(releaseContent).toContain("--draft --verify-tag");
      expect(releaseContent).toContain('gh release create "$TAG"');
    });

    it("runs gitleaks in chain CI on push and pull_request over full history without suppressing failures or broad allowlists", () => {
      const ciContent = fsModule.readFileSync(
        pathModule.join(workflowsDirectory, "ci.yml"),
        "utf8",
      );
      const triggers = extractRootSection(ciContent, "on");
      expect(triggers).toMatch(/^\s+push:/m);
      expect(triggers).toMatch(/^\s+pull_request:/m);
      expect(triggers).not.toMatch(/^\s+workflow_dispatch:/m);

      const gitleaksJob = extractJobs(ciContent).find(
        (job) => job.name === "gitleaks",
      );
      expect(gitleaksJob).toBeDefined();
      expect(gitleaksJob?.text).toMatch(/fetch-depth:\s*0/);
      expect(gitleaksJob?.text).toMatch(/persist-credentials:\s*false/);
      expect(gitleaksJob?.text).toMatch(
        /gitleaks\/gitleaks-action@[0-9a-f]{40}/,
      );
      expect(gitleaksJob?.text).not.toMatch(/continue-on-error:\s*true/);
      expect(gitleaksJob?.text).not.toMatch(/\|\|\s*true/);
      expect(gitleaksJob?.text.includes("set +e")).toBe(false);

      const gitleaksConfigPath = pathModule.join(
        chainRepoRoot,
        ".gitleaks.toml",
      );
      if (fsModule.existsSync(gitleaksConfigPath)) {
        const configContent = fsModule.readFileSync(gitleaksConfigPath, "utf8");
        expect(configContent).not.toMatch(/paths\s*=\s*\[\s*["']\.\*["']\s*\]/);
        expect(configContent).not.toMatch(
          /regexes\s*=\s*\[\s*["']\.\*["']\s*\]/,
        );
      }
      expect(
        fsModule.existsSync(pathModule.join(chainRepoRoot, ".gitleaksignore")),
      ).toBe(false);
    });

    it("covers required .gitignore exclusions without naming agent files", () => {
      const gitignoreContent = fsModule.readFileSync(
        pathModule.join(chainRepoRoot, ".gitignore"),
        "utf8",
      );
      const rules = new Set(
        splitLines(gitignoreContent)
          .map((line) => line.trim())
          .filter((line) => line.length > 0),
      );

      const requiredRules = [
        "out/",
        "cache/",
        "broadcast/",
        ".env",
        ".env.*",
        "!.env.example",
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

    it("tracks no ignored files, no broadcast/cache/out/env artifacts, no agent files, and no private keys", () => {
      const ignoredTracked = gitChainReadOnly([
        "ls-files",
        "-ci",
        "--exclude-standard",
      ]).trim();
      expect(ignoredTracked).toBe("");

      const trackedFiles = splitLines(gitChainReadOnly(["ls-files"])).filter(
        (entry) => entry.length > 0,
      );
      const agentNamePattern = new RegExp(
        encodedAgentFileTerms.map(decodeTerm).join("|"),
        "i",
      );

      for (const trackedPath of trackedFiles) {
        expect(trackedPath).not.toMatch(agentNamePattern);
        expect(trackedPath).not.toMatch(/(^|\/)\.env(\.(?!example$).*)?$/i);
        expect(trackedPath).not.toMatch(/^(?:broadcast|cache|out)\//i);
        if (trackedPath.toLowerCase().endsWith(".md")) {
          expect(trackedPath).toBe("README.md");
        }
      }

      const envExample = fsModule.readFileSync(
        pathModule.join(chainRepoRoot, ".env.example"),
        "utf8",
      );
      expect(envExample).toMatch(/^DEPLOYER_PRIVATE_KEY=\s*$/m);
      expect(envExample).not.toMatch(/0x[0-9a-fA-F]{64}/);

      const deploymentJson = fsModule.readFileSync(
        pathModule.join(chainRepoRoot, "deployments", "998.json"),
        "utf8",
      );
      expect(deploymentJson).not.toMatch(/0x[0-9a-fA-F]{64}/);
      expect(deploymentJson).not.toMatch(/private/i);

      const foundryToml = fsModule.readFileSync(
        pathModule.join(chainRepoRoot, "foundry.toml"),
        "utf8",
      );
      expect(foundryToml).not.toMatch(/0x[0-9a-fA-F]{64}/);
      expect(foundryToml.includes("DEPLOYER_PRIVATE_KEY")).toBe(false);
    });

    it("keeps README.md free of AI tool names, local paths, personal balances, private keys, mnemonics, and owner coin lists", () => {
      const readmeContent = fsModule.readFileSync(
        pathModule.join(chainRepoRoot, "README.md"),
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
      expect(readmeContent).not.toMatch(
        /DEPLOYER_PRIVATE_KEY\s*=\s*["']?(?:0x)?[0-9a-fA-F]{32,}/,
      );

      expect(readmeContent).not.toMatch(/\$\s?\d[\d,.]*/);
      expect(readmeContent).not.toMatch(/\b(?:Rp|IDR)\s*\d[\d,.]*/i);

      const tickerMatches = readmeContent.match(
        /\b(?:BTC|ETH|SOL|SUI|UNI|TAO|WLD|XVS|AVAX|ARB|OP|DOGE|XRP|ADA|DOT|LINK|MATIC|POL|ALGO|XAUT)\b/g,
      );
      expect(tickerMatches).toBeNull();

      const deployment = JSON.parse(
        fsModule.readFileSync(
          pathModule.join(chainRepoRoot, "deployments", "998.json"),
          "utf8",
        ),
      ) as { address?: string };
      expect(deployment.address).toBeDefined();
      expect(readmeContent).toContain(deployment.address ?? "");
    });
  },
);
