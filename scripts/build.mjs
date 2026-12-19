// Builds the static site into dist/ from media/ (made by scripts/import.mjs).
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dist = path.join(root, 'dist');
const media = path.join(root, 'media');
const site = JSON.parse(fs.readFileSync(path.join(root, 'site.json'), 'utf8'));
const catalogFile = path.join(media, 'catalog.json');
const catalog = fs.existsSync(catalogFile)
  ? JSON.parse(fs.readFileSync(catalogFile, 'utf8'))
  : { hero: null, categories: [] };

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
for (const d of ['img', 'video']) {
  if (fs.existsSync(path.join(media, d))) fs.cpSync(path.join(media, d), path.join(dist, d), { recursive: true });
}

const data = { site, ...catalog };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8')
  .replaceAll('{{title}}', esc(site.title))
  .replaceAll('{{subtitle}}', esc(site.subtitle))
  .replace('{{data}}', JSON.stringify(data).replace(/</g, '\\u003c'));
fs.writeFileSync(path.join(dist, 'index.html'), html);
for (const f of ['style.css', 'app.js']) fs.copyFileSync(path.join(root, 'src', f), path.join(dist, f));
for (const f of ['lenis.min.js', 'lenis.css']) fs.copyFileSync(path.join(root, 'node_modules', 'lenis', 'dist', f), path.join(dist, f));
fs.writeFileSync(path.join(dist, '.nojekyll'), '');
fs.writeFileSync(path.join(dist, 'robots.txt'), 'User-agent: *\nDisallow: /\n');

const cols = catalog.categories.flatMap((c) => c.collections);
console.log(`Built ${cols.reduce((n, c) => n + c.items.length, 0)} images in ${cols.length} collections.`);
