import { brand } from "../brand/generated";
// Independent deployments never display the official host as a fallback.
const BRAND_WORKSPACE_HOST = brand.deployment.independent
  ? (brand.deployment.services.appUrl ? new URL(brand.deployment.services.appUrl).host : "")
  : "multica.ai";

/**
 * Host rendered as the `<host>/<slug>` workspace URL prefix in the
 * create-workspace and onboarding UI. Derived from the deployment's app URL
 * (`daemon_app_url` from `/api/config`, surfaced through the config store) so
 * self-hosted instances show their own domain instead of `multica.ai`. Falls
 * back to the upstream host only in upstream mode; independent mode stays empty.
 */
export function workspaceUrlHost(
  daemonAppUrl: string | null | undefined,
): string {
  const trimmed = daemonAppUrl?.trim();
  if (!trimmed) return BRAND_WORKSPACE_HOST;
  try {
    return new URL(trimmed).host || BRAND_WORKSPACE_HOST;
  } catch {
    // `daemon_app_url` may arrive without a scheme; treat it as a bare host
    // and strip any path/query/fragment so only the authority remains.
    const bare = trimmed
      .replace(/^.*?:\/\//, "")
      .replace(/[/?#].*$/, "")
      .trim();
    return bare || BRAND_WORKSPACE_HOST;
  }
}
