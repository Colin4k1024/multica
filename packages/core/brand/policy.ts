import { brand } from "./generated";

/** Returns false before any network request or external navigation is started. */
export function allowsServiceURL(value: string): boolean {
  if (!brand.deployment.independent) return true;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (!["http:", "https:", "ws:", "wss:", "mailto:"].includes(url.protocol)) return false;
    if (host === "multica.ai" || host.endsWith(".multica.ai") || host === "copilothub.ai" || host.endsWith(".copilothub.ai")) return false;
    return !(["github.com", "api.github.com", "raw.githubusercontent.com", "ghcr.io"].includes(host) && /(?:^|\/)multica-ai(?:\/|$)/i.test(url.pathname));
  } catch { return false; }
}
