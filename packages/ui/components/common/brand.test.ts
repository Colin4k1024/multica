// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const { brand } = vi.hoisted(() => ({ brand: { custom: false, name: "Multica", wordmark: "", wordmarkAspectRatio: 4, logo: "" } }));
vi.mock("../../lib/brand.generated", () => ({ brand }));
import { MulticaWordmark } from "./multica-wordmark";
import { MulticaIcon } from "./multica-icon";

afterEach(() => Object.assign(brand, { custom: false, name: "Multica", wordmark: "", logo: "", wordmarkAspectRatio: 4 }));

describe("deployment brand rendering", () => {
  it("keeps the default drawn wordmark", () => {
    const html = renderToStaticMarkup(createElement(MulticaWordmark));
    expect(html).toContain('aria-label="Multica"');
    expect(html).toContain("<path");
  });
  it("renders custom Chinese and long names as accessible text without upstream paths", () => {
    for (const name of ["星河", "A long application brand name"]) {
      Object.assign(brand, { custom: true, name });
      const html = renderToStaticMarkup(createElement(MulticaWordmark));
      expect(html).toContain(`aria-label="${name}"`);
      expect(html).toContain(`>${name}</text>`);
      expect(html).not.toContain("<path");
    }
  });
  it("uses supplied artwork with its actual aspect ratio", () => {
    Object.assign(brand, { custom: true, wordmark: "data:image/png;base64,example", wordmarkAspectRatio: 6, logo: "data:image/png;base64,logo" });
    const wordmark = renderToStaticMarkup(createElement(MulticaWordmark));
    expect(wordmark).toContain('viewBox="0 0 600 100"');
    expect(wordmark).toContain(brand.wordmark);
    const icon = renderToStaticMarkup(createElement(MulticaIcon, { size: 32, title: "Acme" }));
    expect(icon).toContain(brand.logo);
    expect(icon).not.toContain("<path");
  });
});
