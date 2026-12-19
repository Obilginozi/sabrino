// Imports the catalogue from a local folder into media/, which is committed.
//   node scripts/import.mjs /path/to/catalogue
// collections.json maps source folders to named collections. Output files are
// named by content hash only, and metadata (EXIF, GPS) is dropped on encode.
// Videos named in collections.json become a short muted loop plus still frames.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const source = process.argv[2];
if (!source || !fs.existsSync(source)) {
  console.error('Usage: node scripts/import.mjs /path/to/catalogue');
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(path.join(root, 'collections.json'), 'utf8'));
const media = path.join(root, 'media');
const cache = path.join(root, '.cache');
const WIDTHS = [480, 1080, 1920];
const QUALITY = { 480: 74, 1080: 78, 1920: 80 };
const IMAGE = /\.(jpe?g|png|webp|tiff?)$/i;
const STILLS = 8;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const hash = (buf) => createHash('sha1').update(buf).digest('hex').slice(0, 12);
const nfc = (s) => s.normalize('NFC');
const excluded = new Set((config.exclude ?? []).map(nfc));

fs.rmSync(media, { recursive: true, force: true });
for (const d of ['img', 'video']) fs.mkdirSync(path.join(media, d), { recursive: true });
for (const d of ['img', 'stills']) fs.mkdirSync(path.join(cache, d), { recursive: true });

async function processImage(file) {
  const buf = fs.readFileSync(file);
  const id = hash(buf);
  const metaFile = path.join(cache, 'img', `${id}.json`);
  let meta = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : null;
  if (!meta || meta.v !== 2) {
    // Decode the full file once, down to the largest size, and derive the rest from that.
    const { data: big, info } = await sharp(buf, { limitInputPixels: false }).rotate()
      .resize({ width: WIDTHS.at(-1), height: WIDTHS.at(-1), fit: 'inside', withoutEnlargement: true })
      .toBuffer({ resolveWithObject: true });
    const sizes = [...new Set(WIDTHS.filter((w) => w < info.width).concat(Math.min(info.width, WIDTHS.at(-1))))];
    for (const w of sizes) {
      await sharp(big).resize({ width: w }).webp({ quality: QUALITY[w] ?? 80, effort: 5 })
        .toFile(path.join(cache, 'img', `${id}-${w}.webp`));
    }
    const { dominant } = await sharp(big).stats();
    // A product shot on a plain white ground: nearly every edge pixel is close to white.
    const { data: px } = await sharp(big).resize(48, 48, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let edge = 0, white = 0;
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
      if (x > 1 && x < 46 && y > 1 && y < 46) continue;
      const i = (y * 48 + x) * 3;
      edge++;
      if (px[i] > 228 && px[i + 1] > 228 && px[i + 2] > 228) white++;
    }
    meta = { v: 2, id, w: info.width, h: info.height, sizes, c: `rgb(${dominant.r},${dominant.g},${dominant.b})`, cut: white / edge > 0.82 };
    fs.writeFileSync(metaFile, JSON.stringify(meta));
  }
  for (const w of meta.sizes) {
    fs.copyFileSync(path.join(cache, 'img', `${id}-${w}.webp`), path.join(media, 'img', `${id}-${w}.webp`));
  }
  const { v, ...out } = meta;
  return out;
}

// A short muted loop for the page, plus evenly spaced stills for the gallery.
async function processVideo(file) {
  const key = hash(fs.readFileSync(file));
  const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
  const clip = path.join(cache, `${key}.mp4`);
  if (!fs.existsSync(clip)) {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-t', String(Math.min(dur, 30)), '-map_metadata', '-1',
      '-vf', 'scale=720:-2,fps=30', '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-pix_fmt', 'yuv420p',
      '-an', '-movflags', '+faststart', clip]);
  }
  const vid = hash(fs.readFileSync(clip));
  fs.copyFileSync(clip, path.join(media, 'video', `${vid}.mp4`));
  const stills = [];
  for (let k = 0; k < STILLS; k++) {
    const out = path.join(cache, 'stills', `${key}-${k}.jpg`);
    if (!fs.existsSync(out)) {
      const t = dur * (0.06 + 0.88 * (k / (STILLS - 1)));
      // Pick the most representative frame of a one-second window, which avoids most motion blur.
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', t.toFixed(2), '-i', file, '-t', '1', '-vf', 'thumbnail=30', '-frames:v', '1', '-q:v', '2', out]);
    }
    stills.push(await processImage(out));
  }
  const poster = stills[0];
  return { video: { src: `video/${vid}.mp4`, poster: poster.id, w: poster.w, h: poster.h, c: poster.c, sizes: poster.sizes }, stills };
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

const workers = Math.max(2, Math.min(6, os.cpus().length - 2));
const heroPath = config.hero ? nfc(path.join(source, config.hero)) : null;
let hero = null;
const categories = [];
for (const cat of config.categories) {
  const collections = [];
  for (const col of cat.collections) {
    const files = [];
    for (const folder of col.folders) {
      const dir = path.join(source, folder);
      if (!fs.existsSync(dir)) { console.warn(`Missing folder: ${folder}`); continue; }
      for (const f of fs.readdirSync(dir).filter((f) => IMAGE.test(f)).sort(collator.compare)) {
        if (!excluded.has(nfc(`${folder}/${f}`))) files.push(path.join(dir, f));
      }
    }
    const seen = new Set();
    const metas = (await pool(files, workers, async (f) => ({ f, m: await processImage(f) })))
      .filter(({ m }) => !seen.has(m.id) && seen.add(m.id));
    const coverPath = col.cover ? nfc(path.join(source, col.cover)) : null;
    let cover = null;
    for (const { f, m } of metas) {
      if (nfc(f) === heroPath) hero = m.id;
      if (nfc(f) === coverPath) cover = m;
    }
    if (col.cover && !cover) console.warn(`Cover not found: ${col.cover}`);
    let items = metas.map(({ m }) => m);
    let video = null;
    if (col.video) {
      const v = await processVideo(path.join(source, col.video));
      video = v.video;
      items = items.concat(v.stills.slice(1)); // the first still is the poster of the film
    }
    // Rooms and details first, then the pieces on their own.
    // The cover leads the gallery.
    if (cover) items = [cover, ...items.filter((m) => m !== cover)];
    items = items.filter((m) => !m.cut).concat(items.filter((m) => m.cut));
    if (!items.length) { console.warn(`Empty: ${col.name}`); continue; }
    collections.push({ name: col.name, items, ...(cover && { cover: cover.id }), ...(video && { video }) });
    console.log(`${cat.name} / ${col.name}: ${items.length}${video ? ' + video' : ''}`);
  }
  if (collections.length) categories.push({ name: cat.name, collections });
}

fs.writeFileSync(path.join(media, 'catalog.json'), JSON.stringify({ hero, categories }));
const n = categories.flatMap((c) => c.collections).reduce((s, c) => s + c.items.length, 0);
const bytes = execFileSync('du', ['-sh', media]).toString().split('\t')[0];
console.log(`Imported ${n} images in ${categories.reduce((s, c) => s + c.collections.length, 0)} collections (${bytes}).`);
