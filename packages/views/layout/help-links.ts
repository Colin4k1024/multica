import { brand } from "@multica/core/brand";
export const DOCS_URL = brand.links.docs;
export const CHANGELOG_URL = brand.deployment.independent ? brand.links.changelog : "https://multica.ai/changelog";
export const PRICING_URL = brand.deployment.independent ? brand.links.home : "https://multica.ai/pricing";

// Absolute, including on self-hosted deployments: the installers we ship are
// the same binaries either way, and the desktop client can point at a
// self-hosted backend once installed. A self-host-relative /download would
// only serve a copy of this page that still has to reach our release assets.
export const DOWNLOAD_URL = brand.deployment.independent ? brand.links.download : "https://multica.ai/download";
