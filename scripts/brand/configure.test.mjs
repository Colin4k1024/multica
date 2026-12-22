import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configure, loadConfig, desktopOverrides } from './configure.mjs';

function fixture(t, config) {
  const root = mkdtempSync(join(tmpdir(), 'deployment-brand-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'brand.config.json'), JSON.stringify(config));
  return root;
}
test('default configuration preserves the upstream identity and builder settings', async t => {
  const root = fixture(t, { name: 'Multica' });
  const brand = await configure(root);
  assert.equal(brand.custom, false);
  assert.deepEqual(desktopOverrides(brand), {
    extends: "./electron-builder.yml",
    protocols: [{ name: "Multica", schemes: ["multica"] }],
  });
  // The scheme must come from the brand config only; a scheme left in the base
  // config would be merged into branded builds and register two handlers.
  assert.doesNotMatch(readFileSync(join(import.meta.dirname, "../../apps/desktop/electron-builder.yml"), "utf8"), /^protocols:/m);
  await configure(root, { check: true });
  writeFileSync(join(root, 'packages/core/brand/generated.ts'), 'stale');
  await assert.rejects(configure(root, { check: true }), /stale/);
});
test('name-only branding has neutral graphics and separate installation identity', t => {
  const root = fixture(t, { name: '星河' });
  const brand = loadConfig(root);
  assert.equal(brand.shortName, '星河');
  assert.equal(brand.links.support, '');
  assert.equal(brand.wordmark, '');
  assert.match(Buffer.from(brand.icon.split(',')[1], 'base64').toString(), /星/);
  const builder = desktopOverrides(brand);
  assert.equal(builder.productName, '星河');
  assert.equal(builder.extraMetadata.productName, '星河');
  assert.equal(builder.dmg.artifactName, '${productName}-${version}-mac-${arch}.${ext}');
  assert.equal(builder.appId, "ai.multica.desktop");
  assert.deepEqual(builder.protocols, [{ name: "星河", schemes: ["multica"] }]);
  assert.equal(builder.publish, null);
});
test('reject invalid names, unknown fields, unsupported URLs and missing assets', t => {
  for (const config of [{ name: '' }, { name: '../App' }, { name: 'CON' }, { name: 'App', typo: true }, { links: { home: 'javascript:alert(1)' } }, { assets: { logo: 'missing.svg' } }]) {
    const root = fixture(t, config);
    assert.throws(() => loadConfig(root));
  }
});
test('custom wordmarks preserve aspect ratio and reject active SVG', t => {
  const root = fixture(t, { name: 'Acme', assets: { wordmark: 'branding/wordmark.svg' } });
  mkdirSync(join(root, 'branding'));
  const path = join(root, 'branding/wordmark.svg');
  writeFileSync(path, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 50"><rect width="300" height="50"/></svg>');
  assert.equal(loadConfig(root).wordmarkAspectRatio, 6);
  writeFileSync(path, '<svg viewBox="0 0 100 100"><defs><linearGradient id="ink"/></defs><rect fill="url(#ink)" width="100" height="100"/></svg>');
  assert.ok(loadConfig(root).wordmark);
  writeFileSync(path, '<svg viewBox="0 0 100 100"><use href="https://example.com/icon.svg#mark"/></svg>');
  assert.throws(() => loadConfig(root), /self-contained SVG/);
  writeFileSync(path, '<svg viewBox="0 0 100 100"><script>alert(1)</script></svg>');
  assert.throws(() => loadConfig(root), /self-contained SVG/);
});
test('generates real custom platform icons, detects corruption, and restores default selection', async t => {
  const root = fixture(t, { name: 'Acme' });
  await configure(root);
  const icon = readFileSync(join(root, '.branding/icon.ico'));
  assert.equal(icon.readUInt16LE(2), 1);
  assert.equal(icon.readUInt16LE(4), 4);
  const icns = readFileSync(join(root, '.branding/icon.icns'));
  assert.equal(icns.subarray(0,4).toString(), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  const mobile = readFileSync(join(root, 'apps/mobile/assets/brand/icon.png'));
  assert.equal(mobile.readUInt32BE(16), 1024);
  assert.equal(mobile.readUInt32BE(20), 1024);
  await configure(root, { check: true });
  writeFileSync(join(root, 'apps/web/public/brand/icon-192.png'), 'corrupt');
  await assert.rejects(configure(root, { check: true }), /stale/);
  await configure(root);
  await configure(root, { check: true });
  writeFileSync(join(root, 'brand.config.json'), '{"name":"Multica"}');
  const restored = await configure(root);
  assert.equal(restored.custom, false);
  assert.equal(restored.logo, '');
});
test('supplied artwork controls generated icons and asset edits invalidate the cache', async t => {
  const root = fixture(t, { name: 'Acme', assets: { appIcon: 'icon.svg' } });
  const source = color => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${color}"/></svg>`;
  writeFileSync(join(root, 'icon.svg'), source('#ff0000'));
  await configure(root);
  const { default: sharp } = await import('sharp');
  const pixel = async () => [...(await sharp(join(root, 'apps/mobile/assets/brand/icon.png')).removeAlpha().raw().toBuffer()).subarray(0,3)];
  assert.deepEqual(await pixel(), [255,0,0]);
  writeFileSync(join(root, 'icon.svg'), source('#00ff00'));
  await assert.rejects(configure(root, { check: true }), /stale/);
  await configure(root);
  assert.deepEqual(await pixel(), [0,255,0]);
});
test('independent deployments have no official URL fallback and optional services are off', t => {
  const repo = fixture(t, { name: 'Example', deployment: { mode: 'independent' } });
  const brand = loadConfig(repo);
  assert.equal(brand.deployment.independent, true);
  assert.ok(Object.values(brand.links).every(value => value === ''));
  assert.ok(Object.values(brand.deployment.services).every(value => value === ''));
  assert.ok(Object.values(brand.deployment.features).every(value => value === false));
});
test('independent deployments reject official origins and secret-bearing service URLs', t => {
  for (const services of [{ apiUrl: 'https://api.multica.ai' }, { appUrl: 'https://multica.ai./login' }, { themeRegistryUrl: 'https://raw.githubusercontent.com/multica-ai/multica-themes/index/index.json' }, { apiUrl: 'https://user:secret@api.example.com' }]) {
    const repo = fixture(t, { name: 'Example', deployment: { mode: 'independent', services } });
    assert.throws(() => loadConfig(repo));
  }
});

test('native identity is shared by packaging, clients and the compiled backend', async t => {
  const identity = { desktopAppId: 'org.example.desktop', urlScheme: 'example-brand', mobileBundleId: 'org.example.mobile', mobileSlug: 'example-mobile' };
  const repo = fixture(t, { name: '星河', identity });
  const brand = await configure(repo);
  assert.deepEqual(brand.identity, identity);
  assert.equal(desktopOverrides(brand).appId, identity.desktopAppId);
  assert.deepEqual(desktopOverrides(brand).protocols[0].schemes, [identity.urlScheme]);
  for (const file of ['packages/core/brand/generated.ts', 'packages/ui/lib/brand.generated.ts', 'apps/mobile/lib/brand.generated.ts', 'apps/desktop/src/shared/brand.generated.ts']) {
    assert.match(readFileSync(join(repo, file), 'utf8'), /example-brand/);
  }
  const source = readFileSync(join(repo, 'server/internal/deployment/generated.go'), 'utf8');
  const encoded = source.match(/buildConfigBase64 = "([^"]+)"/)[1];
  assert.deepEqual(JSON.parse(Buffer.from(encoded, 'base64')).identity, identity);
  await configure(repo, { check: true });
});
test('rejects invalid native identities and reserved URL schemes', t => {
  for (const identity of [{urlScheme:'https'}, {urlScheme:'file'}, {urlScheme:'Bad Scheme'}, {desktopAppId:'bad/id'}, {mobileBundleId:'bad'}, {mobileSlug:'Bad slug'}, {typo:true}]) {
    assert.throws(() => loadConfig(fixture(t, {name:'Example', identity})));
  }
});
