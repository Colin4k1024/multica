import { vi } from "vitest";

vi.mock("../lib/brand.generated", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  const { upstreamBrand } = await import("@multica/vitest-setup/brand");
  return { ...original, brand: upstreamBrand(original.brand) };
});
