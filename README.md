# Catalogue site

A quiet, fast gallery for showing a furniture catalogue. No brand names: only the images.

## Adding images

Put photos (`jpg`, `png`, `webp`, `tif`) or PDF catalogues into `catalog/`.

- Each sub-folder becomes a collection: `catalog/01 Living/`, `catalog/02 Dining/` …
  The leading number sets the order and is not shown.
- PDFs are split into one image per page.
- File names are never shown; images are renamed and their metadata (EXIF, GPS) is removed.

Push to `main` and GitHub Actions rebuilds and publishes the site.

## Title

Edit `site.json` to change the heading and the line under it.

## Local preview

```bash
npm install
npm run build
npm run serve
```
