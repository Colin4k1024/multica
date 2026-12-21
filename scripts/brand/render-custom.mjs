import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// ICO supports PNG entries; ICNS uses the standard PNG-backed size chunks.
export function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(([size, png], i) => {
    const at = 6 + 16 * i;
    header[at] = size === 256 ? 0 : size; header[at + 1] = header[at];
    header.writeUInt16LE(1, at + 4); header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8); header.writeUInt32LE(offset, at + 12); offset += png.length;
  });
  return Buffer.concat([header, ...pngs.map(([, png]) => png)]);
}
export function icns(pngs) {
  const chunks = pngs.map(([type, png]) => {
    const header = Buffer.alloc(8); header.write(type); header.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([header, png]);
  });
  const header = Buffer.alloc(8); header.write('icns'); header.writeUInt32BE(8 + chunks.reduce((n, b) => n + b.length, 0), 4);
  return Buffer.concat([header, ...chunks]);
}
export async function renderAssets(root, brand) {
  const files = [];
  const save = (path, bytes) => { const dest = resolve(root, path); mkdirSync(dirname(dest), { recursive: true }); writeFileSync(dest, bytes); files.push(path); };
  {
    const source = Buffer.from(brand.icon.split(',')[1], 'base64');
    const pngs = new Map();
    for (const size of [16, 24, 32, 48, 64, 128, 180, 192, 256, 512, 1024]) {
      const png = await sharp(source).resize(size, size, { fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' }).png().toBuffer(); pngs.set(size, png);
      save(`.branding/icons/${size}x${size}.png`, png);
    }
    save('.branding/icon.ico', ico([16,32,48,256].map(s => [s, pngs.get(s)])));
    const macPngs = new Map();
    for (const size of [16, 32, 64, 128, 256, 512, 1024]) {
      const margin = Math.round(size * 0.1);
      macPngs.set(size, await sharp(source).resize(size - margin * 2, size - margin * 2, { fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' }).extend({ top: margin, bottom: margin, left: margin, right: margin, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer());
    }
    save('.branding/icon.icns', icns([['icp4',16],['icp5',32],['icp6',64],['ic07',128],['ic08',256],['ic09',512],['ic10',1024]].map(([t,s]) => [t,macPngs.get(s)])));
    for (const app of ['web', 'docs']) for (const size of [32,180,192,512]) save(`apps/${app}/public/brand/icon-${size}.png`, pngs.get(size));
    save('apps/mobile/assets/brand/icon.png', pngs.get(1024));
  }
  return files;
}
