// Builds the static site into dist/.
// Put images (jpg, png, webp, tif) or PDF catalogues into catalog/.
// Each sub-folder of catalog/ becomes one collection; files at the top level
// form a single collection. A leading number in a folder name ("01 Dining")
// sets the order and is not shown.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const catalogDir = path.join(root, 'catalog');
const dist = path.join(root, 'dist');
const cache = path.join(root, '.cache');
const WIDTHS = [640, 1280, 2200];
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.avif']);

const site = JSON.parse(fs.readFileSync(path.join(root, 'site.json'), 'utf8'));
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byName = (a, b) => collator.compare(a, b);
const displayName = (name) => name.replace(/^\s*\d+[\s._-]*/, '').trim() || name;
const hash = (buf) => createHash('sha1').update(buf).digest('hex').slice(0, 12);

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'img'), { recursive: true });
fs.mkdirSync(path.join(cache, 'img'), { recursive: true });
fs.mkdirSync(path.join(cache, 'pdf'), { recursive: true });

// Expand a file into one or more source image paths (PDF pages become images).
function sources(file) {
  const ext = path.extname(file).toLowerCase();
  if (IMAGE_EXT.has(ext)) return [file];
  if (ext !== '.pdf') return [];
  const key = hash(fs.readFileSync(file));
  const out = path.join(cache, 'pdf', key);
  if (!fs.existsSync(out)) {
    fs.mkdirSync(out, { recursive: true });
    execFileSync('pdftoppm', ['-r', '170', '-jpeg', '-jpegopt', 'quality=94', file, path.join(out, 'p')]);
  }
  return fs.readdirSync(out).sort(byName).map((f) => path.join(out, f));
}

async function processImage(src) {
  const buf = fs.readFileSync(src);
  const id = hash(buf);
  const metaFile = path.join(cache, 'img', `${id}.json`);
  let meta;
  if (fs.existsSync(metaFile)) {
    meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  } else {
    const base = sharp(buf).rotate(); // honour EXIF orientation; metadata is dropped on output
    const { width, height } = await base.metadata().then((m) =>
      m.orientation >= 5 ? { width: m.height, height: m.width } : m);
    const widths = WIDTHS.filter((w) => w < width).concat(Math.min(width, WIDTHS.at(-1)));
    const uniq = [...new Set(widths)];
    for (const w of uniq) {
      await sharp(buf).rotate().resize({ width: w, withoutEnlargement: true })
        .webp({ quality: w > 1500 ? 84 : 80 })
        .toFile(path.join(cache, 'img', `${id}-${w}.webp`));
    }
    const { dominant } = await sharp(buf).stats();
    meta = { id, w: width, h: height, sizes: uniq,
      c: `rgb(${dominant.r},${dominant.g},${dominant.b})` };
    fs.writeFileSync(metaFile, JSON.stringify(meta));
  }
  for (const w of meta.sizes) {
    fs.copyFileSync(path.join(cache, 'img', `${id}-${w}.webp`), path.join(dist, 'img', `${id}-${w}.webp`));
  }
  return meta;
}

const collections = [];
const entries = fs.existsSync(catalogDir) ? fs.readdirSync(catalogDir, { withFileTypes: true }) : [];
const topFiles = entries.filter((e) => e.isFile()).map((e) => e.name).sort(byName);
const folders = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort(byName);

async function collect(name, dir, files) {
  const items = [];
  const seen = new Set();
  for (const f of files) {
    for (const src of sources(path.join(dir, f))) {
      const meta = await processImage(src);
      if (seen.has(meta.id)) continue;
      seen.add(meta.id);
      items.push(meta);
    }
  }
  if (items.length) collections.push({ name, items });
}

if (topFiles.length) await collect(site.title || 'Collection', catalogDir, topFiles);
for (const folder of folders) {
  const dir = path.join(catalogDir, folder);
  const files = fs.readdirSync(dir).filter((f) => !f.startsWith('.')).sort(byName);
  await collect(displayName(folder), dir, files);
}

const data = { site, collections };
let html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
html = html
  .replaceAll('{{title}}', esc(site.title))
  .replaceAll('{{subtitle}}', esc(site.subtitle))
  .replace('{{data}}', JSON.stringify(data).replace(/</g, '\\u003c'));
fs.writeFileSync(path.join(dist, 'index.html'), html);
for (const f of ['style.css', 'app.js']) fs.copyFileSync(path.join(root, 'src', f), path.join(dist, f));
for (const f of ['lenis.min.js', 'lenis.css']) fs.copyFileSync(path.join(root, 'node_modules', 'lenis', 'dist', f), path.join(dist, f));
fs.writeFileSync(path.join(dist, '.nojekyll'), '');
fs.writeFileSync(path.join(dist, 'robots.txt'), 'User-agent: *\nDisallow: /\n');

const count = collections.reduce((n, c) => n + c.items.length, 0);
console.log(`Built ${count} images in ${collections.length} collection(s).`);
