// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import type { ConfigContext } from "expo/config";
vi.mock("./lib/brand.generated", () => ({ brand: { custom: true, name: "Acme", identity: { mobileSlug: "acme-mobile", mobileBundleId: "org.example.acme", urlScheme: "acme" }, links: {}, wordmark: "" } }));
import createConfig from "./app.config";

afterEach(() => vi.unstubAllEnvs());
it("uses the custom production display name and icon and the configured native identity", () => {
  vi.stubEnv("APP_ENV", "production");
  const config = createConfig({ config: {} } as ConfigContext);
  expect(config.name).toBe("Acme");
  expect(config.icon).toBe("./assets/brand/icon.png");
  expect(config.ios?.bundleIdentifier).toBe("org.example.acme");
  expect(config.scheme).toBe("acme");
  expect(JSON.stringify(config.plugins)).toContain("Allow Acme to access your photos");
});

it("isolates development and staging identities and preserves explicit signing overrides", () => {
  vi.stubEnv("APP_ENV", "staging");
  expect(createConfig({config:{}} as ConfigContext).ios?.bundleIdentifier).toBe("org.example.acme.staging");
  vi.stubEnv("EXPO_BUNDLE_IDENTIFIER_STAGING", "org.company.signed");
  expect(createConfig({config:{}} as ConfigContext).ios?.bundleIdentifier).toBe("org.company.signed");
  vi.stubEnv("APP_ENV", "development");
  expect(createConfig({config:{}} as ConfigContext).ios?.bundleIdentifier).toBe("org.example.acme.dev");
});
