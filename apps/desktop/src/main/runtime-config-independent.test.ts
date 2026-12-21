// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("electron", () => ({ app: { getPath: () => "/private/tmp" } }));
vi.mock("../shared/brand.generated", () => ({ brand: { name: "Example", deployment: { independent: true, services: { apiUrl: "", wsUrl: "", appUrl: "" } } } }));
import { desktopConfigPath, loadRuntimeConfig } from "./runtime-config-loader";
import { parseRuntimeConfig } from "../shared/runtime-config";

it("blocks startup when an independent deployment has no service configuration", async () => {
  const result = await loadRuntimeConfig({ isDev: false, env: {}, configPath: "/private/tmp/nonexistent-cangming-runtime-config/desktop.json" });
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.message).toContain("Official service fallback is disabled");
});
it("rejects official overrides and accepts the own deployment", () => {
  expect(() => parseRuntimeConfig(JSON.stringify({ schemaVersion: 1, apiUrl: "https://api.multica.ai" }))).toThrow("Official service endpoints");
  expect(parseRuntimeConfig(JSON.stringify({ schemaVersion: 1, apiUrl: "https://api.example.test", appUrl: "https://app.example.test" })).apiUrl).toBe("https://api.example.test");
});

it("uses an independent runtime configuration directory", () => {
  expect(desktopConfigPath()).toBe("/private/tmp/.Example/desktop.json");
});
