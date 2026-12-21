// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("./brand.generated", () => ({brand: {identity: {urlScheme: "example-brand"}}}));
import { parseAppConnectDeepLink } from "./app-connect-deep-link";
import { parseIssueDeepLink } from "./issue-deep-link";

it("accepts the configured app callback scheme and rejects other products", () => {
  expect(parseAppConnectDeepLink("example-brand://apps/callback?app_connected=github")?.kind).toBe("connected");
  expect(parseAppConnectDeepLink("multica://apps/callback?app_connected=github")).toBeNull();
  expect(parseAppConnectDeepLink("other://apps/callback?app_connected=github")).toBeNull();
});
it("keeps destination validation after changing the product scheme", () => {
  expect(parseIssueDeepLink("multica://open/issue?url=https://example.com/team/issues/ABC-1", "https://example.com")).toBeNull();
  expect(parseIssueDeepLink("example-brand://open/issue?url=https://other.example/team/issues/ABC-1", "https://example.com")).toEqual({kind:"other-instance"});
});
