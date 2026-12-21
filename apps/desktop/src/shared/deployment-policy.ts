import { brand } from "./brand.generated";

export function allowsDeploymentURL(raw: string, runtimeOrigins: readonly string[] = []): boolean {
  if (!brand.deployment.independent) return true;
  try {
    const url = new URL(raw);
    if (["file:", "data:", "blob:"].includes(url.protocol)) return true;
    if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return false;
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (host === "multica.ai" || host.endsWith(".multica.ai") || host === "copilothub.ai" || host.endsWith(".copilothub.ai")) return false;
    if (["github.com", "api.github.com", "raw.githubusercontent.com", "ghcr.io"].includes(host) && /(?:^|\/)multica-ai(?:\/|$)/i.test(url.pathname)) return false;
    if (["localhost", "127.0.0.1", "[::1]"].includes(host)) return true;
    return [...Object.values(brand.deployment.services), ...Object.values(brand.links), ...runtimeOrigins].some(value => {
      try { return Boolean(value) && new URL(value).origin === url.origin; } catch { return false; }
    });
  } catch { return false; }
}
