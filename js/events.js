// «Физика», страница «Афиша»: видео играют, только пока их видно; ровный последний ряд фото;
// просмотр снимков на весь экран (стрелки, свайп, Esc). Шапка, подвал и появление блоков в main.js.
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- видео ---------- */
const vids = $$('main video');
if (!reduced) {
  const io = new IntersectionObserver(es => es.forEach(e => {
    const v = e.target; v.seen = e.isIntersecting;
    if (v.seen && !document.hidden) v.play().catch(() => {}); else v.pause();
  }), { rootMargin: '10% 0px' });
  vids.forEach(v => io.observe(v));
  document.addEventListener('visibilitychange', () => vids.forEach(v => { if (v.seen && !document.hidden) v.play().catch(() => {}); else v.pause(); }));
}

/* ---------- последний ряд фото: почти полный тянется до края, короткий остаётся как есть ---------- */
const grid = $('.gal');
if (grid) {
  const fill = () => {
    grid.classList.remove('full');
    const c = $$('.g', grid), y = c[c.length - 1].offsetTop;
    const w = c.filter(e => e.offsetTop === y).reduce((n, e) => n + e.offsetWidth, 0);
    grid.classList.toggle('full', w > grid.offsetWidth * 0.62);
  };
  fill();
  let t = 0, lastW = innerWidth;
  addEventListener('resize', () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(t); t = setTimeout(fill, 150); });
}

/* ---------- просмотр фото ---------- */
const lb = $('.lb');
if (lb && grid) {
  const im = $('.lb-img', lb), num = $('.lb-n', lb), shots = $$('.g', grid), names = shots.map(b => b.dataset.full);
  const dir = (s => s.slice(0, s.lastIndexOf('/') + 1))($('img', shots[0]).getAttribute('src'));
  let cur = 0, back = null;
  const show = (i, stepAnim) => {
    cur = (i + names.length) % names.length;
    const t = $('img', shots[cur]), r = t.getAttribute('width') / t.getAttribute('height'), want = cur, small = innerWidth < 761;
    // сначала лёгкий снимок из сетки, потом большой на то же место
    im.src = t.currentSrc || t.src; im.alt = t.alt; num.textContent = `${cur + 1} из ${names.length}`;
    im.style.aspectRatio = r;
    im.style.width = `min(100vw - ${small ? 0 : 180}px, (100svh - ${small ? 160 : 110}px) * ${r.toFixed(4)})`;
    const big = new Image(); big.onload = () => { if (want === cur) im.src = big.src; }; big.src = dir + names[cur] + '.webp';
    for (const d of [1, -1]) new Image().src = dir + names[(cur + d + names.length) % names.length] + '.webp';
    if (stepAnim && !reduced) { im.classList.remove('is-step'); void im.offsetWidth; im.classList.add('is-step'); }
  };
  const open = b => {
    const i = names.indexOf(b.dataset.full);
    back = b; lb.hidden = false; document.body.style.overflow = 'hidden';
    show(i < 0 ? 0 : i); $('.lb-x', lb).focus({ preventScroll: true });
  };
  const close = () => { lb.hidden = true; document.body.style.overflow = ''; back && back.focus({ preventScroll: true }); };
  const step = d => show(cur + d, true);
  $$('.ph').forEach(b => b.addEventListener('click', () => open(b)));
  $('.lb-x', lb).addEventListener('click', close);
  $('.lb-p', lb).addEventListener('click', () => step(-1));
  $('.lb-f', lb).addEventListener('click', () => step(1));
  lb.addEventListener('click', e => { if (e.target === lb) close(); });
  addEventListener('keydown', e => {
    if (lb.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'Tab') { const f = $$('.lb-b', lb), i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); }
  });
  let x0 = null, y0 = 0;
  lb.addEventListener('pointerdown', e => { x0 = e.pointerType === 'mouse' ? null : e.clientX; y0 = e.clientY; });
  lb.addEventListener('pointerup', e => {
    if (x0 != null && Math.abs(e.clientX - x0) > 46 && Math.abs(e.clientX - x0) > Math.abs(e.clientY - y0)) step(e.clientX < x0 ? 1 : -1);
    x0 = null;
  });
  lb.addEventListener('pointercancel', () => { x0 = null; });
}
