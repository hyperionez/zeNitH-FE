import { describe, expect, it } from "vitest";
import tauriConfigSource from "../src-tauri/tauri.conf.json?raw";

interface TauriConfig {
  productName: string;
  identifier: string;
  app: { security: { csp: Record<string, string> } };
  bundle: {
    active: boolean;
    targets: unknown;
    windows?: { nsis?: { installMode?: string } };
  };
}

const tauriConfig = JSON.parse(tauriConfigSource) as TauriConfig;
const capabilitySources = import.meta.glob<string>(
  "../src-tauri/capabilities/*.json",
  { query: "?raw", import: "default", eager: true },
);

describe("release configuration", () => {
  it("keeps the app identity that the stored settings and secrets depend on", () => {
    expect(tauriConfig.productName).toBe("zeNitH");
    expect(tauriConfig.identifier).toBe("id.zenith.ledger");
  });

  it("builds only a per-user NSIS installer", () => {
    expect(tauriConfig.bundle.active).toBe(true);
    expect(tauriConfig.bundle.targets).toEqual(["nsis"]);
    expect(tauriConfig.bundle.windows?.nsis?.installMode).toBe("currentUser");
  });

  it("keeps exactly the strict content security policy", () => {
    expect(tauriConfig.app.security.csp).toEqual({
      "default-src": "'self'",
      "connect-src": "ipc: http://ipc.localhost",
      "base-uri": "'none'",
      "form-action": "'none'",
      "object-src": "'none'",
    });
  });

  it("grants only the main window and only the core permissions", () => {
    expect(Object.keys(capabilitySources)).toEqual([
      "../src-tauri/capabilities/default.json",
    ]);
    const capability = JSON.parse(
      capabilitySources["../src-tauri/capabilities/default.json"] ?? "{}",
    ) as { windows: unknown; permissions: unknown };
    expect(capability.windows).toEqual(["main"]);
    expect(capability.permissions).toEqual(["core:default"]);
  });
});
