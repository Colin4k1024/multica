import { brand } from "./brand.generated";

export function deploymentApiUrl(environmentUrl?: string): string | undefined {
  const raw = environmentUrl || brand.deployment.services.apiUrl || undefined;
  if (!raw || !brand.deployment.independent) return raw;
  const url = new URL(raw);
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!["https:", "http:"].includes(url.protocol) || host === "multica.ai" || host.endsWith(".multica.ai") || host === "copilothub.ai" || host.endsWith(".copilothub.ai")) {
    throw new Error("The API URL must point to this deployment's own service");
  }
  return raw;
}
