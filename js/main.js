// «Физика»: общая логика главной и страницы событий. Без плавного скролла, шторок,
// своего курсора и магнитов. Появление блоков: короткий подъём и проявление.
const html = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const noGL = html.classList.contains('no-webgl');
const small = matchMedia('(max-width: 760px)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------- меню (на экранах уже 1320 px ссылки прячутся в карточку) ---------- */
const menuBtn = $('.menu-btn'), nav = $('#nav');
function setMenu(open) {
  if (!menuBtn || !nav) return;
  nav.classList.toggle('is-open', open);
  menuBtn.setAttribute('aria-expanded', String(open));
}
if (menuBtn && nav) {
  menuBtn.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
  nav.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('is-open')) { setMenu(false); menuBtn.focus(); } });
  document.addEventListener('pointerdown', e => { if (nav.classList.contains('is-open') && !e.target.closest('#nav, .menu-btn')) setMenu(false); });
}

/* ---------- шапка: подложка после первого экрана ---------- */
const hdr = $('#hdr');
const onScroll = () => hdr && hdr.classList.toggle('is-scrolled', scrollY > 40);
addEventListener('scroll', onScroll, { passive: true }); onScroll();

// «Наверх» и «К содержанию»: фокус переносим вслед за прокруткой
$$('a[href="#main"], a[href="#top"]').forEach(a => a.addEventListener('click', () => {
  const t = document.getElementById(a.getAttribute('href').slice(1));
  if (t) { t.setAttribute('tabindex', '-1'); setTimeout(() => t.focus({ preventScroll: true }), 0); }
}));

/* ---------- появление блоков ---------- */
const rev = $$('[data-reveal]');
if (!reduced && 'IntersectionObserver' in window && rev.length) {
  html.classList.add('reveal');
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -6% 0px', threshold: 0.08 });
  rev.forEach(el => io.observe(el));
}

/* ---------- 3D: корт на первом экране и в подвале, ракетка в «Экипировке» ---------- */
if (!noGL) {
  const heroStage = $('#hero-stage'), ftrStage = $('.stage--footer'), racketStage = $('#racket-stage');
  // раскладка предметов считается по тексту: ждём шрифты (не дольше 1,5 с)
  const fontsReady = Promise.race([document.fonts ? document.fonts.ready : Promise.resolve(), new Promise(r => setTimeout(r, 1500))]);
  Promise.all([import('./court.js'), fontsReady]).then(([{ initCourt }]) => {
    if (heroStage) {
      const ok = initCourt({
        stage: heroStage, canvas: $('#hero-gl', heroStage), reduced,
        balls: small ? 10 : 19, rackets: small ? 2 : 3,
        avoid: ['.hero-title', '.hero-sub', '.hero-photo', '.quick'],
      });
      if (!ok) heroStage.classList.add('is-gl-lost');
    }
    if (ftrStage) {
      // подвал оживает, когда до него долистали
      const start = () => {
        const ok = initCourt({
          stage: ftrStage, canvas: $('.stage-gl', ftrStage), reduced, startOnView: true,
          balls: small ? 7 : 12, rackets: small ? 1 : 2,
          avoid: ['.ftr-head .h2', '.ftr-head .pill', '.ftr-info', '.ftr-bottom', '.ftr-logo'],
        });
        if (!ok) ftrStage.classList.add('is-gl-lost');
      };
      const io = new IntersectionObserver(([en]) => { if (en.isIntersecting) { io.disconnect(); start(); } }, { rootMargin: '60% 0px' });
      io.observe(ftrStage);
    }
  }).catch(err => { html.classList.add('gl-failed'); console.info('3D off:', err && err.message); });
  if (racketStage) {
    const io = new IntersectionObserver(([en]) => {
      if (!en.isIntersecting) return;
      io.disconnect();
      import('./racket-view.js').then(({ initRacketView }) => {
        const ok = initRacketView({ stage: racketStage, canvas: $('#racket-gl'), reduced });
        if (!ok) racketStage.classList.add('is-gl-lost');
      }).catch(() => racketStage.classList.add('is-gl-lost'));
    }, { rootMargin: '80% 0px' });
    io.observe(racketStage);
  }
}

/* ---------- форма клуба: бежевая / синяя ---------- */
$$('.sw[data-kit]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.kit;
  $$('.kit-img[data-kit]').forEach(i => i.classList.toggle('is-on', i.dataset.kit === k));
  $$('.sw[data-kit]').forEach(x => { const on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-pressed', String(on)); });
}));

/* ---------- инвесторам: 3 · 5 · 7 переключают планировку и рендер ---------- */
(() => {
  const plan = $('#plan357'), img = $('.inv-img'), box = $('#inv-window'), v = $('#inv-video');
  const word = { 3: 'три корта', 5: 'пять кортов', 7: 'семь кортов' };
  $$('.s357').forEach(b => b.addEventListener('click', () => {
    const n = b.dataset.n;
    $$('.s357').forEach(x => { const on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-pressed', String(on)); });
    if (plan) { plan.src = `assets/img/plan-${n}.webp`; plan.alt = `Планировка концепции на ${word[n]}`; }
    if (img) { img.src = `assets/img/investor-${n}-straight.webp`; img.alt = `Концепция комплекса POUND4PADEL на ${word[n]}`; }
    if (box) box.classList.add('is-done');
    if (v && !v.paused) v.pause();
  }));
})();

/* ---------- инвесторам: облёт макета один раз, потом рендер комплекса ---------- */
(() => {
  const v = $('#inv-video'), box = $('#inv-window');
  if (!v || !box) return;
  const still = () => box.classList.add('is-still');
  if (reduced) { still(); return; }
  v.addEventListener('error', still);
  v.addEventListener('ended', () => box.classList.add('is-done'));
  let loaded = false;
  new IntersectionObserver(([en]) => {
    if (en.isIntersecting && en.intersectionRatio >= 0.5) {
      if (!loaded) { loaded = true; v.src = v.dataset.src; v.preload = 'auto'; }
      if (!box.classList.contains('is-done') && !document.hidden) v.play().catch(still);
    } else if (!v.paused) v.pause();
  }, { threshold: [0, 0.5] }).observe(box);
})();
