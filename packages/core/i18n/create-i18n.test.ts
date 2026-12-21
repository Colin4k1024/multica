// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
const configuration = vi.hoisted(() => ({ name: "星河", links: { support: "" } }));
vi.mock("../brand/generated", () => ({ brand: configuration }));
afterEach(() => { configuration.links.support = ""; });
import { createI18n } from "./create-i18n";

it("supplies the deployment name without requiring it in every translated sentence", () => {
  const instance = createI18n("en", {
    en: { auth: { named: "Welcome to {{brandName}}, {{email}}", unnamed: "Welcome, {{email}}" } },
  });
  expect(instance.t("auth:named", { email: "person@example.com" })).toBe("Welcome to 星河, person@example.com");
  expect(instance.t("auth:unnamed", { email: "person@example.com" })).toBe("Welcome, person@example.com");
});

it("uses the configured support contact and an administrator fallback", () => {
  const resources = {en:{common:{help:"Contact {{supportContact}}"}}};
  expect(createI18n("en", resources).t("common:help")).toBe("Contact your deployment administrator");
  configuration.links.support = "mailto:help@example.com";
  expect(createI18n("en", resources).t("common:help")).toBe("Contact help@example.com");
});
