// Фирменная ракетка POUND4PADEL для three.js.
// Голова построена по контуру настоящего фото (racket-front-cut.png): 60 сквозных отверстий
// и 3 окна у горла вырезаны в геометрии, на лицо и оборот наложено само фото (оборот зеркально,
// чтобы надписи читались), торец рамы чёрный карбон. Ручка отдельная: овальная, с синей обмоткой
// по спирали, чёрное кольцо сверху и колпачок снизу.
// Габарит 1.075 × 1.9 × 0.17, центр в нуле, Y вверх, лицо с логотипом смотрит в +Z (как у racket.glb).
//
//   import { loadRacketModel } from '../shared/3d/racket-model.js';
//   const { geometry, material } = await loadRacketModel();   // material: массив из 4 материалов
//   const mesh = new THREE.Mesh(geometry, material);
//
// Контур и текстуру готовит _tools/racket-prep.py (из фото, без ручной отрисовки).
import * as THREE from 'three';

const BASE = new URL('./', import.meta.url).href;
const T = 0.17;            // толщина головы (≈ 3,8 см у настоящей ракетки 45,5 см)
const BEVEL_T = 0.014, BEVEL_S = 0.0075;
const GRIP_A = 0.073, GRIP_B = 0.083;   // полуоси сечения ручки

let cache = null;
export function loadRacketModel(opts = {}) {
  if (cache) return cache;
  const tl = new THREE.TextureLoader();
  cache = Promise.all([
    fetch(BASE + 'racket-shape.json').then(r => { if (!r.ok) throw new Error('racket-shape.json ' + r.status); return r.json(); }),
    tl.loadAsync(BASE + 'racket-face.webp'),
  ]).then(([d, tex]) => build(d, tex, opts));
  return cache;
}

/* ---------------- голова ---------------- */
// отсечь многоугольник полуплоскостью y >= yc (Сазерленд-Ходжман)
function clipAbove(pts, yc) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ina = a[1] >= yc, inb = b[1] >= yc;
    if (ina) out.push(a);
    if (ina !== inb) { const t = (yc - a[1]) / (b[1] - a[1]); out.push([a[0] + t * (b[0] - a[0]), yc]); }
  }
  return out;
}

function headGeometry(d, cutY, segs) {
  const shape = new THREE.Shape(clipAbove(d.outer, cutY).map(p => new THREE.Vector2(p[0], p[1])));
  for (const h of d.holes) shape.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p[0], p[1]))));
  const depth = T - 2 * BEVEL_T, zMid = depth / 2, U = d.uv;
  const uvGen = {
    generateTopUV(g, v, a, b, c) {
      return [a, b, c].map(i => {
        let u = (v[i * 3] - U.x0) / U.w;
        if (v[i * 3 + 2] < zMid) u = 1 - u;               // оборот: зеркально, надписи читаются
        return new THREE.Vector2(u, (v[i * 3 + 1] - U.y0) / U.h);
      });
    },
    generateSideWallUV(g, v, a, b, c, e) { return [a, b, c, e].map(() => new THREE.Vector2(0, 0)); },
  };
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, steps: 1, bevelEnabled: true, bevelThickness: BEVEL_T, bevelSize: BEVEL_S, bevelOffset: 0,
    bevelSegments: segs, curveSegments: 4, UVGenerator: uvGen,
  });
  geo.translate(0, 0, -zMid);
  smoothSides(geo);
  return geo;
}

// Боковые стенки у ExtrudeGeometry плоские по граням: сглаживаем нормали внутри группы стенок,
// чтобы кромка рамы и стенки отверстий были круглыми, а не гранёными.
function smoothSides(geo) {
  const side = geo.groups.find(g => g.materialIndex === 1); if (!side) return;
  const pos = geo.attributes.position, nor = geo.attributes.normal, acc = new Map();
  const key = i => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  const n = new THREE.Vector3();
  for (let i = side.start; i < side.start + side.count; i++) {
    const k = key(i); n.fromBufferAttribute(nor, i);
    const s = acc.get(k); if (s) s.add(n); else acc.set(k, n.clone());
  }
  for (let i = side.start; i < side.start + side.count; i++) {
    const s = acc.get(key(i)); n.copy(s).normalize(); nor.setXYZ(i, n.x, n.y, n.z);
  }
  nor.needsUpdate = true;
}

/* ---------------- ручка ---------------- */
// Сечение ручки не овал, а скруглённый прямоугольник (суперэллипс), как у настоящей падел-ракетки.
// profile: [[полуось X, полуось Z, степень n, y], ...] сверху вниз.
function squircleLathe(profile, radial) {
  const rows = profile.length, cols = radial + 1, pos = [], uv = [], idx = [];
  const sp = (c, e) => Math.sign(c) * Math.pow(Math.abs(c), e);
  let len = 0; const acc = [0];
  for (let i = 1; i < rows; i++) { len += Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][3] - profile[i - 1][3]); acc.push(len); }
  for (let i = 0; i < rows; i++) {
    const [ax, bz, n, y] = profile[i];
    for (let j = 0; j < cols; j++) {
      const t = (j / radial) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      pos.push(ax * sp(c, 2 / n), y, bz * sp(s, 2 / n));
      uv.push(j / radial, 1 - acc[i] / (len || 1));
    }
  }
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * cols + j, b = a + cols, c = b + 1, d = a + 1;
    idx.push(a, d, b, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  // шов: первая и последняя колонка совпадают по месту, усредняем нормали, чтобы не было полосы
  const nor = g.attributes.normal, v = new THREE.Vector3(), w = new THREE.Vector3();
  for (let i = 0; i < rows; i++) {
    const a = i * cols, b = a + radial;
    v.fromBufferAttribute(nor, a).add(w.fromBufferAttribute(nor, b)).normalize();
    nor.setXYZ(a, v.x, v.y, v.z); nor.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}

function gripTexture() {
  // Развёртка обмотки: ширина = окружность ручки, высота = длина ручки. Лента идёт по спирали,
  // за один оборот поднимается ровно на свою ширину, поэтому шва нет. Около 6 витков.
  const W = 512, H = 1536, TURNS = 6, step = H / TURNS, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#23479a'; x.fillRect(0, 0, W, H);
  x.save(); x.transform(1, step / W, 0, 1, 0, 0);
  for (let k = -2; k <= TURNS + 1; k++) {
    const y0 = k * step, g = x.createLinearGradient(0, y0, 0, y0 + step);
    g.addColorStop(0, 'rgba(6,14,40,.62)');          // тень под нахлёстом
    g.addColorStop(0.06, 'rgba(6,14,40,.15)');
    g.addColorStop(0.1, 'rgba(255,255,255,.12)');    // кромка ленты
    g.addColorStop(0.18, 'rgba(255,255,255,.02)');
    g.addColorStop(0.85, 'rgba(6,14,40,.06)');
    g.addColorStop(1, 'rgba(6,14,40,.3)');
    x.fillStyle = g; x.fillRect(-4, y0, W + 8, step);
  }
  x.restore();
  // перфорация и ворс обмотки
  for (let i = 0; i < 9000; i++) {
    const px = Math.random() * W, py = Math.random() * H, d = Math.random();
    x.fillStyle = d < 0.5 ? 'rgba(8,18,52,.28)' : 'rgba(255,255,255,.06)'; x.fillRect(px, py, 1.6, 1.6);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

function handleGeometries(cutY, bottomY, radial) {
  const A = GRIP_A, B = GRIP_B, N = 3.6;
  // кольцо-воротник закрывает стык с головой (углы плоской головы прячутся внутри)
  const CA = 0.091, CB = 0.098, CN = 5;
  const top = cutY + 0.034, gTop = cutY - 0.018, capTop = bottomY + 0.045;
  const collar = squircleLathe([
    [0.0001, 0.0001, CN, top], [CA * 0.97, CB * 0.97, CN, top], [CA, CB, CN, top - 0.006], [CA, CB, CN, gTop + 0.006],
    [CA * 0.96, CB * 0.96, CN, gTop], [A * 1.01, B * 1.01, N, gTop - 0.0005],
  ], radial);
  const L = gTop - capTop;
  const grip = squircleLathe([
    [A * 1.01, B * 1.01, N, gTop], [A, B, N, gTop - 0.01], [A * 1.01, B * 1.01, N, gTop - L * 0.5],
    [A * 1.05, B * 1.05, N, gTop - L * 0.93], [A * 1.045, B * 1.045, N, capTop],
  ], radial);
  const cap = squircleLathe([
    [A * 1.04, B * 1.04, N, capTop + 0.001], [A * 1.12, B * 1.12, N, capTop - 0.008], [A * 1.17, B * 1.17, N, capTop - 0.022],
    [A * 1.16, B * 1.16, N, bottomY + 0.008], [A * 1.07, B * 1.07, N, bottomY], [0.0001, 0.0001, N, bottomY],
  ], radial);
  return { grip, metal: merge([collar.toNonIndexed(), cap.toNonIndexed()]) };
}

/* ---------------- сборка ---------------- */
function merge(list) {
  let n = 0; for (const g of list) n += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const size = list[0].attributes[name].itemSize, arr = new Float32Array(n * size); let o = 0;
    for (const g of list) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

function build(d, tex, { quality = 'high' } = {}) {
  const lite = quality !== 'high';
  const cutY = d.gripTop, bottomY = d.uv.y0;
  const head = headGeometry(d, cutY, lite ? 2 : 3);
  const { grip, metal } = handleGeometries(cutY, bottomY, lite ? 20 : 36);
  // одна геометрия, 4 группы: 0 лицо/оборот, 1 торец рамы, 2 обмотка, 3 кольцо и колпачок
  const parts = [], groups = [];
  const take = (geo, start, count, mi) => {
    const sub = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) {
      const a = geo.attributes[name];
      sub.setAttribute(name, new THREE.BufferAttribute(a.array.slice(start * a.itemSize, (start + count) * a.itemSize), a.itemSize));
    }
    parts.push(sub); groups.push({ count, mi });
  };
  for (const g of head.groups) take(head, g.start, g.count, g.materialIndex);
  const gripNI = grip.toNonIndexed(); take(gripNI, 0, gripNI.attributes.position.count, 2);
  take(metal, 0, metal.attributes.position.count, 3);
  const geometry = merge(parts);
  let s = 0; for (const g of groups) { geometry.addGroup(s, g.count, g.mi); s += g.count; }
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();

  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const face = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.4, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.28 });
  const edge = new THREE.MeshPhysicalMaterial({ color: '#141416', roughness: 0.32, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.2 });
  const gt = gripTexture();
  const gripM = new THREE.MeshStandardMaterial({ map: gt, bumpMap: gt, bumpScale: 2.2, roughness: 0.86, metalness: 0 });
  const capM = new THREE.MeshPhysicalMaterial({ color: '#0d0d0f', roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.15 });
  return { geometry, material: [face, edge, gripM, capM], size: [d.size[0], 1.9, T] };
}

// Готовая ракетка одной функцией.
export async function createRacket(opts) {
  const { geometry, material } = await loadRacketModel(opts);
  return new THREE.Mesh(geometry, material);
}
