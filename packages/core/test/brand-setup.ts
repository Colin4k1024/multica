import { vi } from "vitest";

vi.mock("../brand/generated", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  const { upstreamBrand } = await import("@multica/vitest-setup/brand");
  return { ...original, brand: upstreamBrand(original.brand) };
});
