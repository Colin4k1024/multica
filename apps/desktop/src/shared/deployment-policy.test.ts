// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("./brand.generated", () => ({ brand: { deployment: { independent: true, services: { apiUrl: "https://api.example.test", wsUrl: "wss://api.example.test/ws" } }, links: {} } }));
import { allowsDeploymentURL } from "./deployment-policy";

it("blocks official, unconfigured, and redirect destinations while allowing own endpoints", () => {
  expect(allowsDeploymentURL("https://api.example.test/api/me")).toBe(true);
  expect(allowsDeploymentURL("wss://api.example.test/ws")).toBe(true);
  expect(allowsDeploymentURL("https://api.multica.ai", ["https://api.multica.ai"])).toBe(false);
  expect(allowsDeploymentURL("https://github.com/multica-ai/multica/releases")).toBe(false);
  expect(allowsDeploymentURL("https://unconfigured.example.test")).toBe(false);
  expect(allowsDeploymentURL("https://runtime.example.test", ["https://runtime.example.test"])).toBe(true);
});
