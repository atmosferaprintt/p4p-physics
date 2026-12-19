// «Экипировка»: фирменная ракетка как на предметной съёмке. Слегка поворачивается
// вместе с прокруткой, её можно покрутить мышью или пальцем (с инерцией и затуханием).
import { THREE, makeRacket, blobTexture, studioEnv } from './lib.js';

const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));

export function initRacketView({ stage, canvas, reduced = false }) {
  const lite = matchMedia('(max-width: 760px), (pointer: coarse)').matches;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  } catch (e) { return null; }
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); stage.classList.add('is-gl-lost'); });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lite ? 1.5 : 1.75));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.environment = studioEnv(renderer);
  scene.environmentIntensity = 0.7;
  const key = new THREE.DirectionalLight('#FFFFFF', 2.6); key.position.set(-0.5, 1.6, 0.9);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 5; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.004;
  const sc = key.shadow.camera; sc.left = -0.4; sc.right = 0.4; sc.top = 0.4; sc.bottom = -0.4; sc.near = 0.2; sc.far = 4;
  const rim = new THREE.DirectionalLight('#BFD2FF', 2.2); rim.position.set(0.8, 0.6, -1);
  const warm = new THREE.DirectionalLight('#FFE3BD', 0.5); warm.position.set(1, -0.2, 0.8);
  scene.add(key, rim, warm, new THREE.HemisphereLight('#C9D8FF', '#0B1630', 0.4));

  const camera = new THREE.PerspectiveCamera(24, 1, 0.05, 20);
  const pivot = new THREE.Group(); scene.add(pivot);
  const FLOOR_Y = -0.265;
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.ShadowMaterial({ opacity: 0.32 }));
  catcher.rotation.x = -Math.PI / 2; catcher.position.y = FLOOR_Y; catcher.receiveShadow = true; scene.add(catcher);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x000208, map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.5 }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = FLOOR_Y + 0.001; blob.scale.set(0.3, 0.12, 1); scene.add(blob);

  let racket = null;
  makeRacket().then(obj => {
    obj.traverse(m => { if (m.isMesh) m.castShadow = true; });
    obj.position.y = 0.005;            // ракетка висит чуть выше своей тени
    pivot.add(obj); racket = obj;
    stage.classList.add('is-gl-ready');
    wake();
  }).catch(err => console.info('racket model:', err && err.message));

  function layout() {
    const r = stage.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    camera.aspect = w / h;
    // ракетка занимает около 72 % высоты окна
    const dist = (0.455 / 0.72) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    camera.position.set(0, 0.04, dist); camera.lookAt(0, -0.02, 0);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  /* ---------- вращение: прокрутка + рука с инерцией ---------- */
  const st = { user: 0, vel: 0, tilt: 0, tiltT: 0, drag: false, lx: 0, ly: 0, lt: 0, scroll: 0, scrollT: 0 };
  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('a,button')) return;
    st.drag = true; st.lx = e.clientX; st.ly = e.clientY; st.lt = performance.now(); st.vel = 0;
    stage.setPointerCapture(e.pointerId); stage.classList.add('is-drag'); wake();
  });
  stage.addEventListener('pointermove', e => {
    if (!st.drag) return;
    const now = performance.now(), dts = Math.max(8, now - st.lt) / 1000, dx = e.clientX - st.lx, dy = e.clientY - st.ly;
    st.lx = e.clientX; st.ly = e.clientY; st.lt = now;
    const a = dx * 0.009;
    st.user += a; st.vel = damp(st.vel, a / dts, 16, dts);
    st.tiltT = THREE.MathUtils.clamp(st.tiltT + dy * 0.005, -0.5, 0.5);
    wake();
  });
  const end = e => { if (!st.drag) return; st.drag = false; stage.classList.remove('is-drag'); try { stage.releasePointerCapture(e.pointerId); } catch (_) { /* уже отпущен */ } wake(); };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
  const onScroll = () => {
    if (reduced) return;
    const r = stage.getBoundingClientRect(), vh = innerHeight;
    st.scrollT = THREE.MathUtils.clamp(1 - (r.top + r.height) / (vh + r.height), 0, 1);
    wake();
  };
  addEventListener('scroll', onScroll, { passive: true });

  let raf = 0, last = 0, visible = false, idle = 0;
  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!st.drag) { st.user += st.vel * dt; st.vel *= Math.exp(-2.2 * dt); st.tiltT = damp(st.tiltT, 0, 1.4, dt); }
    st.tilt = damp(st.tilt, st.tiltT, 9, dt);
    st.scroll = damp(st.scroll, st.scrollT, 6, dt);
    // прокрутка поворачивает спокойно, в пределах трёх четвертей (без ребра к зрителю)
    const yaw = 0.35 + (st.scroll - 0.5) * 1.1 + st.user;
    pivot.rotation.set(st.tilt, yaw, 0);
    blob.scale.set(0.12 + Math.abs(Math.sin(yaw)) * 0.02 + Math.abs(Math.cos(yaw)) * 0.15, 0.1, 1);
    renderer.render(scene, camera);
    const moving = st.drag || Math.abs(st.vel) > 0.002 || Math.abs(st.tilt - st.tiltT) > 0.0005 || Math.abs(st.scroll - st.scrollT) > 0.0005;
    idle = moving ? 0 : idle + dt;
    if (visible && idle < 0.25 && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function wake() { idle = 0; if (!raf && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) { onScroll(); st.scroll = st.scrollT; wake(); } }, { rootMargin: '80px 0px' }).observe(stage);
  new ResizeObserver(() => { layout(); wake(); }).observe(stage);
  layout();
  return { renderer };
}
