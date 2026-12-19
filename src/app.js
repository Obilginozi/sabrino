(() => {
  const { site, hero: heroId, categories } = JSON.parse(document.getElementById('data').textContent);
  const $ = (id) => document.getElementById(id);
  const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  // Flatten: every collection knows its category and position.
  const collections = [];
  categories.forEach((cat) => {
    cat.slug = slugify(cat.name);
    cat.collections.forEach((c) => {
      c.slug = slugify(c.name);
      c.category = cat;
      c.cover = c.items.find((it) => it.id === c.cover) ?? c.items.find((it) => !it.cut) ?? c.items[0];
      // The film, when there is one, leads the gallery.
      c.list = (c.video ? [{ ...c.video, id: c.video.poster, film: true }] : []).concat(c.items);
      collections.push(c);
    });
  });
  const bySlug = new Map(collections.map((c) => [c.slug, c]));
  const allItems = collections.flatMap((c) => c.items);
  const total = allItems.length;

  const srcset = (it) => it.sizes.map((w) => `img/${it.id}-${w}.webp ${w}w`).join(', ');
  const src = (it, w) => `img/${it.id}-${it.sizes.find((s) => s >= w) ?? it.sizes.at(-1)}.webp`;
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  // ---- Scroll engine: one rAF loop; Lenis advances first, then each stage reads its progress.
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const range = (v, a, b) => clamp((v - a) / (b - a));
  const smooth = (t) => t * t * (3 - 2 * t);
  const easeOut = (t) => 1 - (1 - t) ** 3;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lenis = !reduced && window.Lenis ? new window.Lenis({ lerp: 0.09, smoothWheel: true, wheelMultiplier: 0.9 }) : null;
  const subs = new Set();
  const drive = (section, render) => {
    let last = -1;
    subs.add(() => {
      if (section.offsetParent === null) return;
      const rect = section.getBoundingClientRect();
      const vh = window.innerHeight;
      if (rect.bottom < 0 || rect.top > vh) return;
      const p = clamp(-rect.top / Math.max(1, rect.height - vh));
      if (Math.abs(p - last) < 0.00005) return;
      last = p;
      render(p);
    });
  };
  const loop = (t) => { lenis?.raf(t); subs.forEach((fn) => fn(t)); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  const scrollToEl = (el, immediate = false) => {
    const y = el.getBoundingClientRect().top + window.scrollY - $('bar').offsetHeight - 24;
    if (lenis) lenis.scrollTo(y, immediate ? { immediate: true, force: true } : { duration: 1.4 });
    else window.scrollTo({ top: y, behavior: immediate ? 'auto' : 'smooth' });
  };
  const scrollTop = () => (lenis ? lenis.scrollTo(0, { immediate: true, force: true }) : window.scrollTo(0, 0));

  // ---- Intro: a window onto one room opens until it fills the screen.
  // 0.00–0.08  hold: a small window on the paper, title in ink around it
  // 0.04–0.62  the window opens to full bleed while the picture settles from 1.35 to 1
  // 0.10–0.38  the title drifts up and fades
  // 0.62–0.82  the caption arrives over the full picture
  const BEATS = { open: [0.04, 0.62], title: [0.1, 0.38], caption: [0.62, 0.82] };
  const intro = $('top');
  const hero = allItems.find((it) => it.id === heroId)
    ?? allItems.filter((it) => !it.cut).reduce((a, b) => (b.w / b.h > a.w / a.h ? b : a), allItems[0]);
  if (hero) {
    const win = $('intro-window');
    const img = new Image();
    img.srcset = srcset(hero);
    img.sizes = '100vw';
    img.src = src(hero, 1920);
    img.alt = '';
    img.fetchPriority = 'high';
    win.style.background = hero.c;
    win.append(img);
    const title = $('intro-title');
    const caption = $('intro-caption');
    const cue = $('intro-cue');
    caption.textContent = `${plural(collections.length, 'collection')}, ${total} images`;
    drive(intro, (p) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w0 = vw < 700 ? 0.56 : 0.3;
      const h0 = vw < 700 ? 0.5 : 0.56;
      const o = smooth(range(p, ...BEATS.open));
      win.style.setProperty('--ix', `${lerp((1 - w0) / 2 * vw, 0, o)}px`);
      win.style.setProperty('--it', `${lerp((1 - h0) / 2 * vh, 0, o)}px`);
      win.style.setProperty('--ir', `${lerp(6, 0, o)}px`);
      win.style.setProperty('--shade', String(range(p, 0.5, 0.75)));
      img.style.transform = `scale(${lerp(1.35, 1, o)})`;
      const t = easeOut(range(p, ...BEATS.title));
      title.style.opacity = String(1 - t);
      title.style.transform = `translate3d(0, ${-t * 14}vh, 0)`;
      const c = easeOut(range(p, ...BEATS.caption));
      caption.style.opacity = String(c);
      caption.style.transform = `translate3d(0, ${(1 - c) * 16}px, 0)`;
      cue.style.opacity = String(1 - range(p, 0, 0.06));
    });
  } else {
    intro.style.height = '100svh';
  }

  // ---- Lazy images: load the srcset as a tile nears the viewport.
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.srcset = e.target.dataset.srcset;
      io.unobserve(e.target);
    }
  }, { rootMargin: '700px 0px' }) : null;
  const lazy = (img, it) => {
    img.decoding = 'async';
    img.onload = () => img.classList.add('loaded');
    if (io) { img.dataset.srcset = srcset(it); io.observe(img); } else img.srcset = srcset(it);
  };

  // ---- Overview: categories, each a grid of collection covers.
  const overview = $('overview');
  const barNav = $('bar-nav');
  if (!collections.length) {
    overview.innerHTML = '<section class="empty"><h2>No images yet</h2><p>Run the import script and push to publish the catalogue here.</p></section>';
  }
  categories.forEach((cat, ci) => {
    const sec = document.createElement('section');
    sec.className = 'cat';
    sec.id = `cat-${cat.slug}`;
    const count = cat.collections.reduce((n, c) => n + c.items.length, 0);
    sec.innerHTML = `<header class="cat-head"><span class="cat-no">${String(ci + 1).padStart(2, '0')}</span><h2></h2><p>${plural(cat.collections.length, 'collection')} · ${count} images</p></header><ul class="cards"></ul>`;
    sec.querySelector('h2').textContent = cat.name;
    const ul = sec.querySelector('.cards');
    for (const c of cat.collections) {
      const li = document.createElement('li');
      li.innerHTML = `<a class="card" href="#/${c.slug}"><div class="card-frame"><img alt="" sizes="(max-width: 600px) 92vw, (max-width: 1100px) 46vw, 30vw"></div><div class="card-text"><b></b><span>${c.items.length}${c.video ? ' · film' : ''}</span></div></a>`;
      li.querySelector('b').textContent = c.name;
      li.querySelector('.card-frame').style.background = c.cover.c;
      lazy(li.querySelector('img'), c.cover);
      ul.append(li);
    }
    overview.append(sec);
    const b = document.createElement('button');
    b.textContent = cat.name;
    b.addEventListener('click', () => {
      if (route().slug) {
        history.pushState(null, '', '#/');
        lastSlug = null;
        go();
        requestAnimationFrame(() => scrollToEl(sec, true));
      } else scrollToEl(sec);
    });
    barNav.append(b);
  });

  // ---- Justified rows that keep every image's proportions.
  function justify(rows, list, onOpen) {
    const vw = window.innerWidth;
    const target = vw < 600 ? 200 : vw < 1100 ? 290 : 380;
    const gap = 6;
    const width = rows.clientWidth;
    const frag = document.createDocumentFragment();
    let row = [];
    let ratio = 0;
    const flush = (last) => {
      if (!row.length) return;
      const h = last ? Math.min(target, (width - gap * (row.length - 1)) / ratio) : (width - gap * (row.length - 1)) / ratio;
      const el = document.createElement('div');
      el.className = 'row';
      for (const it of row) el.append(tile(it, h * (it.w / it.h), h, list.indexOf(it), onOpen));
      frag.append(el);
      row = []; ratio = 0;
    };
    for (const it of list) {
      row.push(it);
      ratio += it.w / it.h;
      if ((width - gap * (row.length - 1)) / ratio <= target) flush(false);
    }
    flush(true);
    rows.replaceChildren(frag);
  }
  function tile(it, w, h, i, onOpen) {
    const b = document.createElement('button');
    b.className = `tile${it.film ? ' tile-film' : ''}`;
    b.style.width = `${w}px`;
    b.style.height = `${h}px`;
    b.style.background = it.c;
    b.setAttribute('aria-label', it.film ? 'Play film' : `Open image ${i + 1}`);
    if (it.film) {
      const v = document.createElement('video');
      Object.assign(v, { muted: true, loop: true, playsInline: true, autoplay: !reduced, preload: 'metadata' });
      v.poster = src(it, 1080);
      v.src = it.src;
      b.append(v);
      const tag = document.createElement('span');
      tag.className = 'film-tag';
      tag.textContent = 'Film';
      b.append(tag);
    } else {
      const img = document.createElement('img');
      img.alt = '';
      img.sizes = `${Math.ceil(w)}px`;
      lazy(img, it);
      b.append(img);
    }
    b.addEventListener('click', () => onOpen(i, b));
    return b;
  }

  // ---- Collection page.
  const home = $('home');
  const detail = $('detail');
  let current = null;
  function renderDetail(c) {
    const i = collections.indexOf(c);
    const prev = collections[(i - 1 + collections.length) % collections.length];
    const next = collections[(i + 1) % collections.length];
    detail.innerHTML = `
      <header class="detail-head">
        <p class="eyebrow"><span></span> · ${String(i + 1).padStart(2, '0')} / ${collections.length}</p>
        <h1></h1>
        <p class="detail-meta">${plural(c.items.length, 'image')}${c.video ? ' and a short film' : ''}</p>
      </header>
      <div class="rows"></div>
      <nav class="pager" aria-label="More collections">
        <a href="#/${prev.slug}" class="pager-link prev"><span>Previous</span><b></b></a>
        <a href="#/" class="pager-all">All collections</a>
        <a href="#/${next.slug}" class="pager-link next"><span>Next</span><b></b></a>
      </nav>`;
    detail.querySelector('.eyebrow span').textContent = c.category.name;
    detail.querySelector('h1').textContent = c.name;
    detail.querySelector('.prev b').textContent = prev.name;
    detail.querySelector('.next b').textContent = next.name;
    justify(detail.querySelector('.rows'), c.list, (k, from) => open(c.list, k, from));
  }

  // ---- Routing: #/ is the overview, #/<collection> a collection page.
  const route = () => {
    const m = location.hash.match(/^#\/([\w-]+)/);
    return { slug: m && bySlug.has(m[1]) ? m[1] : null };
  };
  const bar = $('bar');
  let lastSlug = null;
  function go() {
    if (!viewer.hidden) close();
    const { slug } = route();
    current = slug ? bySlug.get(slug) : null;
    home.hidden = !!current;
    detail.hidden = !current;
    $('bar-back').hidden = !current;
    barNav.hidden = !!current;
    document.body.classList.toggle('on-detail', !!current);
    if (current) {
      renderDetail(current);
      detail.classList.remove('enter'); void detail.offsetWidth; detail.classList.add('enter');
      document.title = `${current.name} · ${site.title}`;
      $('foot-text').textContent = `${current.name} · ${plural(current.items.length, 'image')}`;
      scrollTop();
      lastSlug = slug;
    } else {
      detail.replaceChildren();
      document.title = site.title;
      $('foot-text').textContent = total ? `${plural(collections.length, 'collection')} · ${total} images` : '';
      const card = lastSlug && overview.querySelector(`a[href="#/${lastSlug}"]`);
      if (card) requestAnimationFrame(() => scrollToEl(card.closest('li'), true));
      else if (!location.hash.startsWith('#/')) scrollTop();
      lastSlug = null;
    }
    lenis?.resize();
    updateBar();
  }
  function updateBar() {
    const solid = !!current || !hero || window.scrollY > intro.offsetHeight - window.innerHeight * 0.6;
    bar.classList.toggle('show', solid);
  }
  window.addEventListener('scroll', updateBar, { passive: true });
  window.addEventListener('hashchange', go);
  $('foot-top').addEventListener('click', (e) => {
    e.preventDefault();
    if (lenis) lenis.scrollTo(0, { duration: 1.6 }); else window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  let rw = window.innerWidth;
  let t;
  window.addEventListener('resize', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (window.innerWidth === rw) return;
      rw = window.innerWidth;
      if (current) justify(detail.querySelector('.rows'), current.list, (k, from) => open(current.list, k, from));
    }, 150);
  });

  // ---- Viewer
  const viewer = $('viewer');
  const vimg = $('viewer-img');
  const vvid = $('viewer-video');
  let list = [];
  let cur = 0;
  let opener = null;

  function show(i) {
    cur = (i + list.length) % list.length;
    const it = list[cur];
    $('viewer-count').textContent = `${cur + 1} / ${list.length}`;
    if (it.film) {
      vimg.hidden = true;
      vvid.hidden = false;
      vvid.poster = src(it, 1080);
      vvid.src = it.src;
      vvid.play().catch(() => {});
    } else {
      vvid.pause();
      vvid.hidden = true;
      vvid.removeAttribute('src');
      vimg.hidden = false;
      vimg.classList.add('swap');
      const next = new Image();
      next.src = src(it, Math.min(1920, window.innerWidth * (window.devicePixelRatio || 1)));
      const done = () => { vimg.src = next.src; vimg.classList.remove('swap'); };
      next.decode ? next.decode().catch(() => {}).finally(done) : done();
    }
    // Warm the neighbours.
    [cur + 1, cur - 1].forEach((n) => { const nb = list[(n + list.length) % list.length]; if (!nb.film) new Image().src = src(nb, 1080); });
  }
  function open(l, i, from) {
    list = l;
    opener = from;
    viewer.hidden = false;
    document.body.classList.add('locked');
    lenis?.stop();
    show(i);
    $('viewer-close').focus();
  }
  function close() {
    viewer.hidden = true;
    document.body.classList.remove('locked');
    lenis?.start();
    vimg.removeAttribute('src');
    vvid.pause();
    vvid.removeAttribute('src');
    opener?.focus({ preventScroll: true });
  }
  $('viewer-close').onclick = close;
  $('viewer-prev').onclick = () => show(cur - 1);
  $('viewer-next').onclick = () => show(cur + 1);
  $('viewer-stage').addEventListener('click', (e) => { if (e.target !== vimg && e.target !== vvid) close(); });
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

  go();
})();
