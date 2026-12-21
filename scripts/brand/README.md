# Brand assets

Every logo file in the repo is generated from `packages/ui/lib/multica-brand.ts`.
After editing that file, regenerate and commit what changed:

```sh
pnpm generate:brand
```

On an unchanged `multica-brand.ts` the command normally leaves the working
tree clean, byte for byte. GPU rasterisation occasionally moves a single pixel
by one step in one channel. A bitmap showing up as modified when the geometry
didn't change is that noise. Discard it with `git checkout -- <file>`.

## Prerequisites

Run it on macOS. The committed bitmaps were rendered there. Other platforms
are untested, and they skip `icon.icns` because `iconutil` is macOS-only.

- Node 22.18 or later, for `.ts` type stripping, with `pnpm install` done.
- Playwright's Chromium: `pnpm exec playwright install chromium`. The script
  uses the full Chrome for Testing build (`channel: "chromium"`), which
  rasterises on the GPU. The default headless shell, or `--disable-gpu`,
  rasterises in software and changes every bitmap.
- Python 3 with Pillow (`pip install pillow`), for `icon.ico` and the GIFs.
- `oxipng` (`brew install oxipng`).
- `iconutil` for `icon.icns`, which ships with macOS.

## What it writes

`sync.mjs` writes the text copies. It needs no dependencies, so CI runs it
with `--check` and fails when a copy drifts from `multica-brand.ts`.

- `apps/web/public/favicon.svg`, `apps/docs/public/icon.svg`: favicon, with a dark-mode variant
- `apps/web/public/icons/icon.svg`: full-bleed source for the home-screen icons
- `docs/assets/logo-{light,dark}.svg`: the README wordmark
- `apps/mobile/components/brand/multica-logo.tsx`: the block between the `GENERATED` markers. Mobile does not depend on `@multica/ui`.
- `server/cmd/multica/cmd_auth.go`: the `.brand` SVG on the `multica login` callback page

`generate.mjs` runs `sync.mjs`, then renders the bitmaps in Chromium:

| File | Size | Shape |
| --- | --- | --- |
| `apps/desktop/build/icons/*.png`, `build/icon.png` | 16–1024 | tile with transparent margin |
| `apps/desktop/build/icon.ico` | 16–256 | same tiles, packed by Pillow |
| `apps/desktop/resources/icon.png`, `build/icon.icns` | 16–1024 | Apple's 1024 grid (body 100–924) with a soft shadow |
| `apps/web/public/icons/icon-{192,512}.png` | 192, 512 | PWA tile with transparent margin |
| `apps/web/public/icons/apple-touch-icon.png`, `icon-maskable-512.png` | 180, 512 | full-bleed, opaque |
| `apps/mobile/assets/icon.png` | 1024 | full-bleed, opaque |
| `apps/web/app/opengraph-image.png` | 1200×630 | OG card, Inter from `@fontsource-variable/inter` |
| `docs/assets/logo-{light,dark}.gif` | 720×256 | README write-on, 30 fps, 64 colours |

At 24px and below, the star grows and thickens (`iconStar`). The margins in
`FLAT` follow the existing desktop sizes. Every PNG then goes through
`oxipng -o max --strip safe`.

## Recording the GIF

The write-on timings mirror `MulticaWordmark` (`multica-wordmark.tsx`) and its
keyframes in `packages/ui/styles/base.css`. Change all three together.

Frames are captured by pausing every animation and seeking it to each frame's
time. Do not use CDP virtual time instead: transform animations, like the star
spinning in, do not advance under it, so the star never appears.

After each seek, wait two animation frames before taking the screenshot. The
star's transform reaches the compositor late. Captured sooner, a few frames of
the spin keep pixels from the previous frame, and the GIF differs from run to
run.

## Deployment branding

Edit the root `brand.config.json` to customize a deployment. A name is enough:

```json
{ "name": "Acme" }
```

Optional fields:

```json
{
  "name": "Acme",
  "shortName": "Acme",
  "description": "A task platform for people and agents",
  "links": {
    "home": "https://example.com",
    "docs": "https://docs.example.com",
    "support": "mailto:support@example.com"
  },
  "assets": {
    "logo": "branding/logo.svg",
    "wordmark": "branding/wordmark.svg",
    "appIcon": "branding/app-icon.png"
  }
}
```

Use repository-relative PNG or self-contained SVG files with a viewBox (up to
5 MB each). PNG application icons must be square and at least 1024 pixels.
SVGs must not contain scripts, external references, embedded images, or event
handlers. Supply full-bleed artwork with important content centered so launcher
masks do not crop it. Wordmarks preserve their source aspect ratio.

```sh
pnpm brand:generate
pnpm brand:check
pnpm dev:web
pnpm --filter @multica/desktop package -- --mac --arm64 --publish never
```

Normal Web/Docs/Desktop/Mobile dev and build scripts resolve configuration
before starting. Direct tool invocations (such as `expo prebuild`, `next build`,
or `electron-builder`) must run `pnpm brand:generate` first; use the desktop
package wrapper to apply its generated configuration. Restart development
processes after changing branding. Rebuild Docker images to apply branding;
changing environment variables on a prebuilt image does not rebrand it.

The generator writes pure data modules into core, UI, desktop, and mobile to
preserve their dependency boundaries. These small modules are tracked so a
fresh default checkout can typecheck before running a build. After changing
configuration, regenerate them. Custom raster assets and desktop packaging
configuration live in ignored `.branding/`, `apps/*/public/brand/`, and mobile's
`assets/brand/`. Do not edit generated outputs manually. Original artwork is
never overwritten; returning to `{ "name": "Multica" }` selects it again.

Custom brands without graphics use a neutral initial icon and a text wordmark.
Missing home/support links are omitted where applicable; documentation has no default in independent mode. Independent builds omit unconfigured community/changelog links.
Custom brands hide the upstream client download action and use the configured
support URL for feedback; without it, that action is omitted.

Coverage includes application translations in every locale, shared logo/wordmark
components, system actor names, Web titles/PWA icons, documentation navigation,
desktop trays/recovery dialogs, installer/artifact names, mobile display names,
CLI display/help copy, backend display copy and email templates. New onboarding
content uses configured documentation links. User-authored content, previously
stored issues/messages, historical release notes, source identifiers, API field
names, environment variable names and legal attribution are not rewritten.

### Native application identity

The display name and native identity are separate settings:

```json
{
  "name": "Example",
  "identity": {
    "desktopAppId": "com.example.desktop",
    "urlScheme": "example",
    "mobileBundleId": "com.example.mobile",
    "mobileSlug": "example-mobile"
  }
}
```

Omitting identity fields retains the upstream identifiers for compatibility;
configure them for a separate product. The generated desktop packaging manifest,
OS protocol registration, web login/app handoff links, desktop parsers and MCP
resource URIs use the same configured scheme. Only that scheme is accepted;
old-product links do not silently open the new product. Native development and
staging identifiers append `.dev` and `.staging`. Existing explicit iOS signing
bundle environment overrides still take precedence.

Changing an identifier requires rebuilding and installing the new application,
registering the identifier with the relevant signing/store account and updating
external OAuth integration settings. Changing only display copy cannot rename
Google's OAuth consent screen. The CLI executable is still `multica`, and internal
package names, protocol fields, database names and environment variable prefixes
remain compatible. Custom publishing requires an own update feed.

`pnpm generate:brand` remains the upstream geometry maintenance command; use
`pnpm brand:generate` for deployment configuration and custom artwork.

## Independent services

Custom brands default to `deployment.mode: "independent"`. The current deployment
has no remote services provisioned. It therefore blocks Desktop login until an
own backend/web origin is configured and closes optional remote features.
No address is inferred from the product name and no official URL is a fallback.

```json
{
  "name": "Example",
  "deployment": {
    "mode": "independent",
    "services": {
      "apiUrl": "https://api.example.com",
      "wsUrl": "wss://api.example.com/ws",
      "appUrl": "https://app.example.com"
    },
    "features": {
      "emailLogin": true,
      "googleLogin": false
    }
  }
}
```

The example domains are placeholders, not provisioned services. Replace them
with operator-controlled addresses. Run `pnpm brand:generate`, rebuild the backend
and clients, and deploy the backend and Web application. Existing official
accounts/data are not copied to the new deployment. Prebuilt packages/images do
not pick up source changes automatically.

Optional service URLs are `assetUrl`, `collabUrl`, `githubApiUrl`, `updateUrl`, `cliDownloadUrl`, `cliReleaseApiUrl`,
`cliReleaseDownloadUrl`, `cliInstallerUrl`, `cliWindowsInstallerUrl`, `themeRegistryUrl`, `telemetryUrl`, `analyticsUrl`,
`cloudUrl`, `voiceModelUrl`, `skillRegistryUrl`, and `toolkitLogoUrl`.
Optional feature switches are `googleLogin`, `emailLogin`, `updates`, `cliRepair`,
`telemetry`, `analytics`, `themes`, `cloud`, `github`, `voiceDownloads`, `skills`,
and `apps`. All default to false in independent mode. A true switch does not
provision a service, register an OAuth app, or supply credentials. Features that
need an endpoint stay unavailable without it. GitHub counts require an own `githubApiUrl` endpoint returning compatible repository metadata. Google Analytics is disabled in independent mode; it does not silently reuse an upstream project. Remote skill imports and integrations require explicit opt-in and an
allowed provider destination. `skillRegistryUrl`/`toolkitLogoUrl` identify allowed
operator origins; they do not implement a new registry/provider protocol.

`links` also accepts `changelog`, `download`, `terms`, `privacy`, `community`,
`issues`, and `repository` in addition to `home`, `docs`, and `support`. Independent
builds have no upstream defaults for these links. Unconfigured shared help
entries are omitted. Feature-specific documentation uses `links.docs`. The
upstream public marketing routes are not served as the independent product's
site; configure an own site instead. Copyright/license notices remain intact.

Google OAuth credentials stay in the backend environment:
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI`. Configure
Google Auth Platform Branding in the operator's own project and register the
matching web origin and callback URL. A browser consent page cannot be renamed
by a frontend product-name variable. Keep `googleLogin` false until this setup
is complete. Email requires the `emailLogin` switch, an own SMTP/Resend provider,
and an own sender domain. Invitation links require the own application origin.

Use `.env.independent.example` as a credential-free checklist. For a local
self-host build, generate configuration first, then use:

```sh
pnpm brand:generate
docker compose -f docker-compose.selfhost.yml -f docker-compose.independent.yml build
# Fill the normal self-host environment before starting the stack.
docker compose -f docker-compose.selfhost.yml -f docker-compose.independent.yml up -d --no-build
```

The override uses locally built application images instead of the official
application images. Database/Redis base images and build dependencies are separate
infrastructure inputs. No stack is started by the branding command.

Independent Desktop uses its own product-named user-data directory and `~/.<brand name>/desktop.json`, so it does not reuse the official client's login state or runtime configuration. Desktop validates stored runtime overrides and rejects official origins. Its
Electron session permits configured service/link origins and loopback; foreign
requests and redirect destinations are cancelled. The backend/CLI standard HTTP
transport applies an own-origin connection policy and relevant HTTP clients
also validate redirect destinations. Independent Go processes do not inherit a
process-wide HTTP proxy for those standard HTTP connections. Explicit service
origins can come from generated settings or operator URL environment settings.
Provider-specific custom transports and subprocesses require their own checks;
this policy does not rewrite networking inside user-installed agent CLIs,
browsers, arbitrary plugins, or model providers. Those services must be configured
under the operator's own accounts/endpoints before enabling their integrations.

The stock `upstream` mode remains available for the unmodified project's own
configuration and compatibility tests. Changing to it is an explicit policy
change, not a fallback selected because a service is unavailable.
