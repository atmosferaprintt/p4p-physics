// Окно с кортом: настоящие мячи и ракетки один раз падают на синюю траву и укладываются.
// Мышь может мягко подвинуть их. Используется на первом экране и в подвале.
// Масштаб реальный (метры), гравитация настоящая (9,81 м/с²).
import {
  THREE, CANNON, BALL_R, TURF_TILE, LINE_W, LINE_TEX_W, ballMaterial, ballGeometry, turfTextures, lineTextures,
  makeRacket, racketShapes, blobTexture, studioEnv, noiseField, sampleNoise,
} from './lib.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const STEP = 1 / 120;

export function initCourt({
  stage, canvas, balls = 18, rackets = 3, avoid = [], reduced = false, startOnView = false,
  lineX = { wide: 0.16, mid: 0.2, tall: 0.78 },
}) {
  const small = matchMedia('(max-width: 760px)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const lite = small || coarse;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
  } catch (e) { return null; }
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); stage.classList.add('is-gl-lost'); });
  const DPR = Math.min(window.devicePixelRatio || 1, lite ? 1.5 : 1.75);
  renderer.setPixelRatio(DPR);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const aniso = renderer.capabilities.getMaxAnisotropy();

  /* ---------- сцена ---------- */
  const scene = new THREE.Scene();
  const NAVY = new THREE.Color('#0B1630');
  scene.background = NAVY;
  scene.fog = new THREE.Fog(NAVY, 2, 5);
  scene.environment = studioEnv(renderer);
  scene.environmentIntensity = 0.32;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 20);

  // трава: мелкий ворс повторяется, а крупные пятна (неравномерный износ и песок) идут через цвет вершин
  const turf = turfTextures();
  const FLOOR = 8;
  const floorGeo = new THREE.PlaneGeometry(FLOOR, FLOOR, 64, 64);
  floorGeo.rotateX(-Math.PI / 2);
  {
    const nf = noiseField(9, 9, 3), nf2 = noiseField(31, 31, 9), pos = floorGeo.attributes.position, col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) / FLOOR + 0.5, v = pos.getZ(i) / FLOOR + 0.5;
      const k = 0.9 + 0.1 * sampleNoise(nf, u * 9, v * 9) + 0.06 * (sampleNoise(nf2, u * 31, v * 31) - 0.5);
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
    }
    floorGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const rep = FLOOR / TURF_TILE;
  const tmaps = ['map', 'normalMap', 'roughnessMap'].map(k => { const t = turf[k].clone(); t.repeat.set(rep, rep); t.anisotropy = aniso; t.needsUpdate = true; return [k, t]; });
  const floorMat = new THREE.MeshStandardMaterial({
    ...Object.fromEntries(tmaps), vertexColors: true, roughness: 1, metalness: 0,
    normalScale: new THREE.Vector2(1, 1), envMapIntensity: 0.6,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.receiveShadow = true;
  scene.add(floor);

  // белая линия корта: идёт от зрителя в глубину, между заголовком и фото
  const lt = lineTextures();
  const lineMat = new THREE.MeshStandardMaterial({
    map: lt.map, normalMap: lt.normalMap, roughnessMap: lt.roughnessMap, roughness: 1, alphaTest: 0.5,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, envMapIntensity: 0.6,
  });
  lineMat.alphaToCoverage = true;
  function lineMesh(len) {
    const g = new THREE.PlaneGeometry(len, LINE_TEX_W); g.rotateX(-Math.PI / 2);
    const m = lineMat.clone();
    for (const k of ['map', 'normalMap', 'roughnessMap']) { const t = lt[k].clone(); t.repeat.set(len / TURF_TILE, 1); t.anisotropy = aniso; t.needsUpdate = true; m[k] = t; }
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.position.y = 0.0015; scene.add(mesh);
    return mesh;
  }
  const ctrLine = lineMesh(FLOOR); ctrLine.rotation.y = Math.PI / 2;

  // свет: как в закрытом клубе, большой мягкий верхний свет + заливка от синего пола + окружение для бликов
  const key = new THREE.DirectionalLight('#FFF8EE', 2.4);
  key.castShadow = true;
  key.shadow.mapSize.set(lite ? 1024 : 2048, lite ? 1024 : 2048);
  key.shadow.radius = lite ? 3 : 4;
  key.shadow.bias = -0.0003; key.shadow.normalBias = 0.004;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight('#CFE0FF', 0.9);
  scene.add(rim);
  scene.add(new THREE.HemisphereLight('#E4ECFF', '#1F43A8', 0.42));

  /* ---------- физика ---------- */
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.81, 0) });
  // простой перебор пар: тел мало, а SAP в cannon-es пропускает столкновения с неподвижными бортиками
  world.allowSleep = true;
  world.solver.iterations = 14;
  const mBall = new CANNON.Material('ball'), mRacket = new CANNON.Material('racket'), mFloor = new CANNON.Material('floor'), mPtr = new CANNON.Material('ptr');
  const cm = (a, b, o) => world.addContactMaterial(new CANNON.ContactMaterial(a, b, o));
  cm(mBall, mFloor, { friction: 0.75, restitution: 0.5 });
  cm(mBall, mBall, { friction: 0.3, restitution: 0.5 });
  cm(mBall, mRacket, { friction: 0.4, restitution: 0.45 });
  cm(mRacket, mFloor, { friction: 0.6, restitution: 0.12 });
  cm(mRacket, mRacket, { friction: 0.45, restitution: 0.1 });
  // указатель толкает мягко: «мягкий» контакт без отскока
  cm(mPtr, mBall, { friction: 0.05, restitution: 0, contactEquationStiffness: 4e4, contactEquationRelaxation: 5 });
  cm(mPtr, mRacket, { friction: 0.05, restitution: 0, contactEquationStiffness: 4e4, contactEquationRelaxation: 5 });

  // ворс с песком быстро гасит качение: мяч на такой траве не укатывается далеко
  const TURF_DRAG = Math.exp(-3.2 * STEP);
  world.addEventListener('postStep', () => {
    for (const it of items) {
      if (!it.live || it.kind !== 'ball') continue;
      const b = it.body;
      if (b.position.y > BALL_R + 0.004 || Math.abs(b.velocity.y) > 0.08) continue;
      b.velocity.x *= TURF_DRAG; b.velocity.z *= TURF_DRAG; b.angularVelocity.scale(TURF_DRAG, b.angularVelocity);
    }
  });
  const ground = new CANNON.Body({ mass: 0, material: mFloor, shape: new CANNON.Plane() });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(ground);
  const walls = [0, 1, 2, 3].map(() => { const b = new CANNON.Body({ mass: 0, material: mFloor, shape: new CANNON.Plane() }); world.addBody(b); return b; });

  /* ---------- предметы ---------- */
  const NB = balls, NR = rackets;
  const ballMesh = new THREE.InstancedMesh(ballGeometry(), ballMaterial(), NB);
  ballMesh.castShadow = true; ballMesh.receiveShadow = true;
  ballMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  ballMesh.frustumCulled = false;
  scene.add(ballMesh);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < NB; i++) ballMesh.setMatrixAt(i, hidden);

  const blobs = makeBlobs(NB + NR);
  scene.add(blobs.mesh);

  const items = [];          // { kind, body, idx?, obj?, dims?, blob, plan, t, live }
  for (let i = 0; i < NB; i++) items.push({ kind: 'ball', idx: i, blob: i, live: false });
  for (let i = 0; i < NR; i++) items.push({ kind: 'racket', blob: NB + i, live: false, obj: null });

  /* ---------- камера и границы под размер окна ---------- */
  const ray = new THREE.Raycaster(), tmp = new THREE.Vector3(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let W = 1, H = 1;
  function floorAt(nx, ny, y = 0) {
    ray.setFromCamera({ x: nx, y: ny }, camera);
    plane.constant = -y;
    return ray.ray.intersectPlane(plane, new THREE.Vector3());
  }
  function toPx(v) { tmp.copy(v).project(camera); return [(tmp.x + 1) / 2 * W, (1 - tmp.y) / 2 * H]; }
  function setWall(b, p, n) {
    b.position.set(p.x, 0, p.z);
    b.quaternion.setFromVectors(new CANNON.Vec3(0, 0, 1), new CANNON.Vec3(n.x, 0, n.z));
  }
  let preset = '';
  function layout() {
    const r = stage.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    const a = W / H;
    camera.aspect = a;
    if (a < 0.75) { preset = 'tall'; camera.fov = 36; camera.position.set(0, 2.05, 0.84); camera.lookAt(0, 0, -0.16); }
    else if (a < 1.3) { preset = 'mid'; camera.fov = 32; camera.position.set(0, 1.62, 1.08); camera.lookAt(0, 0, -0.1); }
    else { preset = 'wide'; camera.fov = 28; camera.position.set(0, 1.3, 1.45); camera.lookAt(0, 0, -0.02); }
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const dist = camera.position.length();
    scene.fog.near = dist * 0.8; scene.fog.far = dist * 2.3;
    // границы мира: плоскости по краям видимого пола
    const fl = floorAt(-0.985, -0.97), fr = floorAt(0.985, -0.97), bl = floorAt(-0.985, 0.55), br = floorAt(0.985, 0.55);
    const back = floorAt(0, 0.62);
    if (fl && fr && bl && br && back) {
      const inL = new THREE.Vector3(-(bl.z - fl.z), 0, bl.x - fl.x).normalize(); if (inL.x < 0) inL.negate();
      const inR = new THREE.Vector3(br.z - fr.z, 0, -(br.x - fr.x)).normalize(); if (inR.x > 0) inR.negate();
      setWall(walls[0], fl, inL); setWall(walls[1], fr, inR);
      setWall(walls[2], fl, new THREE.Vector3(0, 0, -1));
      setWall(walls[3], back, new THREE.Vector3(0, 0, 1));
      bounds.front = fl.z; bounds.back = back.z;
    }
    // линия корта: от нижнего края кадра в глубину
    const cx = floorAt(lineX[preset] ?? 0.16, 0);
    ctrLine.position.set(cx ? cx.x : 0.2, 0.0016, 0);
    // свет и тень следуют за композицией
    const mid = floorAt(0.1, -0.2) || new THREE.Vector3();
    key.position.set(mid.x - 0.9, 2.8, mid.z + 1.0); key.target.position.copy(mid);
    rim.position.set(mid.x + 1.6, 1.2, mid.z - 2.4);
    const sc = key.shadow.camera, span = preset === 'tall' ? 1.2 : 1.5;
    sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 0.5; sc.far = 6; sc.updateProjectionMatrix();
    renderer.setSize(W, H, false);
    fences();
    // всё, что оказалось за новыми границами, мягко возвращаем
    for (const it of items) {
      if (!it.live) continue;
      const p = it.body.position;
      if (p.z > bounds.front - 0.02 || p.z < bounds.back + 0.02) { p.z = THREE.MathUtils.clamp(p.z, bounds.back + 0.1, bounds.front - 0.1); p.y += 0.05; it.body.wakeUp(); }
    }
  }
  const bounds = { front: 0.5, back: -1 };

  // Невидимые бортики на полу под текстом и карточками: мяч, откатившись, не заезжает
  // за заголовок или стеклянную плашку (иначе он просвечивает сквозь размытие).
  let fenceBodies = [], fenceKey = '';
  function fences() {
    const rects = avoidRects(), k = W + 'x' + H + ':' + rects.map(r => r.map(Math.round).join(',')).join(';');
    if (k === fenceKey) return;
    fenceKey = k;
    for (const b of fenceBodies) world.removeBody(b);
    fenceBodies = [];
    for (const r0 of rects) {
      // у края окна бортик уходит за стенку, чтобы мяч не протиснулся между ними
      const e = 90, r = [r0[0] < e ? -W * 0.1 : r0[0], r0[1] < e ? -H * 0.1 : r0[1], r0[2] > W - e ? W * 1.1 : r0[2], r0[3] > H - e ? H * 1.1 : r0[3]];
      const nx =x => THREE.MathUtils.clamp(x / W * 2 - 1, -1.2, 1.2), ny = y => THREE.MathUtils.clamp(1 - y / H * 2, -1.2, 0.85);
      const q = [[r[0], r[3]], [r[2], r[3]], [r[2], r[1]], [r[0], r[1]]].map(([x, y]) => floorAt(nx(x), ny(y), BALL_R));
      if (q.some(v => !v)) continue;
      const area = q.reduce((s, v, i) => { const w = q[(i + 1) % 4]; return s + (v.z * w.x - v.x * w.z); }, 0);
      if (area < 0) q.reverse();
      const c = q.reduce((a, v) => a.add(v), new THREE.Vector3()).multiplyScalar(0.25);
      const hgt = 0.5, verts = [];
      for (const v of q) verts.push(new CANNON.Vec3(v.x - c.x, -0.05, v.z - c.z));
      for (const v of q) verts.push(new CANNON.Vec3(v.x - c.x, hgt, v.z - c.z));
      const faces = [[4, 5, 6, 7], [3, 2, 1, 0], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
      try {
        const body = new CANNON.Body({ mass: 0, material: mFloor, shape: new CANNON.ConvexPolyhedron({ vertices: verts, faces }) });
        body.position.set(c.x, 0, c.z);
        world.addBody(body); fenceBodies.push(body);
      } catch (e) { /* вырожденный прямоугольник: пропускаем */ }
    }
    // окно поменяло размер: предмет, оказавшийся под текстом, переносим на свободное место
    if (started) for (const it of items) {
      if (!it.live) continue;
      const b = it.body, [x, y] = toPx(new THREE.Vector3(b.position.x, b.position.y, b.position.z));
      if (freePx(x, y, rects, 4)) continue;
      const p = freeSpot(rects);
      if (!p) continue;
      b.position.set(p.x, (it.kind === 'ball' ? BALL_R : it.dims.thickness / 2) + 0.06, p.z);
      b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); commit(b); b.wakeUp();
    }
  }
  function freeSpot(rects) {
    for (let k = 0; k < 200; k++) {
      const p = floorAt(rnd(-0.9, 0.9), rnd(-0.9, 0.45));
      if (!p || p.z > bounds.front - 0.05 || p.z < bounds.back + 0.05) continue;
      const [x, y] = toPx(p);
      if (freePx(x, y, rects, 24)) return p;
    }
    return null;
  }

  /* ---------- куда класть: свободное от текста место ---------- */
  // прямоугольники по вёрстке (offset*), без учёта анимации входа, в координатах окна
  function avoidRects() {
    return avoid.flatMap(sel => [...stage.querySelectorAll(sel)]).map(el => {
      let x = 0, y = 0, n = el;
      while (n && n !== stage) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
      const m = 14;
      return [x - m, y - m, x + el.offsetWidth + m, y + el.offsetHeight + m];
    }).filter(r => r[2] > r[0] && r[3] > r[1]);
  }
  function freePx(x, y, rects, pad = 0) {
    if (x < W * 0.02 || x > W * 0.98 || y < H * 0.06 || y > H * 0.985) return false;
    for (const r of rects) if (x > r[0] - pad && x < r[2] + pad && y > r[1] - pad && y < r[3] + pad) return false;
    return true;
  }
  // точки, которыми ракетка касается пола: обод головы, середина головы и ручка
  const FP_UV = (() => {
    const uv = [];                                           // доли радиуса головы: вдоль оси и поперёк
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; uv.push([Math.cos(a), Math.sin(a)]); }
    for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + 0.4; uv.push([Math.cos(a) * 0.5, Math.sin(a) * 0.5]); }
    return uv;
  })();
  function racketFootprint(c, yaw, d, y = 0.02) {
    const pts = [], ax = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), sd = new THREE.Vector3(ax.z, 0, -ax.x);
    const at = (u, v) => pts.push(new THREE.Vector3(c.x + ax.x * u + sd.x * v, y, c.z + ax.z * u + sd.z * v));
    for (const [a, b] of FP_UV) at(d.headCenterY + a * d.headRadius, b * d.headRadius);
    at(d.headCenterY, 0);
    for (let k = 0; k <= 5; k++) at(-d.length / 2 + k / 5 * (d.headCenterY - d.headRadius + d.length / 2), 0);
    return pts;
  }
  // точка пола p лежит на ракетке q (голова кругом, ручка полосой) с запасом pad
  function inRacket(p, q, pad = 0) {
    const d = q.d, ax = Math.sin(q.yaw), az = Math.cos(q.yaw);
    const hx = q.c.x + ax * d.headCenterY, hz = q.c.z + az * d.headCenterY;
    if (Math.hypot(p.x - hx, p.z - hz) < d.headRadius + pad) return true;
    const u = (p.x - q.c.x) * ax + (p.z - q.c.z) * az, v = (p.x - q.c.x) * az - (p.z - q.c.z) * ax;
    return u > -d.length / 2 - pad && u < d.headCenterY && Math.abs(v) < d.handleWidth / 2 + pad;
  }
  const DEF_DIMS = { length: 0.455, width: 0.252, thickness: 0.06, headLen: 0.297, headCenterY: 0.079, headRadius: 0.126, handleLen: 0.158, handleWidth: 0.04, handleThick: 0.037 };
  function plan() {
    const rects = avoidRects();
    const inside = p => p.z < bounds.front - 0.03 && p.z > bounds.back + 0.05;
    const randFloor = () => { const p = floorAt(rnd(-0.94, 0.94), rnd(-0.94, 0.5)); return p && inside(p) ? p : null; };
    // ракетки: не на текст, не друг на друга
    const rk = items.filter(i => i.kind === 'racket');
    const placed = [];
    for (const it of rk) {
      const d = it.dims || DEF_DIMS;
      // ищем место без нарушений; если такого нет, берём вариант с наименьшими (текст важнее, чем касание ракеток)
      let best = null, bestScore = Infinity;
      for (let k = 0; k < 500 && bestScore > 0; k++) {
        const c = randFloor(); if (!c) continue;
        const yaw = rnd(0, Math.PI * 2), fp = racketFootprint(c, yaw, d);
        let score = 0;
        for (const p of fp) { const [x, y] = toPx(p); if (!freePx(x, y, rects, 10)) score += 10; }
        for (const q of placed) {
          for (const p of fp) if (inRacket(p, q, 0.015)) score += 3;
          for (const p of q.fp) if (inRacket(p, { c, yaw, d }, 0.015)) score += 3;
        }
        if (score < bestScore) { bestScore = score; best = { c, yaw, d, fp }; }
      }
      if (!best) { const c = floorAt(rnd(-0.3, 0.6), rnd(-0.7, -0.2)) || new THREE.Vector3(), yaw = rnd(0, 6.28); best = { c, yaw, d, fp: racketFootprint(c, yaw, d) }; }
      placed.push(best);
      // у новой модели оборот читается, поэтому иногда ракетка лежит оборотом вверх
      it.plan = { x: best.c.x, z: best.c.z, yaw: best.yaw, h: rnd(0.1, 0.2), flip: Math.random() < 0.3 };
    }
    // мячи: кучками у ракеток и пару одиночных
    const anchors = placed.map(p => p.c.clone());
    for (let k = 0; k < 200 && anchors.length < Math.max(3, rk.length + 2); k++) {
      const c = randFloor(); if (!c) continue;
      const [x, y] = toPx(c); if (freePx(x, y, rects, 30)) anchors.push(c);
    }
    if (!anchors.length) anchors.push(floorAt(0.3, -0.5) || new THREE.Vector3());
    // мяч не кладём на ракетку: иначе он падает на обод и разлетается
    const onRacket = p => placed.some(q => inRacket(p, q, BALL_R * 1.1));
    const spots = [];
    for (const it of items.filter(i => i.kind === 'ball')) {
      let best = null;
      for (let k = 0; k < 300 && !best; k++) {
        const a = anchors[(Math.random() * anchors.length) | 0], s = k < 150 ? 0.16 : 0.3;
        const p = new THREE.Vector3(a.x + rnd(-s, s), BALL_R, a.z + rnd(-s * 0.7, s * 0.7));
        if (!inside(p)) continue;
        const [x, y] = toPx(p);
        if (!freePx(x, y, rects, 6)) continue;
        if (spots.some(q => Math.hypot(q.x - p.x, q.z - p.z) < BALL_R * 2.15)) continue;
        if (k < 260 && onRacket(p)) continue;
        best = p;
      }
      if (!best) { best = randFloor() || new THREE.Vector3(0.2, 0, -0.3); best.y = BALL_R; }
      spots.push(best);
      // высота падения: путь на экране не должен проходить через текст
      let h = rnd(0.12, 0.32);
      for (let t = 0; t < 8; t++) {
        const top = toPx(new THREE.Vector3(best.x, BALL_R + h, best.z));
        if (freePx(top[0], top[1], rects, 4)) break;
        h *= 0.62;
      }
      it.plan = { x: best.x, z: best.z, h: Math.max(0.02, h) };
    }
    // порядок падения: сначала ракетки, потом мячи вперемешку
    let t = 0.05;
    for (const it of rk) { it.t = t; t += 0.16; }
    const bs = items.filter(i => i.kind === 'ball').sort(() => Math.random() - 0.5);
    bs.forEach((it, i) => { it.t = 0.3 + i * 0.065 + rnd(0, 0.08); });
  }

  /* ---------- тела ---------- */
  function commit(b) {
    b.previousPosition.copy(b.position); b.interpolatedPosition.copy(b.position); b.initPosition.copy(b.position);
    b.previousQuaternion.copy(b.quaternion); b.interpolatedQuaternion.copy(b.quaternion); b.initQuaternion.copy(b.quaternion);
  }
  function drop(it) {
    const p = it.plan;
    let body;
    if (it.kind === 'ball') {
      body = new CANNON.Body({ mass: 0.058, material: mBall, shape: new CANNON.Sphere(BALL_R), linearDamping: 0.32, angularDamping: 0.78 });
      body.position.set(p.x, BALL_R + p.h, p.z);
      body.quaternion.setFromEuler(rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28));
      body.velocity.set(rnd(-0.08, 0.08), 0, rnd(-0.08, 0.08));
    } else {
      const d = it.dims;
      body = new CANNON.Body({ mass: 0.36, material: mRacket, linearDamping: 0.1, angularDamping: 0.35 });
      for (const s of racketShapes(d, lite)) body.addShape(s.shape, s.offset, s.q);
      // ракетка лежит плашмя: голова (+Y модели) смотрит по направлению yaw, лицо (+Z модели) вверх или вниз.
      // Поворот на -90° вокруг X кладёт лицо вверх, а голову направляет в -Z, поэтому тогда yaw + 180°.
      const faceUp = !p.flip;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((faceUp ? -1 : 1) * Math.PI / 2 + rnd(-0.15, 0.15), 0, rnd(-0.1, 0.1)));
      q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw + (faceUp ? Math.PI : 0)));
      body.quaternion.set(q.x, q.y, q.z, q.w);
      body.position.set(p.x, d.thickness / 2 + p.h, p.z);
    }
    body.sleepSpeedLimit = 0.03; body.sleepTimeLimit = 0.4;
    commit(body);
    world.addBody(body);
    it.body = body; it.live = true;
    if (it.obj) it.obj.visible = true;
  }

  /* ---------- контактные тени ---------- */
  const m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), quat = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  const bq = new THREE.Quaternion(), bs = new THREE.Vector3(), ay = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function sync() {
    for (const it of items) {
      if (!it.live) { blobs.alpha.array[it.blob] = 0; continue; }
      const b = it.body;
      pos.set(b.interpolatedPosition.x, b.interpolatedPosition.y, b.interpolatedPosition.z);
      quat.set(b.interpolatedQuaternion.x, b.interpolatedQuaternion.y, b.interpolatedQuaternion.z, b.interpolatedQuaternion.w);
      let sx, sz, yaw = 0, hgt;
      if (it.kind === 'ball') {
        m4.compose(pos, quat, one); ballMesh.setMatrixAt(it.idx, m4);
        hgt = Math.max(0, pos.y - BALL_R); sx = sz = BALL_R * 2.3;
      } else {
        it.obj.position.copy(pos); it.obj.quaternion.copy(quat);
        ay.set(0, 1, 0).applyQuaternion(quat);
        const flat = Math.hypot(ay.x, ay.z);
        yaw = Math.atan2(ay.x, ay.z);
        hgt = Math.max(0, pos.y - it.dims.thickness / 2);
        sx = it.dims.width * 1.05; sz = it.dims.length * (0.35 + 0.65 * flat);
      }
      const fade = THREE.MathUtils.clamp(1 - hgt / 0.35, 0, 1), grow = 1 + hgt * 2.2;
      bq.setFromAxisAngle(UP, yaw); bs.set(sx * grow, 1, sz * grow);
      m4.compose(tmp.set(pos.x, 0.0008, pos.z), bq, bs);
      blobs.mesh.setMatrixAt(it.blob, m4);
      blobs.alpha.array[it.blob] = (it.kind === 'ball' ? 0.55 : 0.4) * fade * fade;
    }
    ballMesh.instanceMatrix.needsUpdate = true;
    blobs.mesh.instanceMatrix.needsUpdate = true;
    blobs.alpha.needsUpdate = true;
  }

  /* ---------- указатель: невидимая мягкая сфера ---------- */
  const PR = 0.045;
  const ptrBody = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, material: mPtr, shape: new CANNON.Sphere(PR) });
  ptrBody.allowSleep = false; ptrBody.collisionResponse = false; ptrBody.position.set(0, -5, 0);
  world.addBody(ptrBody);
  const ptr = { active: false, nx: 0, ny: 0, last: 0 };
  let lastPush = 0;
  stage.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    const r = canvas.getBoundingClientRect();
    ptr.nx = ((e.clientX - r.left) / r.width) * 2 - 1; ptr.ny = -((e.clientY - r.top) / r.height) * 2 + 1;
    ptr.last = lastPush = performance.now();
    if (!ptr.active) {
      ptr.active = true;
      const p = floorAt(ptr.nx, ptr.ny, BALL_R);
      if (p) { ptrBody.position.set(p.x, BALL_R, p.z); ptrBody.collisionResponse = true; }
    }
    wake();
  }, { passive: true });
  stage.addEventListener('pointerleave', () => { ptr.active = false; });

  /* ---------- кадр (рисуем только пока что-то движется) ---------- */
  let started = false, ready = false, t0 = 0, raf = 0, last = 0, visible = true, quietFor = 0;
  function anyAwake() {
    for (const it of items) if (it.live && it.body.sleepState !== CANNON.Body.SLEEPING) return true;
    return false;
  }
  function pending() { return items.some(it => !it.live && it.plan && (it.kind === 'ball' || it.obj)); }
  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const tt = (now - t0) / 1000;
    if (started) for (const it of items) if (!it.live && it.plan && tt >= it.t && (it.kind === 'ball' || it.obj)) drop(it);
    if (ptr.active) {
      const p = floorAt(ptr.nx, ptr.ny, BALL_R);
      if (p) {
        p.z = THREE.MathUtils.clamp(p.z, bounds.back, bounds.front);
        const c = ptrBody.position, k = 1 / Math.max(dt, 1 / 240);
        let vx = (p.x - c.x) * k, vz = (p.z - c.z) * k; const sp = Math.hypot(vx, vz), cap = 0.7;
        if (sp > cap) { vx *= cap / sp; vz *= cap / sp; }
        ptrBody.velocity.set(vx, 0, vz);
      }
      if (now - ptr.last > 1500) ptr.active = false;
    } else { ptrBody.velocity.set(0, 0, 0); ptrBody.position.set(0, -5, 0); ptrBody.collisionResponse = false; }
    world.step(STEP, dt, lite ? 4 : 6);
    sync();
    renderer.render(scene, camera);
    // через 7 с после падения всё гарантированно лежит: усыпляем остатки дрожания решателя
    if (started && !ptr.active && !pending() && now - Math.max(t0, lastPush) > 7000) for (const it of items) if (it.live && it.body.sleepState !== CANNON.Body.SLEEPING) it.body.sleep();
    const moving = ptr.active || anyAwake() || pending();
    quietFor = moving ? 0 : quietFor + dt;
    if (quietFor < 0.4 && visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function wake() { if (!raf && ready && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } quietFor = 0; }
  function renderOnce() { if (!ready) return; sync(); renderer.render(scene, camera); }

  new IntersectionObserver(([en]) => {
    visible = en.isIntersecting;
    if (visible) { if (startOnView && !started && en.intersectionRatio > 0.3) { wantBegin = true; begin(); } wake(); }
  }, { threshold: [0, 0.3, 0.6] }).observe(stage);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  let rz = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(rz);
    rz = requestAnimationFrame(() => {
      layout();
      if (!started && ready) plan();
      for (const it of items) if (it.live) it.body.wakeUp();
      renderOnce(); wake();
    });
  }).observe(stage);

  function settleNow(n) { for (let i = 0; i < n; i++) world.step(STEP); }
  function begin() {
    if (started || !racketsIn) return;
    started = true; t0 = performance.now();
    if (reduced) {
      for (const it of items) if (!it.live && it.plan && (it.kind === 'ball' || it.obj)) drop(it);
      settleNow(900); renderOnce();
      return;
    }
    wake();
  }

  /* ---------- запуск ---------- */
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => { layout(); renderOnce(); });
  layout();
  plan();
  renderer.compile(scene, camera);
  ready = true;
  renderOnce();
  stage.classList.add('is-gl-ready');
  // падение начинаем, когда ракетки загружены (не дольше 2,5 с), иначе они падают на уже лежащие мячи
  let racketsIn = !NR, wantBegin = !startOnView;
  setTimeout(() => { racketsIn = true; if (wantBegin) begin(); }, 2500);

  // ракетки догружаются отдельно; если опоздали, падают поверх мячей, как и в жизни
  if (NR) {
    Promise.all(items.filter(i => i.kind === 'racket').map(() => makeRacket())).then(objs => {
      items.filter(i => i.kind === 'racket').forEach((it, i) => {
        const o = objs[i];
        o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
        o.visible = false; scene.add(o);
        it.obj = o; it.dims = o.userData.dims;
      });
      racketsIn = true;
      if (!started) { plan(); if (wantBegin) begin(); }   // габарит настоящей модели точнее запасного
      else for (const it of items) if (it.kind === 'racket' && it.plan) {
        // падаем немного выше, чтобы не родиться внутри уже лежащих мячей
        it.plan.h = Math.max(it.plan.h, 0.16); it.t = Math.max(it.t, (performance.now() - t0) / 1000);
      }
      if (reduced && started) {
        for (const it of items) if (!it.live && it.kind === 'racket') drop(it);
        settleNow(700); renderOnce();
      } else wake();
    }).catch(err => console.info('racket model:', err && err.message));
  }

  const api = { renderer, scene, camera, wake, items, renderOnce, debug: () => ({ W, H, rects: avoidRects(), fences: fenceBodies.length, fenceBodies, world, bounds: { ...bounds }, ptr: { ...ptr, pos: [ptrBody.position.x, ptrBody.position.y, ptrBody.position.z], vel: [ptrBody.velocity.x, ptrBody.velocity.z], coll: ptrBody.collisionResponse }, raf }) };
  stage.__court = api;          // для проверочных скриптов
  return api;
}

// контактные тени-пятна: прозрачность на каждый экземпляр
function makeBlobs(count) {
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const alpha = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  geo.setAttribute('aAlpha', alpha);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    uniforms: { map: { value: blobTexture() } },
    vertexShader: `attribute float aAlpha; varying float vA; varying vec2 vUv;
      void main(){ vA = aAlpha; vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D map; varying float vA; varying vec2 vUv;
      void main(){ float a = texture2D(map, vUv).a * vA; gl_FragColor = vec4(0.0, 0.01, 0.05, a); }`,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return { mesh, alpha };
}
