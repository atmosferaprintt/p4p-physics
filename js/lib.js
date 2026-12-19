// Общие 3D-заготовки «Физики»: мяч (войлок и шов), искусственная трава корта, белая линия,
// ракетка (одна функция makeRacket), физические формы, мягкие контактные тени.
// Все размеры в метрах, как у настоящих предметов: мяч 6,6 см, ракетка 45,5 см.
import * as THREE from 'three';
import { loadRacketModel } from '../assets/3d/racket-model.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as CANNON from '../assets/vendor/cannon-es.js';

export { THREE, CANNON };

export const BALL_R = 0.033;          // радиус мяча для падела (диаметр 6,5-6,8 см)
export const RACKET_LEN = 0.455;      // длина ракетки для падела
export const TURF_TILE = 0.30;        // сколько метров корта в одном повторе текстуры травы

/* ================================================================== */
/* РАКЕТКА. Единственное место, где создаётся ракетка.                 */
/*                                                                      */
/* makeRacket() -> Promise<THREE.Group>                                 */
/*   Каждый вызов возвращает новую группу (геометрия и материал общие). */
/*   Система координат группы (метры):                                  */
/*     ось Y: вдоль ракетки, голова вверх (+Y), торец ручки внизу (-Y); */
/*     ось X: ширина головы;                                            */
/*     ось Z: толщина, лицевая сторона с логотипом смотрит в +Z;        */
/*     центр габаритного ящика в нуле.                                  */
/*   Габарит: длина RACKET_LEN = 0.455 по Y, ширина и толщина как у     */
/*   модели при том же масштабе (сейчас около 0.257 x 0.041).           */
/*   group.userData.dims: { length, width, thickness, headLen,          */
/*     headCenterY, headRadius, handleLen, handleWidth, handleThick }:  */
/*   по ним считаются физические тела (racketShapes) и тени.            */
/*   Если внутренности заменить, достаточно вернуть группу в той же     */
/*   системе координат; dims пересчитаются по габариту сами.            */
/* Где используется: первый экран и подвал (js/court.js),              */
/* «Экипировка» (js/racket-view.js).                                   */
/* ================================================================== */
// Модель: shared/3d/racket-model.js (по контуру настоящего фото, сквозные отверстия, ручка с обмоткой).
// Там она в своих единицах (длина 1.9), здесь приводится к метрам.
let racketSource = null;
function loadRacketSource() {
  if (racketSource) return racketSource;
  racketSource = loadRacketModel({ quality: innerWidth < 820 ? 'lite' : 'high' }).then(({ geometry, material }) => {
    const geo = geometry.clone();
    geo.computeBoundingBox();
    const c = geo.boundingBox.getCenter(new THREE.Vector3()), s = geo.boundingBox.getSize(new THREE.Vector3());
    geo.translate(-c.x, -c.y, -c.z);
    const k = RACKET_LEN / s.y;
    geo.scale(k, k, k);
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    for (const m of material) m.envMapIntensity = 1.0;
    return { geometry: geo, material };
  });
  return racketSource;
}

export async function makeRacket() {
  const { geometry, material } = await loadRacketSource();
  const group = new THREE.Group();
  group.name = 'racket';
  group.add(new THREE.Mesh(geometry, material));
  group.userData.dims = racketDims(group);
  return group;
}

// Пропорции частей по габариту: голова примерно круг шириной с ракетку, остальное ручка.
export function racketDims(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  const s = box.getSize(new THREE.Vector3());
  const length = s.y, width = s.x, thickness = s.z;
  const headLen = Math.min(length * 0.66, width * 1.18);
  return {
    length, width, thickness, headLen,
    headCenterY: box.max.y - headLen / 2,
    headRadius: width / 2,
    handleLen: length - headLen,
    handleWidth: Math.max(0.03, width * 0.16),
    handleThick: thickness * 0.62,
  };
}

// Физическое тело ракетки: голова (цилиндр, ось по Z) + ручка (брусок).
export function racketShapes(d, simple = false) {
  const qx = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(1, 0, 0), Math.PI / 2);
  const head = simple
    ? { shape: new CANNON.Box(new CANNON.Vec3(d.headRadius * 0.92, d.headLen / 2 * 0.95, d.thickness / 2)), offset: new CANNON.Vec3(0, d.headCenterY, 0), q: new CANNON.Quaternion() }
    : { shape: new CANNON.Cylinder(d.headRadius * 0.98, d.headRadius * 0.98, d.thickness, 16), offset: new CANNON.Vec3(0, d.headCenterY, 0), q: qx };
  const handle = {
    shape: new CANNON.Box(new CANNON.Vec3(d.handleWidth / 2, d.handleLen / 2, d.handleThick / 2)),
    offset: new CANNON.Vec3(0, -d.length / 2 + d.handleLen / 2, 0), q: new CANNON.Quaternion(),
  };
  return [head, handle];
}

/* ================================================================== */
/* МЯЧ: войлок, белый шов по классической кривой, ворс через sheen.    */
/* ================================================================== */
let feltCache = null;
export function feltTextures(size = 1024) {
  if (feltCache) return feltCache;
  const W = size, H = size / 2;
  const rnd = mulberry(7);
  const base = canvas(W, H), bx = base.getContext('2d', { willReadFrequently: true });
  const img = bx.createImageData(W, H), d = img.data;
  const low = valueNoise(48, 24, rnd);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const n = sampleNoise(low, x / W * 48, y / H * 24);
      const f = 0.9 + 0.1 * n + (rnd() - 0.5) * 0.14;
      d[i] = clamp8(212 * f); d[i + 1] = clamp8(232 * f); d[i + 2] = clamp8(58 * f * (0.85 + 0.3 * rnd())); d[i + 3] = 255;
    }
  }
  bx.putImageData(img, 0, 0);
  const sheen = canvas(W, H), sx = sheen.getContext('2d', { willReadFrequently: true }); sx.fillStyle = '#fff'; sx.fillRect(0, 0, W, H);
  const rough = canvas(W, H), rx = rough.getContext('2d', { willReadFrequently: true }); rx.fillStyle = '#fff'; rx.fillRect(0, 0, W, H);
  const seam = seamPoints(1800), halfW = 0.04;
  const stamp = (ctx, r, color, blur) => {
    ctx.fillStyle = color; ctx.filter = blur ? `blur(${blur}px)` : 'none'; ctx.beginPath();
    for (const p of seam) {
      const theta = Math.acos(p[1]), phi = Math.atan2(p[2], -p[0]);
      let u = phi / (Math.PI * 2); if (u < 0) u += 1;
      const cx = u * W, cy = theta / Math.PI * H, ry = r / Math.PI * H;
      const rxp = Math.min(W * 0.25, r / Math.max(0.08, Math.sin(theta)) / (Math.PI * 2) * W);
      for (const off of [-W, 0, W]) {
        if (cx + off + rxp < 0 || cx + off - rxp > W) continue;
        ctx.moveTo(cx + off + rxp, cy); ctx.ellipse(cx + off, cy, rxp, ry, 0, 0, Math.PI * 2);
      }
    }
    ctx.fill(); ctx.filter = 'none';
  };
  stamp(bx, halfW * 1.8, 'rgba(110,122,36,0.28)', 2.4);   // канавка вдоль шва
  stamp(bx, halfW, '#F1F2EA', 0.7);
  stamp(sx, halfW * 1.15, '#000', 1.2);
  stamp(rx, halfW * 1.1, 'rgb(140,140,140)', 1);
  // нормаль ворса: тайлящийся шум
  const nN = 256, nc = canvas(nN, nN), nx = nc.getContext('2d', { willReadFrequently: true });
  const h = new Float32Array(nN * nN); for (let i = 0; i < h.length; i++) h[i] = rnd();
  const hb = blurWrap(h, nN, 1);
  nx.putImageData(normalFromHeight(hb, nN, nN, 3.4, true, nx), 0, 0);
  const map = new THREE.CanvasTexture(base); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const sheenMap = new THREE.CanvasTexture(sheen); sheenMap.colorSpace = THREE.SRGBColorSpace;
  const roughMap = new THREE.CanvasTexture(rough);
  const normalMap = new THREE.CanvasTexture(nc); normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping; normalMap.repeat.set(8, 4);
  feltCache = { map, sheenMap, roughMap, normalMap };
  return feltCache;
}

let ballMat = null;
export function ballMaterial() {
  if (ballMat) return ballMat;
  const t = feltTextures();
  ballMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, map: t.map, roughness: 1, roughnessMap: t.roughMap,
    normalMap: t.normalMap, normalScale: new THREE.Vector2(0.6, 0.6),
    sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color('#EEF98A'), sheenColorMap: t.sheenMap,
    envMapIntensity: 0.5,
  });
  return ballMat;
}
let ballGeo = null;
export function ballGeometry() { return ballGeo || (ballGeo = new THREE.SphereGeometry(BALL_R, 48, 32)); }

/* ================================================================== */
/* КОРТ: синяя искусственная трава с песком и белая линия.             */
/* Ворс рисуется короткими изогнутыми волокнами, между ними песок.      */
/* Рельеф (карта нормалей) и шероховатость выводятся из того же         */
/* рисунка: волокна выше и глаже, песок ниже и матовее.                 */
/* ================================================================== */
let turfCache = null;
export function turfTextures() {
  if (turfCache) return turfCache;
  const N = 1024, rnd = mulberry(23);
  const c = canvas(N, N), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#163886'; x.fillRect(0, 0, N, N);
  sand(x, N, N, rnd, 0.11, [0, 0, N, N]);
  const low = valueNoise(6, 6, rnd);
  const base = 0.5;                   // направление «расчёса» ворса
  const fib = [];
  for (let i = 0; i < 10500; i++) {
    const px = rnd() * N, py = rnd() * N;
    const m = sampleNoise(low, px / N * 6, py / N * 6);
    fib.push({ px, py, a: base + gauss(rnd) * 1.0, len: 14 + rnd() * 28, w: 2.4 + rnd() * 2.2, L: 25 + rnd() * 13 + m * 8, b: (rnd() - 0.5) * 0.7 });
  }
  fib.sort((a, b) => a.L - b.L);
  x.lineCap = 'round';
  for (const f of fib) fibre(x, N, N, f, 223, 58, true);
  const turf = finishMaps(c, x, N, N, { normal: 2.2, rough: [0.97, 0.68] });
  for (const t of Object.values(turf)) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  turfCache = turf;
  return turf;
}

// Белая линия: волокна того же ворса, белые; края неровные (волокна выходят за край).
// Текстура 1024 x 256 = 0.30 м вдоль линии x 0.075 м поперёк, сама линия 5 см посередине.
export const LINE_W = 0.05, LINE_TEX_W = 0.075;
let lineCache = null;
export function lineTextures() {
  if (lineCache) return lineCache;
  const W = 1024, H = 256, rnd = mulberry(41);
  const core0 = Math.round(H * (1 - LINE_W / LINE_TEX_W) / 2), core1 = H - core0;
  const c = canvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#AEB3BE'; x.fillRect(0, core0 + 3, W, core1 - core0 - 6);
  sand(x, W, H, rnd, 0.16, [0, core0 + 3, W, core1 - core0 - 6], true);
  x.lineCap = 'round';
  const fib = [];
  for (let i = 0; i < 4200; i++) {
    const py = core0 - 6 + rnd() * (core1 - core0 + 12);
    fib.push({ px: rnd() * W, py, a: 0.5 + gauss(rnd) * 0.8, len: 12 + rnd() * 24, w: 2.4 + rnd() * 2, L: 80 + rnd() * 16, b: (rnd() - 0.5) * 0.6 });
  }
  fib.sort((a, b) => a.L - b.L);
  for (const f of fib) {
    // волокна только внутри полосы: у края их кончики могут торчать наружу
    const ca = Math.cos(f.a) * f.len, sa = Math.sin(f.a) * f.len;
    const y0 = f.py, y1 = f.py + sa;
    if (Math.min(y0, y1) < core0 - 9 || Math.max(y0, y1) > core1 + 9) continue;
    fibre(x, W, H, f, 220, 10, false, ca);
  }
  const maps = finishMaps(c, x, W, H, { normal: 1.6, rough: [0.9, 0.78], keepAlpha: true });
  for (const t of Object.values(maps)) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; }
  lineCache = maps;
  return maps;
}

function sand(x, W, H, rnd, density, rect, light = false) {
  const [rx, ry, rw, rh] = rect;
  const img = x.getImageData(rx, ry, rw, rh), d = img.data, n = rw * rh * density;
  for (let i = 0; i < n; i++) {
    const p = ((rnd() * rh | 0) * rw + (rnd() * rw | 0)) * 4, t = 0.55 + rnd() * 0.45;
    if (light) { d[p] = 190 + 50 * t; d[p + 1] = 186 + 50 * t; d[p + 2] = 176 + 50 * t; }
    else { d[p] = 70 + 120 * t; d[p + 1] = 72 + 112 * t; d[p + 2] = 80 + 96 * t; }
  }
  x.putImageData(img, rx, ry);
}

function fibre(x, W, H, f, hue, sat, wrapY = true) {
  const ca = Math.cos(f.a) * f.len, sa = Math.sin(f.a) * f.len;
  const nxp = -Math.sin(f.a), nyp = Math.cos(f.a);
  const mx = f.px + ca / 2 + nxp * f.b * f.len * 0.3, my = f.py + sa / 2 + nyp * f.b * f.len * 0.3;
  const offs = [];
  for (const ox of [-W, 0, W]) for (const oy of (wrapY ? [-H, 0, H] : [0])) {
    const x0 = Math.min(f.px, f.px + ca) + ox, x1 = Math.max(f.px, f.px + ca) + ox;
    const y0 = Math.min(f.py, f.py + sa) + oy, y1 = Math.max(f.py, f.py + sa) + oy;
    if (x1 < -8 || x0 > W + 8 || y1 < -8 || y0 > H + 8) continue;
    offs.push([ox, oy]);
  }
  const path = (ox, oy, dx, dy) => { x.beginPath(); x.moveTo(f.px + ox + dx, f.py + oy + dy); x.quadraticCurveTo(mx + ox + dx, my + oy + dy, f.px + ca + ox + dx, f.py + sa + oy + dy); x.stroke(); };
  x.strokeStyle = `hsl(${hue},${sat}%,${f.L}%)`; x.lineWidth = f.w; x.globalAlpha = 1;
  for (const [ox, oy] of offs) path(ox, oy, 0, 0);
  // блик на волокне: светлая узкая полоска вдоль одной стороны
  x.strokeStyle = `hsl(${hue},${Math.max(0, sat - 6)}%,${Math.min(98, f.L + 17)}%)`; x.lineWidth = f.w * 0.34; x.globalAlpha = 0.55;
  const hx = nxp * f.w * 0.22, hy = nyp * f.w * 0.22;
  for (const [ox, oy] of offs) path(ox, oy, hx, hy);
  x.globalAlpha = 1;
}

// Из цветного рисунка ворса: рельеф по «синеве» (волокна выше песка), шероховатость, нормаль.
function finishMaps(c, x, W, H, { normal = 2, rough = [0.95, 0.7], keepAlpha = false }) {
  const d = x.getImageData(0, 0, W, H).data;
  const h = new Float32Array(W * H), rc = canvas(W, H), rcx = rc.getContext('2d', { willReadFrequently: true }), ri = rcx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const r = d[i * 4], b = d[i * 4 + 2], l = (d[i * 4] + d[i * 4 + 1] + b) / 765;
    const v = keepAlpha ? l * (d[i * 4 + 3] / 255) : Math.max(0, Math.min(1, (b - r) / 190 * 0.8 + l * 0.35));
    h[i] = v;
    const rv = (rough[0] + (rough[1] - rough[0]) * Math.min(1, v * 1.4)) * 255;
    ri.data[i * 4] = ri.data[i * 4 + 1] = ri.data[i * 4 + 2] = rv; ri.data[i * 4 + 3] = 255;
  }
  rcx.putImageData(ri, 0, 0);
  const hb = blurRect(h, W, H);
  const nc = canvas(W, H), ncx = nc.getContext('2d', { willReadFrequently: true });
  ncx.putImageData(normalFromHeight(hb, W, H, normal, !keepAlpha, ncx), 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap: new THREE.CanvasTexture(nc), roughnessMap: new THREE.CanvasTexture(rc) };
}

/* ================================================================== */
/* Мягкое контактное пятно (тень под предметом), окружение для бликов. */
/* ================================================================== */
let blobTex = null;
export function blobTexture() {
  if (blobTex) return blobTex;
  const c = canvas(128, 128), x = c.getContext('2d', { willReadFrequently: true });
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.3, 'rgba(0,0,0,.7)'); g.addColorStop(0.65, 'rgba(0,0,0,.2)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}

export function studioEnv(renderer) {
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
  return env;
}

/* ---------- утилиты ---------- */
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function seamPoints(n) {
  const a = 0.72, b = 0.28, c = 2 * Math.sqrt(a * b), pts = [];
  for (let i = 0; i < n; i++) {
    const t = i / n * Math.PI * 2;
    pts.push([a * Math.cos(t) + b * Math.cos(3 * t), c * Math.sin(2 * t), a * Math.sin(t) - b * Math.sin(3 * t)]);
  }
  return pts;
}
function normalFromHeight(hb, W, H, strength, wrap, ctx) {
  const img = ctx.createImageData(W, H), o = img.data;
  const at = (x, y) => {
    if (wrap) return hb[((y + H) % H) * W + ((x + W) % W)];
    return hb[Math.min(H - 1, Math.max(0, y)) * W + ((x + W) % W)];
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let vx = (at(x - 1, y) - at(x + 1, y)) * strength, vy = (at(x, y - 1) - at(x, y + 1)) * strength, vz = 1;
    const l = Math.hypot(vx, vy, vz); vx /= l; vy /= l; vz /= l;
    const i = (y * W + x) * 4;
    o[i] = (vx * 0.5 + 0.5) * 255; o[i + 1] = (vy * 0.5 + 0.5) * 255; o[i + 2] = (vz * 0.5 + 0.5) * 255; o[i + 3] = 255;
  }
  return img;
}
function blurRect(src, W, H) {
  const out = new Float32Array(src.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const xl = (x - 1 + W) % W, xr = (x + 1) % W, yu = Math.max(0, y - 1), yd = Math.min(H - 1, y + 1);
    out[y * W + x] = (src[y * W + x] * 4 + src[y * W + xl] + src[y * W + xr] + src[yu * W + x] + src[yd * W + x]) / 8;
  }
  return out;
}
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function gauss(rnd) { return (rnd() + rnd() + rnd() - 1.5) / 0.75; }
function clamp8(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }
function valueNoise(w, h, rnd) { const a = new Float32Array(w * h); for (let i = 0; i < a.length; i++) a[i] = rnd(); return { a, w, h }; }
export function sampleNoise(n, x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const g = (i, j) => n.a[((j % n.h + n.h) % n.h) * n.w + ((i % n.w + n.w) % n.w)];
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  return (g(x0, y0) * (1 - sx) + g(x0 + 1, y0) * sx) * (1 - sy) + (g(x0, y0 + 1) * (1 - sx) + g(x0 + 1, y0 + 1) * sx) * sy;
}
export function noiseField(w, h, seed = 5) { return valueNoise(w, h, mulberry(seed)); }
function blurWrap(src, n, r) {
  const out = new Float32Array(src.length);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let s = 0, c = 0;
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { s += src[((y + j + n) % n) * n + ((x + i + n) % n)]; c++; }
    out[y * n + x] = s / c;
  }
  return out;
}
