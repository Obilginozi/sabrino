(() => {
  const { site, collections } = JSON.parse(document.getElementById('data').textContent);
  const all = collections.flatMap((c) => c.items);
  const $ = (id) => document.getElementById(id);

  const srcset = (it) => it.sizes.map((w) => `img/${it.id}-${w}.webp ${w}w`).join(', ');
  const src = (it, w) => `img/${it.id}-${it.sizes.find((s) => s >= w) ?? it.sizes.at(-1)}.webp`;
  const slug = (s, i) => `c${i + 1}-` + s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  // Hero: the widest landscape image from the first collection.
  if (all.length) {
    const pool = collections[0].items;
    const hero = pool.reduce((a, b) => (b.w / b.h > a.w / a.h && b.w >= 1400 ? b : a), pool[0]);
    const img = new Image();
    img.srcset = srcset(hero);
    img.sizes = '100vw';
    img.src = src(hero, 2200);
    img.alt = '';
    img.fetchPriority = 'high';
    $('hero-media').style.background = hero.c;
    $('hero-media').append(img);
  }

  const nav = $('index');
  const main = $('collections');
  if (!all.length) {
    main.innerHTML = '<section class="empty"><h2>No images yet</h2><p>Add photos or PDF catalogues to the catalog folder and push to publish them here.</p></section>';
  }

  const sections = collections.map((c, i) => {
    const id = slug(c.name, i);
    if (collections.length > 1) {
      const a = document.createElement('a');
      a.href = `#${id}`;
      a.innerHTML = `${c.name}<sup>${c.items.length}</sup>`;
      nav.append(a);
    }
    const sec = document.createElement('section');
    sec.className = 'collection';
    sec.id = id;
    sec.innerHTML = `<div class="collection-head"><h2></h2><span>${c.items.length} ${c.items.length === 1 ? 'piece' : 'pieces'}</span></div><div class="rows"></div>`;
    sec.querySelector('h2').textContent = c.name;
    main.append(sec);
    return { c, sec, rows: sec.querySelector('.rows') };
  });

  const total = all.length;
  $('foot-text').textContent = total ? `${total} images` : '';

  // Justified rows that keep every image's proportions.
  function layout() {
    const vw = window.innerWidth;
    const target = vw < 600 ? 190 : vw < 1100 ? 280 : 360;
    const gap = 6;
    for (const { c, rows } of sections) {
      const width = rows.clientWidth;
      const frag = document.createDocumentFragment();
      let row = [];
      let ratio = 0;
      const flush = (last) => {
        if (!row.length) return;
        const h = last ? Math.min(target, (width - gap * (row.length - 1)) / ratio)
                       : (width - gap * (row.length - 1)) / ratio;
        const el = document.createElement('div');
        el.className = 'row';
        for (const it of row) {
          const w = h * (it.w / it.h);
          el.append(tile(it, w, h));
        }
        frag.append(el);
        row = []; ratio = 0;
      };
      for (const it of c.items) {
        row.push(it);
        ratio += it.w / it.h;
        if ((width - gap * (row.length - 1)) / ratio <= target) flush(false);
      }
      flush(true);
      rows.replaceChildren(frag);
    }
  }

  const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const img = e.target;
      img.srcset = img.dataset.srcset;
      io.unobserve(img);
    }
  }, { rootMargin: '600px 0px' }) : null;

  function tile(it, w, h) {
    const b = document.createElement('button');
    b.className = 'tile';
    b.style.width = `${w}px`;
    b.style.height = `${h}px`;
    b.style.background = it.c;
    b.setAttribute('aria-label', `Open image ${all.indexOf(it) + 1} of ${total}`);
    const img = document.createElement('img');
    img.alt = '';
    img.sizes = `${Math.ceil(w)}px`;
    img.decoding = 'async';
    img.onload = () => img.classList.add('loaded');
    if (io) { img.dataset.srcset = srcset(it); io.observe(img); } else img.srcset = srcset(it);
    b.append(img);
    b.addEventListener('click', () => open(all.indexOf(it), b));
    return b;
  }

  layout();
  let rw = window.innerWidth;
  let t;
  window.addEventListener('resize', () => {
    clearTimeout(t);
    t = setTimeout(() => { if (window.innerWidth !== rw) { rw = window.innerWidth; layout(); } }, 150);
  });

  // Highlight the collection in view.
  if (sections.length > 1 && 'IntersectionObserver' in window) {
    const links = [...nav.querySelectorAll('a')];
    const so = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        links.forEach((l) => l.setAttribute('aria-current', String(l.hash === `#${e.target.id}`)));
        nav.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach((s) => so.observe(s.sec));
  }

  // Viewer
  const viewer = $('viewer');
  const vimg = $('viewer-img');
  let cur = 0;
  let opener = null;

  function show(i) {
    cur = (i + total) % total;
    const it = all[cur];
    vimg.classList.add('swap');
    const next = new Image();
    next.src = src(it, Math.min(2200, window.innerWidth * (window.devicePixelRatio || 1)));
    next.decode?.().catch(() => {}).finally(() => {
      vimg.src = next.src;
      vimg.classList.remove('swap');
    }) ?? (vimg.src = next.src);
    $('viewer-count').textContent = `${cur + 1} / ${total}`;
    // Warm the neighbours.
    [cur + 1, cur - 1].forEach((n) => { new Image().src = src(all[(n + total) % total], 1280); });
  }
  function open(i, from) {
    opener = from;
    viewer.hidden = false;
    document.body.style.overflow = 'hidden';
    show(i);
    $('viewer-close').focus();
  }
  function close() {
    viewer.hidden = true;
    document.body.style.overflow = '';
    vimg.removeAttribute('src');
    opener?.focus({ preventScroll: true });
  }
  $('viewer-close').onclick = close;
  $('viewer-prev').onclick = () => show(cur - 1);
  $('viewer-next').onclick = () => show(cur + 1);
  $('viewer-stage').addEventListener('click', (e) => { if (e.target !== vimg) close(); });
  document.addEventListener('keydown', (e) => {
    if (viewer.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') show(cur + 1);
    else if (e.key === 'ArrowLeft') show(cur - 1);
    else if (e.key === 'Tab') {
      const f = [...viewer.querySelectorAll('button')].filter((b) => b.offsetParent);
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { f.at(-1).focus(); e.preventDefault(); }
      else if (!e.shiftKey && i === f.length - 1) { f[0].focus(); e.preventDefault(); }
    }
  });
  let sx = null;
  const stage = $('viewer-stage');
  stage.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx;
    if (Math.abs(dx) > 50) show(cur + (dx < 0 ? 1 : -1));
    sx = null;
  });
})();
