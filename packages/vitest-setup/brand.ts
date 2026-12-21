/** Canonical upstream fixture keeps unit tests independent of a developer's deployment. */
export function upstreamBrand(value: unknown) {
  const actual = value as Record<string, unknown>;
  const deployment = actual.deployment as Record<string, unknown>;
  const features = deployment.features as Record<string, boolean>;
  return {
    ...actual,
    identity: { desktopAppId: "ai.multica.desktop", urlScheme: "multica", mobileBundleId: "ai.multica.mobile", mobileSlug: "multica-mobile" },
    name: "Multica", shortName: "Multica", custom: false, logo: "", wordmark: "", icon: "",
    links: {
      home: "https://multica.ai", docs: "https://multica.ai/docs", support: "mailto:support@multica.ai",
      changelog: "https://multica.ai/changelog", download: "https://multica.ai/download",
      terms: "https://multica.ai/terms", privacy: "https://multica.ai/privacy", community: "", issues: "", repository: "",
    },
    deployment: { ...deployment, mode: "upstream", independent: false, features: Object.fromEntries(Object.keys(features).map(key => [key, true])) },
  };
}
