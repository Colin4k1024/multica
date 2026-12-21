# Deployment branding and upstream service audit

Status: the inventory below records the pre-migration baseline. Independent-service policy has since been implemented; the deployment has no provisioned remote endpoints, so optional services are disabled. See [current configuration instructions](../scripts/brand/README.md#independent-services).

## Scope and verification boundary

Reviewed the current Desktop, Web, Mobile, shared packages, CLI/daemon, backend,
self-host configuration examples, and the locally built desktop artifact.
This is a static source/configuration audit, not a runtime packet capture. A
conditional integration is not evidence that it is enabled on a deployed server.
No production credentials, personal configuration, or authenticated official
service responses were inspected. Build-time package downloads are distinguished
from application runtime requests. Examples, comments, fixtures, historical
release illustrations, and synthetic `.invalid` origins are not network calls.

At the audited pre-migration baseline, the custom desktop build had a custom display name and artwork, but its default
service endpoints still selected the official deployment. That build had no
`Contents/Resources/app-update.yml`; custom packaging currently sets `publish: null`.
That does not disable all update-related code or other upstream requests.

## Recorded issue: BRAND-LOGIN-001

**Problem:** after customizing the application name, the Google authorization
screen still displays Multica. This specific surface was confirmed by the user.

**Status:** independent endpoint configuration, provider switches, and upstream fallback blocking are implemented. Own backend deployment and Google project configuration are still pending.

**Cause and chain:**

1. Desktop's Google button invokes `startBrowserLogin()`.
2. Main uses the resolved runtime `appUrl` to open the browser login flow.
3. Without a user desktop configuration, packaged Desktop defaults to
   `https://multica.ai`, `https://api.multica.ai`, and `wss://api.multica.ai/ws`.
   The current display-brand configuration does not override these defaults.
4. Web reads the Google client ID from the selected backend's `/api/config`.
   The backend exchanges authorization codes using its Google OAuth credentials.
5. Google controls the consent-screen application identity through the OAuth
   project's Branding settings. A frontend product-name variable cannot rename
   another operator's OAuth application.

**Expected outcome:** an independently operated deployment can select its own
API/WebSocket/web origins and its own Google OAuth project, with the appropriate
consent-screen brand and matching callback configuration. It can also explicitly
disable Google sign-in and use its own email authentication setup.

**Existing configuration:**

- Packaged Desktop: user-level `~/.multica/desktop.json` with `schemaVersion`,
  `apiUrl`, `wsUrl`, and `appUrl`. Development `VITE_*` overrides are handled only
  on the development branch of the loader. Setting them alone does not configure
  a packaged client.
- Backend: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`.
  The web login reads the public client ID at runtime.
- Public application/callback origins: `FRONTEND_ORIGIN`, `MULTICA_APP_URL`,
  `MULTICA_PUBLIC_URL`, and daemon-facing URL configuration as appropriate.
- Google project Branding, authorized origins, and redirect URIs require setup
  in the operator's Google project. Secret values belong on the backend, never
  in public brand configuration or generated frontend modules.

**Implementation and deployment checklist:**

- [x] Add a documented deployment configuration for packaged default API,
      WebSocket, and browser login origins; keep any user override explicit.
- [ ] Configure the own Google OAuth project and its consent-screen brand.
- [x] Support an explicit Google sign-in enable/disable policy across web and desktop.
- [x] Keep an unconfigured independent deployment from silently selecting the
      official backend; select the desired failure/selection behavior explicitly.
- [ ] Verify email login, Google login, one-time desktop nonce validation, callback
      delivery, logout, and daemon connection against the same selected deployment.
- [ ] Review application ID, URL scheme, and profile/config namespaces before
      allowing independent products to coexist. These are identities, not remote
      services. Independent builds now isolate the profile/config namespace; application IDs and the URL scheme are now configurable through `identity` and have own values in the current configuration.

**Evidence:**

- [Desktop login](../apps/desktop/src/renderer/src/pages/login.tsx)
- [Browser login IPC](../apps/desktop/src/main/index.ts)
- [Runtime defaults](../apps/desktop/src/shared/runtime-config.ts)
- [Packaged config loader](../apps/desktop/src/main/runtime-config-loader.ts)
- [Web login](../apps/web/app/\(auth\)/login/page.tsx)
- [Backend config response](../server/internal/handler/config.go)
- [Google code exchange](../server/internal/handler/auth.go)
- [Google OAuth configuration example](../.env.example)
- [Google OAuth branding documentation](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
- [Google app identity documentation](https://support.google.com/cloud/answer/13804963)

## Official service/resource inventory

| ID | Feature and destination | Trigger and current condition | Existing control and decision |
| --- | --- | --- | --- |
| R1 | Account authentication, workspace/issue/chat/settings APIs: `api.multica.ai`; realtime: `wss://api.multica.ai/ws`; browser authentication: `multica.ai` | The packaged default selects these origins. Actual requests follow the resolved runtime configuration. An existing user override may change it. API-backed business data uses that selected backend. | User desktop JSON already supports all three origins. Add build/deployment defaults and decide whether independent deployments may fall back to official Cloud. Own backend deployment is needed for own accounts/data. |
| R2 | Google consent identity used by the selected backend | User initiates Google sign-in. Official defaults select the official login site's Google client; consent branding is managed by that client's Google project. | Own backend credentials and Google project Branding, or disable Google login. Updating a client ID on the frontend alone does not configure backend code exchange. |
| R3 | CLI/daemon official server defaults | CLI cloud setup selects official server/app URLs; the generated cloud setup commands also name official origins. Desktop has target-specific daemon profile logic, which must stay aligned with the selected API. | Self-host setup supports explicit server/app origins. Include CLI, copied setup commands, profiles, and daemon configuration in endpoint migration; do not change only browser login. |
| R4 | Anonymous backend deployment telemetry: `telemetry.multica.ai/v1/telemetry/events` | Backend worker is enabled by default unless opted out. It schedules daily aggregate snapshots; delivery is subject to worker/database/network success. This worker is in the backend, not the Electron package itself. | `DO_NOT_TRACK=1` or `true` disables collection and delivery after restarting/recreating the backend. The destination is compiled in and has no supported endpoint override. Keep, disable, or implement a separate operator-owned telemetry feature. |
| R5 | Theme registry and theme packages: official `multica-ai/multica-themes` index on `raw.githubusercontent.com`, plus package/screenshot URLs returned by the registry | Server creates the theme-store integration by default. Listing/fetching themes causes cached outbound requests; creation of the store alone does not fetch the entire catalog. | `MULTICA_THEME_REGISTRY_URL` supports a replacement registry. There is no dedicated supported enable/disable flag; add one if desired. Avoid using an invalid URL as a product-facing disable mechanism. |
| R6 | Desktop CLI bootstrap/repair: official GitHub release download assets and checksums | Desktop bootstrap can fetch a managed CLI when the bundled/managed binary is missing or unusable. This build includes a CLI, so the normal bundled path does not need a download. | No brand-configurable download base is exposed by this code. Decide whether to use an own release mirror, require the bundled CLI, or retain official repair. |
| R7 | Desktop updates: original builder config selects the official GitHub release repository | Updater preferences default to automatic checks. This custom package uses `publish: null` and has no generated app-update configuration; official update requests are not established merely by the inherited source config. The updater code still exists and should get an explicit independent-distribution policy. | Application automatic-update preference exists. For an independent distribution, explicitly disable checks or configure and verify an own feed. Do not equate disabling publication with fully disabling update behavior. |
| R8 | Standalone CLI/daemon updates: GitHub API for `multica-ai/multica`, release assets | Manual update commands can use upstream. Periodic daemon pulling is skipped when launched by Desktop, when disabled, and for non-release/source versions. Self-host auto-update is default-off. This local dirty/source version is not a normal tagged release. | `disable_auto_update`, `MULTICA_DAEMON_AUTO_UPDATE=false`, and CLI flags control background updates. `MULTICA_RELEASE_API_BASE_URL` and `MULTICA_RELEASE_DOWNLOAD_BASE_URL` support mirrors; the repository path remains upstream-oriented in the client. |
| R9 | GitHub star count: `api.github.com/repos/multica-ai/multica` | Shared help launcher requests it when its menu opens (`enabled: open`), not unconditionally at startup. It is an anonymous repository metadata request. | No brand switch yet. Keep upstream attribution, replace the repository, or remove the count/request. |
| R10 | Documentation, feature-intro guides, release notes, support/community/issues, downloads, terms/privacy | Mostly explicit user clicks. Some guide/release-note links remain hardcoded. `links.docs` is configurable for selected entry points but not all feature-specific guides. Hosted-service legal links appear according to the backend's cloud/self-host classification. Custom brands already hide the shared upstream download action and use an optional configured feedback link; other app-menu/community entries remain. | Centralize URLs and per-entry visibility. Preserve required attribution separately from optional support and navigation. Renaming strings alone does not replace content hosted by the upstream operator. |
| R11 | Invitations and mail identity | Invitation links fall back to `https://multica.ai` when `FRONTEND_ORIGIN` is absent. Verification mail subjects retain Multica; example sender defaults also use the upstream domain. Clicking a wrong invite link navigates upstream, while sending the email uses the configured mail provider. | Set own `FRONTEND_ORIGIN`, sender, and SMTP/Resend configuration. Add backend mail-brand configuration and remove the official invitation fallback for an independent deployment. |
| R12 | Cloud billing/subscriptions, entitlement/seat policy, and account/workspace lifecycle callbacks | Backend clients use the configured `MULTICA_CLOUD_URL`; empty configuration disables this connection instead of dialing a hardcoded upstream service. Some routes also require feature flags. Source presence does not mean a self-hosted backend enables them. | Leave the Cloud URL empty for a standalone backend, hide unsupported UI, or explicitly choose a separate implementation. This is not a service that an independent deployment obtains simply by replacing a URL. |
| R13 | Attachments, CDN, plugin callbacks, MCP/API snippets | Attachment/CDN destinations come from the selected backend/storage configuration and returned URLs. Official CDN domains seen in comments are examples, not unconditional runtime calls. The MCP snippet builder has a last-resort `api.multica.ai` fallback after API base and browser origin resolution. | Own storage/CDN/public callback origins and regenerated MCP snippets must follow endpoint migration. Audit actual returned URLs in an end-to-end test. Treat an absent origin as a configuration issue rather than silently using the official MCP endpoint. |
| R14 | Container and install-script distribution: official GHCR images, upstream GitHub installer scripts and release links | Docker image pulls/install commands and public download pages; separate from steady-state client/API traffic. A prebuilt official image does not include local branding changes. | Build/publish own images and installer artifacts, or deliberately retain the upstream distribution. Do not assume a source configuration change modifies already-published images. |

## Supporting source map

- R1/R2: runtime-config files and authentication sources listed above.
- R3: [shared setup commands](../packages/core/runtimes/commands.ts),
  [CLI defaults](../server/cmd/multica/cmd_agent.go),
  [CLI setup](../server/cmd/multica/cmd_setup.go),
  [desktop daemon management](../apps/desktop/src/main/daemon-manager.ts).
- R4: [worker startup](../server/cmd/server/main.go),
  [opt-out parsing](../server/internal/selfhosttelemetry/config.go),
  [fixed collector URL](../server/internal/selfhosttelemetry/client.go),
  [event fields](../server/internal/selfhosttelemetry/event.go).
  Payload includes a stable instance ID, timing/version fields, count buckets,
  and aggregate activity/task counts; the typed event does not include issue
  bodies, prompts, or login credentials.
- R5: [registry default and fetch](../server/internal/themestore/store.go),
  [server wiring](../server/cmd/server/router.go),
  [theme routes](../server/internal/handler/theme_store.go).
- R6: [bootstrap downloader](../apps/desktop/src/main/cli-bootstrap.ts).
- R7: [base builder configuration](../apps/desktop/electron-builder.yml),
  [custom packaging overrides](../scripts/brand/configure.mjs),
  [updater](../apps/desktop/src/main/updater.ts),
  [default preferences](../apps/desktop/src/main/updater-preferences.ts).
- R8: [CLI update URLs](../server/internal/cli/update.go),
  [daemon update conditions](../server/internal/daemon/auto_update.go).
- R9: [repository request](../packages/core/github/stars.ts),
  [menu trigger](../packages/views/layout/help-launcher.tsx).
- R10: [help links](../packages/views/layout/help-links.ts),
  [feature guides](../packages/views/layout/feature-intro.tsx),
  [update release-note URL](../apps/desktop/src/renderer/src/components/update-notification.tsx),
  [hosted consent links](../packages/views/auth/login-page.tsx),
  [desktop app menu wiring](../apps/desktop/src/main/index.ts).
- R11: [mail and invite links](../server/internal/service/email.go),
  [mail configuration](../.env.example).
- R12: [Cloud client enablement](../server/internal/cloudclient/client.go),
  [server integration wiring](../server/cmd/server/router.go),
  [Cloud proxy](../server/internal/handler/cloud_proxy.go),
  [Cloud billing handlers](../server/internal/handler/cloud_billing.go).
- R13: [backend configuration response](../server/internal/handler/config.go),
  [storage signer configuration](../server/internal/auth/cloudfront.go),
  [MCP snippets](../packages/views/settings/components/multica-mcp-tab.tsx).
- R14: [self-host image configuration](../docker-compose.selfhost.yml),
  [deployment variables](../.env.example),
  [public download lookup](../apps/web/features/landing/utils/github-release.ts).

## Other external services: distinguish provider traffic from upstream ownership

| Service | Condition and control | Decision needed |
| --- | --- | --- |
| PostHog analytics/error reporting | Backend uses `POSTHOG_API_KEY`/`POSTHOG_HOST`; `/api/config` supplies frontend analytics settings. No key means no-op; `ANALYTICS_DISABLED=true` or `1` disables it. The official backend may return its own project settings; an own backend can return none or own settings. | Disable, or use an own analytics project. `DO_NOT_TRACK` does not replace this control. |
| Google Analytics | Web enables it only when `GOOGLE_ANALYTICS_ID` is configured. This is separate from the bundled desktop renderer. | Disable or supply own project. |
| Google identity | Requested by the login flow. | Keep Google as a provider with an own OAuth project, or disable that provider. |
| SMTP/Resend | Configured sender/provider delivers verification and invitation mail. | Own sender/domain/provider. Replacing the product name does not provision mail. |
| Composio and app integrations | Integration setup is gated by keys/configuration; OAuth and remote MCP providers run on their own infrastructure. Toolkit icons can load from `logos.composio.dev`. | Own credentials, retain selected integrations, or disable the feature and external icons. |
| Git hosting, skills and plugins | GitHub APIs/raw files, ClawHub, skills.sh-related imports, configured plugin hooks, and remote MCP URLs can be contacted when those features are used. A user-selected repository may itself belong to upstream. | Feature-by-feature allow/disable/mirror policy. These are not all Multica services. |
| Local voice model installation | Model downloads use Hugging Face/mirror URLs; the downloaded speech model runs locally. | Keep model downloads, provide an own mirror, or distribute models separately. |
| Agent/model services | Agent runtimes and configured LLM/provider endpoints may contact their providers independently of the application backend. | Review the provider settings and any installed agent CLI separately; changing the application API does not reroute model traffic. |

Evidence: [analytics client](../server/internal/analytics/client.go),
[frontend analytics](../packages/core/analytics/index.ts),
[web analytics switch](../apps/web/config/google-analytics.ts),
[Composio client](../server/pkg/composio/client.go),
[integration wiring](../server/cmd/server/router.go),
[skill import](../server/internal/handler/skill.go),
[voice catalog](../apps/desktop/src/main/voice/catalog.ts).

## Decision checklist

1. **Account/data ownership:** official backend with a custom client, or own
   backend/database/storage? The latter is required for independent accounts and
   data operations. Existing upstream accounts/data do not automatically migrate.
2. **Authentication:** own Google OAuth project, own email authentication, or both?
   Choose web/API origins and callback domain before creating OAuth credentials.
3. **Background outbound traffic:** keep/disable self-host telemetry; independently
   keep/disable/replace analytics and automatic update behavior.
4. **Distribution:** bundled-only CLI versus own repair mirror; own app update feed
   versus manual updates; own container registry versus local builds.
5. **Optional content:** retain/fork/disable theme registry, GitHub metadata,
   documentation, community and support links.
6. **Cloud-only capabilities and integrations:** hide, retain as a configured
   external integration, or implement an operator-owned alternative.

Suggested implementation order for an independent deployment: R1/R2/R3 and callback
identity first; then background traffic and update/repair policy; then content,
mail, storage, MCP snippets, and selected third-party integrations.

## Follow-up verification

After decisions are implemented, test the actual packaged application against an
operator-controlled backend, with a fresh profile and a configured existing
profile. Capture startup, sign-in, Google consent/callback, a workspace session,
help/theme screens, attachment access, agent setup, and update/repair actions.
Classify each contacted host as operator-owned, explicitly allowed third-party,
or upstream. Verify the upstream deny policy if selected. Static searches alone
cannot prove that every runtime destination, redirect, returned asset URL, or
plugin/agent subprocess request has been eliminated.
