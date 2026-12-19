(() => {
  const { site, collections } = JSON.parse(document.getElementById('data').textContent);
  const all = collections.flatMap((c) => c.items);
  const $ = (id) => document.getElementById(id);

  const srcset = (it) => it.sizes.map((w) => `img/${it.id}-${w}.webp ${w}w`).join(', ');
  const src = (it, w) => `img/${it.id}-${it.sizes.find((s) => s >= w) ?? it.sizes.at(-1)}.webp`;
  const slug = (s, i) => `c${i + 1}-` + s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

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
  const glide = (target) => {
    const el = document.querySelector(target);
    if (!el) return;
    if (lenis) lenis.scrollTo(el, { duration: 1.6 }); else el.scrollIntoView();
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || a.hash.length < 2) return;
    e.preventDefault();
    glide(a.hash);
  });

  // ---- Intro: the widest landscape image of the first collection.
  // 0.00–0.08  hold: a small window on the paper, title in ink around it
  // 0.04–0.62  the window opens to full bleed while the picture settles from 1.35 to 1
  // 0.10–0.38  the title drifts up and fades
  // 0.62–0.82  the caption arrives over the full picture
  const BEATS = { open: [0.04, 0.62], title: [0.1, 0.38], caption: [0.62, 0.82] };
  const intro = $('top');
  const win = $('intro-window');
  if (all.length) {
    const pool = collections[0].items;
    const hero = pool.reduce((a, b) => (b.w / b.h > a.w / a.h && b.w >= 1400 ? b : a), pool[0]);
    const img = new Image();
    img.srcset = srcset(hero);
    img.sizes = '100vw';
    img.src = src(hero, 2200);
    img.alt = '';
    img.fetchPriority = 'high';
    win.style.background = hero.c;
    win.append(img);
    const title = $('intro-title');
    const caption = $('intro-caption');
    const cue = $('intro-cue');
    caption.textContent = `${all.length} pieces in ${collections.length} ${collections.length === 1 ? 'collection' : 'collections'}`;
    drive(intro, (p) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Starting window: a portrait opening, about 30% of the width on desktop, 56% on a phone.
      const w0 = vw < 700 ? 0.56 : 0.3;
      const h0 = vw < 700 ? 0.5 : 0.56;
      const o = smooth(range(p, ...BEATS.open));
      const ix = lerp((1 - w0) / 2 * vw, 0, o);
      const it = lerp((1 - h0) / 2 * vh, 0, o);
      win.style.setProperty('--ix', `${ix}px`);
      win.style.setProperty('--it', `${it}px`);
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

  // ---- Reel: one cover per collection slides past a focus line.
  if (collections.length > 1) {
    const reel = $('reel');
    const track = $('reel-track');
    reel.hidden = false;
    reel.style.setProperty('--reel-h', `${100 + collections.length * 85}svh`);
    $('reel-total').textContent = collections.length;
    collections.forEach((c, i) => {
      const cover = c.items.reduce((a, b) => (Math.abs(b.w / b.h - 0.75) < Math.abs(a.w / a.h - 0.75) ? b : a), c.items[0]);
      const li = document.createElement('li');
      li.className = 'reel-card';
      li.innerHTML = `<a href="#${sections[i].sec.id}"><figure><div class="reel-frame"><img alt="" loading="lazy" decoding="async" sizes="(max-width: 767px) 68vw, 25vw"></div><figcaption><b></b><span>${c.items.length}</span></figcaption></figure></a>`;
      const im = li.querySelector('img');
      im.srcset = srcset(cover);
      im.src = src(cover, 1280);
      im.alt = c.name;
      li.querySelector('.reel-frame').style.background = cover.c;
      li.querySelector('b').textContent = c.name;
      track.append(li);
    });
    const cards = [...track.children];
    const imgs = cards.map((c) => c.querySelector('img'));
    const bar = $('reel-bar');
    const now = $('reel-now');
    let shown = -1;
    drive(reel, (p) => {
      const vw = window.innerWidth;
      const k = range(p, 0.06, 0.94);
      const focus = vw < 768 ? 0.5 : 0.62;
      // Travel until the last cover's centre reaches the focus line.
      const lastCard = cards[cards.length - 1];
      const travel = Math.max(0, lastCard.offsetLeft + lastCard.offsetWidth / 2 - vw * focus);
      track.style.transform = `translate3d(${-k * travel}px, 0, 0)`;
      const rects = cards.map((c) => c.getBoundingClientRect());
      let best = Infinity;
      let nearest = 0;
      rects.forEach((r, i) => {
        const off = (r.left + r.width / 2 - vw * focus) / vw;
        const a = clamp(Math.abs(off) * 1.6);
        cards[i].style.opacity = String(1 - a * 0.5);
        cards[i].style.transform = `scale(${1 - a * 0.06})`;
        if (!reduced) imgs[i].style.transform = `translate3d(${off * -50}px, 0, 0) scale(1.15)`;
        if (Math.abs(off) < best) { best = Math.abs(off); nearest = i; }
      });
      bar.style.transform = `scaleX(${k})`;
      if (nearest !== shown) { shown = nearest; now.textContent = String(nearest + 1); }
    });
  }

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
        const on = nav.querySelector('[aria-current="true"]');
        if (on) nav.scrollTo({ left: on.offsetLeft - nav.clientWidth / 2 + on.offsetWidth / 2, behavior: 'smooth' });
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
