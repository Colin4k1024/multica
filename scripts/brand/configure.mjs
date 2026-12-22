#!/usr/bin/env node
// Deployment branding. Generated files never overwrite upstream artwork.
import { deploymentConfig, isUpstreamURL } from './deployment.mjs';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const escapeXml = (s) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
function object(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${field} must be an object`);
  return value;
}
function text(value, field, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f\x7f]/.test(value) || [...value].length > 160) throw new Error(`${field} must be nonempty text (maximum 160 characters)`);
  return value.trim();
}
function keys(value, allowed, field) {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`Unknown ${field} field: ${key}`);
}
export function loadConfig(repo = root) {
  const raw = object(JSON.parse(readFileSync(resolve(repo, 'brand.config.json'), 'utf8')), 'brand');
  keys(raw, ['name', 'shortName', 'description', 'links', 'assets', 'deployment', 'identity'], 'brand');
  const name = text(raw.name, 'name', 'Multica');
  if (/[\\/:*?"<>|]/.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) throw new Error('name must also be a valid application filename');
  const custom = name !== 'Multica' || Object.keys(raw.assets ?? {}).length > 0 || Object.keys(raw.identity ?? {}).length > 0;
  const deployment = deploymentConfig(raw.deployment, custom);
  const rawIdentity = object(raw.identity ?? {}, 'identity');
  keys(rawIdentity, ['desktopAppId', 'urlScheme', 'mobileBundleId', 'mobileSlug'], 'identity');
  const identity = {
    desktopAppId: text(rawIdentity.desktopAppId, 'identity.desktopAppId', 'ai.multica.desktop'),
    urlScheme: text(rawIdentity.urlScheme, 'identity.urlScheme', 'multica'),
    mobileBundleId: text(rawIdentity.mobileBundleId, 'identity.mobileBundleId', 'ai.multica.mobile'),
    mobileSlug: text(rawIdentity.mobileSlug, 'identity.mobileSlug', 'multica-mobile'),
  };
  for (const key of ['desktopAppId', 'mobileBundleId']) {
    if (!/^[a-zA-Z][a-zA-Z0-9-]*(?:\.[a-zA-Z][a-zA-Z0-9-]*){2,}$/.test(identity[key])) throw new Error(`identity.${key} must be a reverse-domain application identifier`);
  }
  if (!/^[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9]*){2,}$/.test(identity.mobileBundleId)) throw new Error('identity.mobileBundleId must be compatible with both iOS and Android package identifiers');
  if (!/^[a-z][a-z0-9+.-]*$/.test(identity.urlScheme) || ['http', 'https', 'file', 'data', 'javascript', 'mailto', 'tel', 'ws', 'wss'].includes(identity.urlScheme)) throw new Error('identity.urlScheme must be a dedicated lowercase application scheme');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(identity.mobileSlug)) throw new Error('identity.mobileSlug must be a lowercase slug');
  const links = object(raw.links ?? {}, 'links');
  keys(links, ['home', 'docs', 'support', 'changelog', 'download', 'terms', 'privacy', 'community', 'issues', 'repository'], 'links');
  const resolvedLinks = {};
  for (const key of ['home', 'docs', 'support', 'changelog', 'download', 'terms', 'privacy', 'community', 'issues', 'repository']) {
    const fallback = deployment.independent ? '' : custom ? (key === 'docs' ? 'https://multica.ai/docs' : '') : ({ home: 'https://multica.ai', docs: 'https://multica.ai/docs', support: 'mailto:support@multica.ai' })[key] ?? '';
    const value = text(links[key], `links.${key}`, fallback);
    if (value && !((key === 'support' ? ['https:', 'mailto:'] : ['https:', 'http:']).includes(new URL(value).protocol))) throw new Error(`Unsupported links.${key} URL scheme`);
    if (deployment.independent && value && isUpstreamURL(value)) throw new Error(`Official upstream URL is not allowed for links.${key}`);
    resolvedLinks[key] = value;
  }
  const assets = object(raw.assets ?? {}, 'assets');
  keys(assets, ['logo', 'wordmark', 'appIcon'], 'assets');
  const sources = {};
  let wordmarkAspectRatio = 4;
  for (const [key, value] of Object.entries(assets)) {
    const path = resolve(repo, text(value, `assets.${key}`));
    if (relative(repo, path).startsWith('..')) throw new Error(`assets.${key} must be inside the repository`);
    const bytes = readFileSync(path);
    if (bytes.length > 5 * 1024 * 1024) throw new Error(`assets.${key} exceeds 5 MB`);
    const svg = path.endsWith('.svg');
    if (key === 'wordmark') {
      const dimensions = svg ? bytes.toString('utf8').match(/viewBox\s*=\s*["']([^"']+)["']/)?.[1].trim().split(/[ ,]+/).map(Number).slice(2) : [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
      if (!dimensions || dimensions.length !== 2 || dimensions.some(n => !Number.isFinite(n) || n <= 0)) throw new Error('wordmark must have valid positive dimensions');
      wordmarkAspectRatio = dimensions[0] / dimensions[1];
    }
    if (svg) {
      const source = bytes.toString('utf8');
      const externalHref = [...source.matchAll(/(?:href)\s*=\s*["']([^"']*)["']/gi)].some((match) => !match[1].startsWith('#'));
      const externalUrl = [...source.matchAll(/url\s*\(([^)]*)\)/gi)].some((match) => !/^\s*["']?#[\w:.-]+["']?\s*$/.test(match[1]));
      if (!/<svg\b/.test(source) || !/viewBox\s*=/.test(source) || /<(?:script|foreignObject|image)\b|\bon\w+\s*=|@import|<!ENTITY/i.test(source) || externalHref || externalUrl) throw new Error(`assets.${key}: use a self-contained SVG with a viewBox and no external references or scripts`);
    } else if (!bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new Error(`assets.${key} must be SVG or PNG`);
    if (!svg && key === 'appIcon' && (bytes.readUInt32BE(16) !== bytes.readUInt32BE(20) || bytes.readUInt32BE(16) < 1024)) throw new Error('appIcon PNG must be square and at least 1024 pixels');
    sources[key] = `data:image/${svg ? 'svg+xml' : 'png'};base64,${bytes.toString('base64')}`;
  }
  const initial = escapeXml([...name][0]);
  const fallback = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="20" fill="#202024"/><text x="50" y="53" dominant-baseline="middle" text-anchor="middle" font-family="sans-serif" font-size="56" fill="white">${initial}</text></svg>`;
  const icon = sources.appIcon ?? sources.logo ?? `data:image/svg+xml;base64,${Buffer.from(fallback).toString('base64')}`;
  return { identity, deployment, wordmarkAspectRatio, name, shortName: text(raw.shortName, 'shortName', name), description: text(raw.description, 'description', 'The team workspace for coding agents.'), custom, links: resolvedLinks, logo: sources.logo ?? (custom ? icon : ''), wordmark: sources.wordmark ?? '', icon: custom ? icon : '' };
}
export function desktopOverrides(brand) {
  const protocols = [{ name: brand.name, schemes: [brand.identity.urlScheme] }];
  if (!brand.custom && brand.identity.desktopAppId === "ai.multica.desktop" && brand.identity.urlScheme === "multica") {
    // Default identity: inherit the builder settings from electron-builder.yml and
    // contribute only the launch scheme, which the base config no longer carries.
    return { extends: "./electron-builder.yml", protocols };
  }
  return {
    extends: "./electron-builder.yml",
    appId: brand.identity.desktopAppId,
    protocols,
    productName: brand.name,
    extraMetadata: { productName: brand.name, description: brand.description },
    artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
    mac: { icon: '../../.branding/icon.icns', artifactName: '${productName}-${version}-mac-${arch}.${ext}', extendInfo: { NSMicrophoneUsageDescription: `${brand.name} uses the microphone for voice input.` } },
    dmg: { artifactName: '${productName}-${version}-mac-${arch}.${ext}' },
    win: { icon: '../../.branding/icon.ico', artifactName: '${productName}-${version}-windows-${arch}.${ext}' },
    linux: { icon: '../../.branding/icons', artifactName: '${productName}-${version}-linux-${arch}.${ext}', desktop: { entry: { StartupWMClass: brand.name } } },
    // A custom distribution must not publish to the upstream update feed.
    publish: brand.deployment.features.updates && brand.deployment.services.updateUrl ? [{ provider: 'generic', url: brand.deployment.services.updateUrl }] : null,
    extraResources: [
      { from: '../../LICENSE', to: 'LICENSE' },
      { from: '../../NOTICE', to: 'NOTICE' },
      { from: '../../packages/ee/LICENSE', to: 'packages/ee/LICENSE' },
      { from: '../../.branding/icons/512x512.png', to: 'brand-icon.png' },
    ],
  };
}
function write(repo, path, content, check, drift) {
  const file = resolve(repo, path);
  if (existsSync(file) && readFileSync(file).equals(Buffer.from(content))) return;
  drift.push(path);
  if (!check) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, content); }
}
export async function configure(repo = root, { check = false } = {}) {
  const brand = loadConfig(repo);
  const drift = [];
  const module = `// Generated by scripts/brand/configure.mjs. Do not edit.\nexport const brand = ${JSON.stringify(brand, null, 2)};\n`;
  for (const path of ['packages/core/brand/generated.ts', 'packages/ui/lib/brand.generated.ts', 'apps/mobile/lib/brand.generated.ts', 'apps/desktop/src/shared/brand.generated.ts']) write(repo, path, module, check, drift);
  write(repo, 'server/internal/deployment/generated.go', `// Code generated by scripts/brand/configure.mjs. DO NOT EDIT.\npackage deployment\n\nconst buildConfigBase64 = ${JSON.stringify(Buffer.from(JSON.stringify({name: brand.name, identity: brand.identity, ...brand.deployment, links: brand.links})).toString('base64'))}\n`, check, drift);
  write(repo, '.branding/desktop.json', JSON.stringify(desktopOverrides(brand), null, 2) + '\n', check, drift);
  if (brand.custom) {
    const hash = createHash('sha256').update(JSON.stringify(brand)).update(readFileSync(fileURLToPath(import.meta.url))).update(readFileSync(new URL('./render-custom.mjs', import.meta.url))).digest('hex');
    const stampPath = resolve(repo, '.branding/assets.json');
    let stamp;
    try { stamp = JSON.parse(readFileSync(stampPath, 'utf8')); } catch { /* First generation. */ }
    const intact = stamp?.hash === hash && Object.entries(stamp.files).every(([path, digest]) => existsSync(resolve(repo, path)) && createHash('sha256').update(readFileSync(resolve(repo, path))).digest('hex') === digest);
    if (!intact) {
      drift.push('.branding/assets');
      if (!check) {
        const { renderAssets } = await import('./render-custom.mjs');
        const files = await renderAssets(repo, brand);
        writeFileSync(stampPath, JSON.stringify({ hash, files: Object.fromEntries(files.map(path => [path, createHash('sha256').update(readFileSync(resolve(repo, path))).digest('hex')])) }));
      }
    }
  }
  if (check && drift.length) throw new Error(`Brand outputs are stale: ${drift.join(', ')}. Run pnpm brand:generate.`);
  return brand;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await configure(root, { check: process.argv.includes('--check') }); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
