# Catalogue site

A quiet, fast gallery for showing a furniture catalogue. No brand names: only the pieces.

## Updating the images

The originals stay outside the repository. `collections.json` maps their folders to
named collections in categories, and names the intro image and any file to leave out
(for example a render with a logo on it).

```bash
npm install
node scripts/import.mjs /path/to/catalogue   # writes media/ (optimised webp, short films)
npm run build && npm run serve               # preview at http://localhost:3000
```

Commit `media/` and push to `main`: GitHub Actions builds and publishes the site.

- Images are re-encoded as webp at 480, 1080 and 1920 px; file names and metadata (EXIF, GPS) are dropped.
- A collection with `"video"` gets a 30-second muted loop and eight still frames from it.
- Rooms come first in each collection, pieces on a white ground after them.

## Title

Edit `site.json` to change the heading and the line under it.
