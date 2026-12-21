// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("./brand.generated", () => ({ brand: { deployment: { independent: true, services: { apiUrl: "" } } } }));
import { deploymentApiUrl } from "./service-url";
it("requires an own endpoint and rejects inherited official production endpoints", () => {
  expect(deploymentApiUrl()).toBeUndefined();
  expect(() => deploymentApiUrl("https://api.multica.ai")).toThrow();
  expect(deploymentApiUrl("https://api.example.test")).toBe("https://api.example.test");
});
