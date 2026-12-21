import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
function files(folder) {
  return readdirSync(folder, {withFileTypes: true}).flatMap(entry => {
    const file = resolve(folder, entry.name);
    return entry.isDirectory() ? files(file) : file.endsWith('.json') ? [file] : [];
  });
}
test('application translations resolve the product name through the global brand variable', () => {
  const leaks = [];
  function inspect(value, location) {
    if (typeof value === 'string' && (value.includes('Multica') || value.includes('support@multica.ai'))) leaks.push(location);
    else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) inspect(child, `${location}.${key}`);
  }
  for (const directory of ['packages/views/locales', 'apps/mobile/locales']) {
    for (const file of files(resolve(root, directory))) inspect(JSON.parse(readFileSync(file, 'utf8')), file);
  }
  assert.deepEqual(leaks, [], 'User-facing translations must use {{brandName}}');
});
