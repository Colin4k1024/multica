import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider } from "@multica/core/i18n/react";
import enAuth from "../locales/en/auth.json";
vi.mock("@multica/core/auth", () => ({ useAuthStore: (selector: (value: unknown) => unknown) => selector({ expired: false, accessNotAllowed: false }) }));
vi.mock("@multica/core/config", () => ({ useConfigStore: (selector: (value: unknown) => unknown) => selector({ daemonSetupTarget: "self_host" }) }));
vi.mock("@multica/core/brand", () => ({ brand: { name: "Example", deployment: { independent: true, services: {}, features: { googleLogin: false, emailLogin: false } }, links: {} } }));
import { LoginPage } from "./login-page";

it("shows a deployment message without email or Google actions when authentication is unconfigured", () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  render(<QueryClientProvider client={new QueryClient()}><I18nProvider locale="en" resources={{ en: { auth: enAuth } }}><LoginPage onSuccess={vi.fn()} onGoogleLogin={vi.fn()} /></I18nProvider></QueryClientProvider>);
  expect(screen.getByText(enAuth.signin.deployment_not_configured)).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockRestore();
});
