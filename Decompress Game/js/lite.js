// 拆拆小镇 · 精简版：免费工具 + 整块坍塌 + 打击感。只验证"砸楼爽不爽"。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createAudio } from './audio.js';

/* ---------------- grid ---------------- */
const S = 1;                        // big chunky blocks
const GW = 96, GH = 64, OFF = 48;
const ISLAND_R = 21;
const GRAV = 26;
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];
const grid = new Int32Array(GW * GW * GH);
const gidx = (i, j, k) => (i + OFF) + (k + OFF) * GW + j * GW * GW;
const inGrid = (i, j, k) => i >= -OFF && i < OFF && k >= -OFF && k < OFF && j >= 0 && j < GH;
const cellI = x => Math.floor(x / S + 0.5), cellJ = y => Math.floor(y / S);
const solidAt = (x, y, z) => { const i = cellI(x), j = cellJ(y), k = cellI(z); return inGrid(i, j, k) && grid[gidx(i, j, k)] > 0; };

/* ---------------- renderer, sky, light ---------------- */
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#eef0ec', 120, 280);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 1000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.enablePan = false;
controls.minDistance = 25; controls.maxDistance = 120; controls.maxPolarAngle = 1.45;
controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };

const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color('#62a8e2') }, mid: { value: new THREE.Color('#a6d0ee') }, hor: { value: new THREE.Color('#e6eff2') }, bot: { value: new THREE.Color('#fbe2c6') } },
  vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform vec3 top, mid, hor, bot; varying vec3 vP;
    void main(){ float h = vP.y; vec3 c;
      if (h > 0.1) c = mix(mid, top, smoothstep(0.1, 0.8, h));
      else if (h > -0.2) c = mix(hor, mid, smoothstep(-0.2, 0.1, h));
      else c = mix(bot, hor, smoothstep(-0.6, -0.2, h));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
});
scene.add(new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), skyMat));
{
  const env = new THREE.Scene(); env.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat));
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(env, 0.02).texture; pm.dispose();
  scene.environmentIntensity = 0.55;
}
scene.add(new THREE.HemisphereLight('#c9d6ff', '#f0dcc6', 0.9));
const sun = new THREE.DirectionalLight('#ffe1b3', 3.0);
sun.position.set(26, 44, 18); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 40, bottom: -34, near: 1, far: 140 });
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.05;
scene.add(sun);
const fill = new THREE.DirectionalLight('#9fb2ff', 0.5); fill.position.set(-20, 12, -18); scene.add(fill);

// block shading: darker seams + darker near the ground
function patch(mat, heightAO = true) {
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying float vWY;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLoc = position;
        { vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          #endif
          wp = modelMatrix * wp; vWY = wp.y; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying float vWY;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 a = abs(vLoc) * ${(2 / S).toFixed(3)}; vec3 e = smoothstep(0.8, 1.0, a);
          float edge = max(max(e.x * e.y, e.x * e.z), e.y * e.z);
          float ao = 1.0 - 0.3 * edge;
          ${heightAO ? 'ao *= mix(0.65, 1.0, smoothstep(0.0, 3.0, vWY));' : ''}
          diffuseColor.rgb *= ao; }`);
  };
  mat.customProgramCacheKey = () => 'lite' + heightAO;
  return mat;
}
const blockGeo = new RoundedBoxGeometry(S, S, S, 2, S * 0.12);
const matteMat = patch(new THREE.MeshStandardMaterial({ roughness: 0.8 }));
const glassMat = patch(new THREE.MeshStandardMaterial({ roughness: 0.08, metalness: 0.15, envMapIntensity: 3 }));
const terrainMat = patch(new THREE.MeshStandardMaterial({ roughness: 0.9 }), false);

/* ---------------- island (top tiles recoloured per country) ---------------- */
let islandMesh = null;
const topTiles = [];   // [instance index, 'grass' | 'plaza' | 'rim']
{
  const tiles = [];
  for (let i = -ISLAND_R; i <= ISLAND_R; i++) for (let k = -ISLAND_R; k <= ISLAND_R; k++) {
    const d = Math.hypot(i, k);
    if (d > ISLAND_R - 0.3) continue;
    topTiles.push([tiles.length, d < 9 ? 'plaza' : 'grass', (i + k) & 1]);
    tiles.push([i, -0.5, k, 1, new THREE.Color('#93d46e')]);
    if (d > ISLAND_R - 1.6 && Math.random() < 0.6) { topTiles.push([tiles.length, 'rim', 0]); tiles.push([i, -1.5, k, 1, new THREE.Color('#86c866')]); }
  }
  for (let L = 0; L < 12; L++) {
    const r0 = (ISLAND_R - 0.6) * (1 - Math.pow(L / 12, 1.5)), r1 = (ISLAND_R - 0.6) * (1 - Math.pow((L + 1) / 12, 1.5));
    const R = Math.ceil(r0);
    for (let a2 = -R; a2 <= R; a2++) for (let b2 = -R; b2 <= R; b2++) {
      const d = Math.hypot(a2, b2) + rand(-0.4, 0.4);
      if (d > r0 || d < r1 - 1.5) continue;
      tiles.push([a2, -1.5 - L * 1.5, b2, 1.5, new THREE.Color(pick(L < 3 ? ['#d99d74', '#cf946c'] : ['#a88d80', '#9d8378', '#b39283'])).offsetHSL(0, 0, rand(-0.02, 0.02))]);
    }
  }
  islandMesh = new THREE.InstancedMesh(blockGeo, terrainMat, tiles.length);
  const m4 = new THREE.Matrix4();
  tiles.forEach(([x, y, z, sc, c], n) => { m4.makeScale(sc, sc, sc).setPosition(x, y, z); islandMesh.setMatrixAt(n, m4); islandMesh.setColorAt(n, c); });
  islandMesh.receiveShadow = true;
  scene.add(islandMesh);
}
const THEMES = {
  town: { name: '晴空小镇', sky: ['#62a8e2', '#a6d0ee', '#e6eff2', '#fbe2c6'], fog: '#eef0ec', sun: '#ffe1b3', grass: ['#93d46e', '#8acb67', '#9edb79', '#86c866'], plaza: ['#ece6dc', '#e2dbcf'], petals: null },
  old: { name: '樱花古城', sky: ['#6f7fcf', '#d9a9c4', '#ffd6bd', '#ffc2a6'], fog: '#f3d9cc', sun: '#ffc58f', grass: ['#a3cf7a', '#97c46e', '#acd685'], plaza: ['#ddd3c4', '#cfc4b2'], petals: ['#ffc1d6', '#ffd6e4', '#fff3f6'] },
};
let theme = null;
function applyTheme(key) {
  if (theme === key) return;
  theme = key;
  const T = THEMES[key], c = new THREE.Color();
  ['top', 'mid', 'hor', 'bot'].forEach((u, n) => skyMat.uniforms[u].value.set(T.sky[n]));
  scene.fog.color.set(T.fog); sun.color.set(T.sun);
  for (const [n, kind, odd] of topTiles) {
    if (kind === 'plaza') c.set(T.plaza[odd]);
    else if (T.petals && Math.random() < 0.08) c.set(pick(T.petals));
    else c.set(pick(T.grass));
    if (kind === 'rim') c.multiplyScalar(0.9);
    islandMesh.setColorAt(n, c.offsetHSL(0, 0, rand(-0.015, 0.015)));
  }
  islandMesh.instanceColor.needsUpdate = true;
}
// voxel clouds under and far around the island
const clouds = [];
{
  const cMat = new THREE.MeshStandardMaterial({ color: '#fff', roughness: 1, emissive: '#fff6ee', emissiveIntensity: 0.35 });
  const m4 = new THREE.Matrix4();
  for (let n = 0; n < 12; n++) {
    const cells = [], L = 3 + (n % 4), D = 2;
    for (let a = -L; a <= L; a++) for (let b = -D; b <= D; b++) for (let c = 0; c < 3; c++)
      if ((a / L) ** 2 + (b / D) ** 2 + (c / 2.2) ** 2 < 1 - Math.random() * 0.3) cells.push([a, c, b]);
    const im = new THREE.InstancedMesh(blockGeo, cMat, cells.length);
    cells.forEach(([a, c, b], q) => { m4.makeTranslation(a, c, b); im.setMatrixAt(q, m4); });
    const far = n >= 7;
    im.scale.setScalar(far ? 2.2 : 1.4);
    im.userData = { a: rand(0, 6.3), r: far ? rand(90, 120) : rand(30, 50), y: far ? rand(10, 40) : rand(-28, -10), sp: rand(0.008, 0.016) };
    scene.add(im); clouds.push(im);
  }
}

/* ---------------- buildings: parametric, driven by the level list ---------------- */
const GLASS = { c: '#9fcdf2', glass: true, hp: 1 };
// hit points: glass 1 · walls 2 · load-bearing columns 4 (reinforced 8) · steel core 10
const PILLAR = (c, hp = 4) => ({ c, hp, pillar: true });
const CORE = { c: '#7d8799', hp: 10, pillar: true, steel: true };
const PALS = {
  cream: { wall: '#f3ebdf', trim: '#ff6a5c', pillar: '#a99f92' },
  pink: { wall: '#f4dcd8', trim: '#e85a6a', pillar: '#9c948a' },
  terra: { wall: '#dcae96', trim: '#fffaf3', pillar: '#a97a66' },
  blue: { wall: '#dfe6ea', trim: '#3d8fd1', pillar: '#8b93a0' },
  gold: { wall: '#ece3d2', trim: '#e3b04b', pillar: '#9c948a' },
  wood: { wall: '#b8734a', trim: '#3c5a78', pillar: '#7a4a30', win: '#f3d48a' },
};
function genBuilding(def) {
  const out = new Map();
  const put = (i, j, k, spec) => { const key = i + ',' + j + ',' + k; if (!out.has(key)) out.set(key, [i, j, k, spec]); };
  const shell = (x0, y0, z0, w, h, d, wall, opt = {}) => {
    for (let j = 0; j < h; j++) for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) {
      const eA = a === 0 || a === w - 1, eB = b === 0 || b === d - 1, edge = eA || eB;
      const floor = j % (opt.fe || 4) === 0 || j === h - 1;
      if (!edge && !floor) continue;
      let c = edge ? wall : (opt.inner || '#d8d0c4');
      const along = eA ? b : a, corner = eA && eB;
      if (edge && !corner && j % (opt.fe || 4) !== 0 && j < h - 1 && along % 2 === 1 && along !== (eA ? d : w) - 1) c = opt.win || GLASS;
      if (edge && corner && opt.pillar) c = opt.pillar;
      if (opt.trim && j === h - 1) c = opt.trim;
      put(x0 + a, y0 + j, z0 + b, c);
    }
  };
  const roof = (cx, y0, cz, hw, hd, col, col2) => {
    for (let l = 0; hw - l >= 0 && hd - l >= 0; l++)
      for (let a = -(hw - l); a <= hw - l; a++) for (let b = -(hd - l); b <= hd - l; b++) put(cx + a, y0 + l, cz + b, l % 2 && col2 ? col2 : col);
  };
  // pillar layouts on the ground floor (2-thick columns)
  const pattern = (w, d, pat) => (a, b) => {
    const sA = a <= 1 || a >= w - 2, sB = b <= 1 || b >= d - 2;
    if (sA && sB) return true;
    if (pat === 'corners') return false;
    if (pat === 'mid') return (Math.abs(a - (w - 1) / 2) < 1 && sB) || (Math.abs(b - (d - 1) / 2) < 1 && sA);
    if (pat === 'grid') return (a % 4 <= 1 && sB) || (b % 4 <= 1 && sA);
    return (a % 3 <= 1 && sB) || (b % 3 <= 1 && sA);   // dense
  };
  // ground floor: columns with fragile glass between, then a solid slab
  const lobby = (w, d, pat, pillarC, slabC = '#cfc4b4') => {
    const x0 = -Math.floor(w / 2), z0 = -Math.floor(d / 2), at = pattern(w, d, pat);
    for (let j = 0; j < 3; j++) for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) {
      const edge = a === 0 || a === w - 1 || b === 0 || b === d - 1;
      if (at(a, b)) put(x0 + a, j, z0 + b, def.reinforce && b >= d - 2 ? PILLAR('#6f6a66', 8) : PILLAR(pillarC));
      else if (edge) put(x0 + a, j, z0 + b, GLASS);
    }
    for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) put(x0 + a, 3, z0 + b, slabC);
    return [x0, z0];
  };
  const core = (top) => { for (let j = 0; j < top; j++) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) put(a, j, b, CORE); };
  const P = PALS[def.pal || 'cream'];
  const pagodaTiers = (size, tiers, wall, roofC, win, y) => {
    let hs = size;
    for (let t = 0; t < tiers; t++) {
      shell(-hs, y, -hs, hs * 2 + 1, 3, hs * 2 + 1, wall, { win, fe: 3, inner: '#8a5a3a' });
      y += 3;
      for (let a = -hs - 1; a <= hs + 1; a++) for (let b = -hs - 1; b <= hs + 1; b++) put(a, y, b, roofC);
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(a * (hs + 1), y + 1, b * (hs + 1), '#e8b64a');
      y += 1; hs = Math.max(1, hs - 1);
    }
    return y;
  };
  if (def.core) core(def.kind === 'pagoda' ? 16 : 12);
  if (def.kind === 'tower') {
    const [x0, z0] = lobby(def.w, def.d, def.pat, P.pillar);
    shell(x0, 4, z0, def.w, def.h, def.d, P.wall, { pillar: '#cfc4b4', trim: P.trim, fe: 4, win: P.win });
    roof(0, 4 + def.h, 0, Math.floor(def.w / 2) - 1, Math.floor(def.d / 2) - 1, P.trim);
    if (def.h >= 18) for (let j = 0; j < 5; j++) put(0, 4 + def.h + Math.min(def.w, def.d) / 2 - 1 + j, 0, '#fffaf3');
  } else if (def.kind === 'pagoda') {
    const L = def.size + 1, roofC = pick(['#2f6f6a', '#3c5a78', '#4c8f5e']);
    lobby(L * 2 + 1, L * 2 + 1, def.pat, '#8f2f24', roofC);
    for (let a = -L - 1; a <= L + 1; a++) for (let b = -L - 1; b <= L + 1; b++) put(a, 4, b, roofC);
    const y = pagodaTiers(def.size, def.tiers, '#c2412f', roofC, '#f3d48a', 5);
    for (let j = 0; j < 4; j++) put(0, y + j, 0, '#e8b64a');
  } else if (def.kind === 'hall') {
    const [x0, z0] = lobby(def.w, def.d, def.pat, '#8f2f24');
    shell(x0, 4, z0, def.w, def.h, def.d, '#c2412f', { win: '#f3d48a', fe: 3, inner: '#8a5a3a' });
    roof(0, 4 + def.h, 0, Math.floor(def.w / 2) + 1, Math.floor(def.d / 2) + 1, '#3c5a78', '#2f4a66');
    put(-Math.floor(def.w / 2) + 2, 4 + def.h + Math.floor(def.d / 2) + 1, 0, '#e8b64a'); put(Math.floor(def.w / 2) - 2, 4 + def.h + Math.floor(def.d / 2) + 1, 0, '#e8b64a');
  } else if (def.kind === 'castle') {
    const [x0, z0] = lobby(def.w, def.d, def.pat, '#8c887f', '#9e9a92');
    const half = Math.floor(def.w / 2) - 1;
    for (let j = 4; j < 7; j++) for (let a = -half; a <= half; a++) for (let b = -half; b <= half; b++)
      if (Math.max(Math.abs(a), Math.abs(b)) >= half - 1 || j === 6) put(a, j, b, pick(['#9e9a92', '#8c887f', '#a8a49b']));
    const y = pagodaTiers(half - 2, 3, '#f6f2ea', '#4a5160', '#3b3f4a', 7);
    roof(0, y, 0, 2, 1, '#4a5160');
  } else if (def.kind === 'lighthouse') {
    for (let j = 0; j < 3; j++) for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) {
      const d = Math.hypot(a, b), ang = Math.atan2(b, a);
      if (d <= 1.45) put(a, j, b, CORE);
      else if (d <= 3.9 && d > 2.2 && Math.abs(((ang + Math.PI) % (Math.PI / 3)) - Math.PI / 6) < 0.32) put(a, j, b, PILLAR('#9c948a'));
      else if (d <= 3.9 && d > 2.9) put(a, j, b, GLASS);
    }
    for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) if (Math.hypot(a, b) <= 4.2) put(a, 3, b, '#cfc4b4');
    for (let j = 4; j < 24; j++) for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) {
      const d = Math.hypot(a, b);
      if (d <= 1.45 && j < 12) put(a, j, b, CORE);
      else if (d <= 3.9 && (d > 2.6 || j % 5 === 0)) put(a, j, b, d > 2.6 ? (Math.floor(j / 3) % 2 ? '#f2545b' : '#fffaf3') : '#d8d0c4');
    }
    for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) {
      const d = Math.hypot(a, b);
      if (d <= 4.4) put(a, 24, b, '#fffaf3');
      if (d <= 2.6 && d > 1.4) for (let j = 25; j < 28; j++) put(a, j, b, GLASS);
      if (d <= 2.6) put(a, 28, b, '#f2545b');
    }
    put(0, 29, 0, '#f2545b');
  }
  return { list: [...out.values()], slab: 3 };
}
// two countries, six buildings each, getting harder
const COUNTRIES = [
  { theme: 'town', levels: [
    { name: '小公寓', kind: 'tower', w: 7, d: 7, h: 10, pat: 'corners', pal: 'cream' },
    { name: '高塔', kind: 'tower', w: 9, d: 9, h: 20, pat: 'mid', pal: 'pink' },
    { name: '长公寓', kind: 'tower', w: 15, d: 7, h: 12, pat: 'grid', pal: 'terra' },
    { name: '灯塔', kind: 'lighthouse', tip: '中间有钢筋核心，陨石最快' },
    { name: '加固写字楼', kind: 'tower', w: 11, d: 9, h: 22, pat: 'dense', reinforce: true, pal: 'blue', tip: '深灰色柱子是加固柱，换一侧下手' },
    { name: '摩天楼', kind: 'tower', w: 11, d: 11, h: 32, pat: 'mid', core: true, pal: 'gold', tip: '钢筋核心 + 一圈柱子' },
  ] },
  { theme: 'old', levels: [
    { name: '小宝塔', kind: 'pagoda', size: 3, tiers: 3, pat: 'corners' },
    { name: '钟楼', kind: 'tower', w: 7, d: 7, h: 20, pat: 'corners', core: true, pal: 'wood', tip: '细高，但有钢筋核心' },
    { name: '大殿', kind: 'hall', w: 15, d: 9, h: 6, pat: 'grid', tip: '屋顶很重，柱子很多' },
    { name: '五重塔', kind: 'pagoda', size: 5, tiers: 5, pat: 'mid' },
    { name: '天守阁', kind: 'castle', w: 13, d: 13, pat: 'dense', reinforce: true, tip: '一侧是加固石柱' },
    { name: '九重塔', kind: 'pagoda', size: 6, tiers: 7, pat: 'dense', core: true, tip: '终极：密柱加钢筋核心' },
  ] },
];

/* ---------------- static blocks ---------------- */
let BI = [], BJ = [], BK = [], BC = [], BG = [], DMG = [], HP = [], HP0 = [], PAR = [4, 7], NB = 0, alive = new Uint8Array(0), BX = new Int32Array(0);
let total = 0, left = 0, SLAB = 3, CONTACT0 = 1;
let meshes = [null, null];
const building = new THREE.Group();      // wobbles when hit
scene.add(building);
const CRACK = new THREE.Color('#4a3a33');
// 3-star target: for each side, knock out column groups nearest that side first until the building
// would fall (same rule as stabilityCheck); the cheapest side is the bomb count, plus one for clean-up
function estimatePar() {
  const cells = [];
  let cx = 0, cz = 0;
  for (let b = 0; b < NB; b++) { cx += BI[b]; cz += BK[b]; if (BJ[b] === 0 && BG[b] === 0) cells.push(b); }
  cx /= NB; cz /= NB;
  const gid = new Map(), groups = [];
  for (const b0 of cells) {
    if (gid.has(b0)) continue;
    const g = { cells: [b0], cost: 1 }; gid.set(b0, g);
    for (let h = 0; h < g.cells.length; h++) {
      const b = g.cells[h];
      for (const [a, e] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const id = inGrid(BI[b] + a, 0, BK[b] + e) && grid[gidx(BI[b] + a, 0, BK[b] + e)];
        if (id && BG[id - 1] === 0 && !gid.has(id - 1)) { gid.set(id - 1, g); g.cells.push(id - 1); }
      }
    }
    g.x = g.cells.reduce((s2, b) => s2 + BI[b], 0) / g.cells.length;
    g.z = g.cells.reduce((s2, b) => s2 + BK[b], 0) / g.cells.length;
    if (g.cells.some(b => HP0[b] >= 8)) g.cost = 2;   // reinforced columns and the steel core take more
    groups.push(g);
  }
  let best = 99;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const order = [...groups].sort((p, q) => (q.x * dx + q.z * dz) - (p.x * dx + p.z * dz));
    const gone = new Set();
    let cost = 0;
    for (const g of order) {
      gone.add(g); cost += g.cost;
      let n = 0, minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
      for (const b of cells) if (!gone.has(gid.get(b))) { n++; minX = Math.min(minX, BI[b]); maxX = Math.max(maxX, BI[b]); minZ = Math.min(minZ, BK[b]); maxZ = Math.max(maxZ, BK[b]); }
      const outside = !n || cx < minX + 0.75 || cx > maxX - 0.75 || cz < minZ + 0.75 || cz > maxZ - 0.75;
      if (outside || n < CONTACT0 * 0.55) break;
    }
    best = Math.min(best, cost);
  }
  // steel cores and reinforced columns are harder to aim at: one extra move of slack
  const tough = groups.some(g => g.cost > 1) ? 1 : 0;
  return [best + 1 + tough, best + 4 + tough];
}
function setBlock(b, s) {
  const m = meshes[BG[b]], A = m.instanceMatrix.array, o = BX[b] * 16;
  A.fill(0, o, o + 16); A[o] = A[o + 5] = A[o + 10] = s; A[o + 15] = 1;
  A[o + 12] = BI[b] * S; A[o + 13] = BJ[b] * S + S / 2; A[o + 14] = BK[b] * S;
  m.instanceMatrix.needsUpdate = true;
}
function tintBlock(b) {
  const c = BC[b].clone().lerp(CRACK, 0.65 * (1 - HP[b] / HP0[b]));
  meshes[BG[b]].setColorAt(BX[b], c);
  meshes[BG[b]].instanceColor.needsUpdate = true;
}
function loadBuilding(def) {
  grid.fill(0);
  for (const m of meshes) if (m) { building.remove(m); m.dispose(); }
  const gen = genBuilding(def), list = gen.list;
  SLAB = gen.slab;
  BI = []; BJ = []; BK = []; BC = []; BG = []; DMG = []; HP = []; HP0 = [];
  for (const [i, j, k, spec] of list) {
    const obj = typeof spec === 'object', glass = obj && spec.glass, hp = obj ? spec.hp : 2;
    BI.push(i); BJ.push(j); BK.push(k); BG.push(glass ? 1 : 0); DMG.push(0); HP.push(hp); HP0.push(hp);
    BC.push(new THREE.Color(obj ? spec.c : spec).offsetHSL(0, 0, rand(-0.03, 0.03)));
    grid[gidx(i, j, k)] = BI.length;
  }
  NB = BI.length; total = left = NB;
  CONTACT0 = 0; for (let b = 0; b < NB; b++) if (BJ[b] === 0 && BG[b] === 0) CONTACT0++;
  PAR = estimatePar();
  alive = new Uint8Array(NB).fill(1); BX = new Int32Array(NB);
  const counts = [0, 0];
  for (let b = 0; b < NB; b++) BX[b] = counts[BG[b]]++;
  meshes = [matteMat, glassMat].map((mat, g) => {
    const m = new THREE.InstancedMesh(blockGeo, mat, Math.max(1, counts[g]));
    m.count = counts[g]; m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    building.add(m); return m;
  });
  for (let b = 0; b < NB; b++) { setBlock(b, 1); meshes[BG[b]].setColorAt(BX[b], BC[b]); }
  meshes.forEach(m => { if (m.instanceColor) m.instanceColor.needsUpdate = true; });
  let maxH = 0; for (let b = 0; b < NB; b++) maxH = Math.max(maxH, BJ[b]);
  controls.target.set(0, Math.min(maxH * 0.4, 10), 0);
  camera.position.set(-34, 26, 44).normalize().multiplyScalar(Math.max(52, maxH * 1.9)).add(controls.target);
  controls.update();
}

/* ---------------- particles ---------------- */
const easeOutBack = k => 1 + 2.9 * Math.pow(k - 1, 3) + 1.9 * Math.pow(k - 1, 2);
class Puffs {
  constructor(max) {
    this.n = 0; this.max = max;
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), max);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.count = 0; this.mesh.frustumCulled = false; scene.add(this.mesh);
    this.d = Array.from({ length: max }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), s: 1, life: 0, max: 1, rise: 0.6 }));
  }
  emit(p, v, col, s, life, rise = 0.6) {
    if (this.n >= this.max) return;
    const q = this.d[this.n]; q.p.copy(p); q.v.copy(v); q.s = s; q.life = q.max = life; q.rise = rise;
    this.mesh.instanceColor.array.set([col.r, col.g, col.b], this.n * 3); this.n++;
    this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt) {
    const A = this.mesh.instanceMatrix.array, C = this.mesh.instanceColor.array;
    for (let i = 0; i < this.n; i++) {
      const q = this.d[i];
      q.life -= dt;
      if (q.life <= 0) { const l = --this.n; [this.d[i], this.d[l]] = [this.d[l], this.d[i]]; C.copyWithin(i * 3, l * 3, l * 3 + 3); this.mesh.instanceColor.needsUpdate = true; i--; continue; }
      q.v.multiplyScalar(Math.max(0, 1 - 2.4 * dt)); q.v.y += q.rise * dt; q.p.addScaledVector(q.v, dt);
      const t = 1 - q.life / q.max, s = q.s * (t < 0.18 ? easeOutBack(t / 0.18) : 1 - Math.pow((t - 0.18) / 0.82, 2));
      const o = i * 16; A.fill(0, o, o + 16); A[o] = A[o + 5] = A[o + 10] = Math.max(0, s); A[o + 15] = 1; A[o + 12] = q.p.x; A[o + 13] = q.p.y; A[o + 14] = q.p.z;
    }
    this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
const puffs = new Puffs(900);
const PUFF = ['#ffffff', '#f7f2ea', '#efeaf3'].map(c => new THREE.Color(c));
const WARM = ['#ffe3c4', '#ffd2b0'].map(c => new THREE.Color(c));
function dust(p, n, spread, size) {
  for (let k = 0; k < n; k++) {
    const a = rand(0, 6.28), s = rand(0.4, 1) * spread;
    puffs.emit(_t.set(p.x + rand(-0.5, 0.5), p.y + rand(0, 0.4), p.z + rand(-0.5, 0.5)), _t2.set(Math.cos(a) * s, rand(0.5, 2), Math.sin(a) * s), pick(PUFF), rand(0.5, 1) * size, rand(0.8, 1.4));
  }
}
const _t = new THREE.Vector3(), _t2 = new THREE.Vector3();

/* ---------------- loose debris (single blocks) ---------------- */
const MAXD = 3000;
const debrisMesh = new THREE.InstancedMesh(blockGeo, matteMat, MAXD);
debrisMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAXD * 3), 3);
debrisMesh.count = 0; debrisMesh.castShadow = debrisMesh.receiveShadow = true; debrisMesh.frustumCulled = false;
scene.add(debrisMesh);
const deb = [];
const hm = new Float32Array(GW * GW);
const hcol = (x, z) => { const i = cellI(x) + OFF, k = cellI(z) + OFF; return i < 0 || i >= GW || k < 0 || k >= GW ? -1 : i + k * GW; };
function spawnDebris(p, v, col, sc = rand(0.85, 0.97)) {
  if (deb.length >= MAXD) { const o = deb.findIndex(d => d.rest); removeDebris(o >= 0 ? o : 0); }
  const q = new THREE.Quaternion();
  deb.push({ p: p.clone(), v: v.clone(), q, w: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(2 + v.length() * 0.6), c: col.clone(), s: sc, rest: false, t: 0, life: rand(6, 9), fade: 1, col: -1, add: 0 });
}
function removeDebris(i) { const d = deb[i]; if (d.add && d.col >= 0) hm[d.col] -= d.add; deb[i] = deb[deb.length - 1]; deb.pop(); }
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _sv = new THREE.Vector3();
function updateDebris(dt) {
  let heavy = 0; const hp = new THREE.Vector3();
  for (let i = 0; i < deb.length; i++) {
    const d = deb[i], h = d.s * 0.5;
    if (d.rest) {
      d.life -= dt;
      if (d.life < 0) { d.fade -= dt * 1.5; if (d.fade <= 0) { removeDebris(i); i--; } }
      continue;
    }
    d.v.y -= GRAV * dt; d.v.x *= 1 - 0.15 * dt; d.v.z *= 1 - 0.15 * dt;
    const nx = d.p.x + d.v.x * dt, nz = d.p.z + d.v.z * dt;
    if (solidAt(nx, d.p.y, d.p.z)) d.v.x *= -0.3; else d.p.x = nx;
    if (solidAt(d.p.x, d.p.y, nz)) d.v.z *= -0.3; else d.p.z = nz;
    d.p.y += d.v.y * dt;
    const col = hcol(d.p.x, d.p.z);
    let floor = d.p.x * d.p.x + d.p.z * d.p.z < ISLAND_R * ISLAND_R && col >= 0 ? hm[col] : -1e9;
    if (solidAt(d.p.x, d.p.y - h, d.p.z)) floor = Math.max(floor, (cellJ(d.p.y - h) + 1) * S);
    let grounded = false;
    if (d.p.y - h < floor) {
      d.p.y = floor + h;
      if (d.v.y < -4) { if (d.v.y < -8) { heavy++; hp.add(d.p); } d.v.y *= -rand(0.15, 0.3); d.v.x *= 0.6; d.v.z *= 0.6; d.w.multiplyScalar(0.5); }
      else { d.v.y = 0; d.v.x *= Math.max(0, 1 - 8 * dt); d.v.z *= Math.max(0, 1 - 8 * dt); d.w.multiplyScalar(Math.max(0, 1 - 6 * dt)); grounded = true; }
    }
    const wl = d.w.length();
    if (wl > 1e-3) { _q.setFromAxisAngle(_sv.copy(d.w).divideScalar(wl), wl * dt); d.q.premultiply(_q); }
    if (grounded && d.v.x * d.v.x + d.v.z * d.v.z < 0.3) { d.t += dt; if (d.t > 0.2) { d.rest = true; if (col >= 0) { d.col = col; d.add = d.s * 0.55; hm[col] += d.add; } } }
    if (d.p.y < -50) { removeDebris(i); i--; }
  }
  if (heavy >= 12) { shake(0.12); hp.divideScalar(heavy); ringDust(hp, 2.5); }
  const A = debrisMesh.instanceMatrix.array, C = debrisMesh.instanceColor.array;
  for (let i = 0; i < deb.length; i++) {
    const d = deb[i];
    _m.compose(d.p, d.q, _sv.setScalar(d.s * (d.rest && d.life < 0 ? Math.max(0, d.fade) : 1)));
    _m.toArray(A, i * 16); C[i * 3] = d.c.r; C[i * 3 + 1] = d.c.g; C[i * 3 + 2] = d.c.b;
  }
  debrisMesh.count = deb.length; debrisMesh.instanceMatrix.needsUpdate = true; debrisMesh.instanceColor.needsUpdate = true;
}
function ringDust(p, r) {
  for (let n = 0; n < 16; n++) { const a = n / 16 * 6.28; puffs.emit(_t.set(p.x + Math.cos(a) * r, 0.4, p.z + Math.sin(a) * r), _t2.set(Math.cos(a) * 7, rand(0.5, 1.5), Math.sin(a) * 7), pick(PUFF), rand(0.7, 1.1), rand(0.8, 1.3), 0.4); }
}

/* ---------------- rigid chunks: whole sections fall, topple and shatter on impact ---------------- */
const chunkMesh = new THREE.InstancedMesh(blockGeo, matteMat, 4000);
chunkMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(4000 * 3), 3);
chunkMesh.count = 0; chunkMesh.castShadow = true; chunkMesh.frustumCulled = false;
scene.add(chunkMesh);
const chunks = [];
function makeChunk(blocks, impact) {
  const com = new THREE.Vector3();
  let minY = 1e9, maxY = -1e9;
  for (const b of blocks) { com.x += BI[b] * S; com.y += BJ[b] * S + S / 2; com.z += BK[b] * S; minY = Math.min(minY, BJ[b] * S); maxY = Math.max(maxY, BJ[b] * S + S); }
  com.divideScalar(blocks.length);
  const members = blocks.map(b => ({ off: new THREE.Vector3(BI[b] * S - com.x, BJ[b] * S + S / 2 - com.y, BK[b] * S - com.z), c: BC[b].clone().lerp(CRACK, 0.65 * (1 - HP[b] / HP0[b])) }));
  // topple away from where it was hit, hinging on the bottom edge on that side
  const dir = _t.set(com.x - impact.x, 0, com.z - impact.z);
  if (dir.lengthSq() < 0.01) dir.set(rand(-1, 1), 0, rand(-1, 1));
  dir.normalize();
  let reach = 0;
  for (const m of members) reach = Math.max(reach, m.off.x * dir.x + m.off.z * dir.z);
  const pivot = new THREE.Vector3(com.x + dir.x * reach, minY, com.z + dir.z * reach);
  const axis = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
  const tall = (maxY - minY) > 4 && blocks.length > 25;
  chunks.push({ members, pos: com, q: new THREE.Quaternion(), v: new THREE.Vector3(0, -1, 0), w: new THREE.Vector3(), pivot, axis, ang: 0, angV: tall ? 0.25 : 0, hinge: tall, t: 0, size: blocks.length });
  if (!tall) chunks[chunks.length - 1].w.set(rand(-0.6, 0.6), rand(-0.3, 0.3), rand(-0.6, 0.6));
}
const _rel = new THREE.Vector3(), _wp = new THREE.Vector3();
function updateChunks(dt) {
  let n = 0;
  const A = chunkMesh.instanceMatrix.array, C = chunkMesh.instanceColor.array;
  for (let ci = chunks.length - 1; ci >= 0; ci--) {
    const ch = chunks[ci];
    ch.t += dt;
    if (ch.hinge) {
      // rotate about the bottom edge like a falling tree, then let go
      ch.angV += 2.2 * dt * (1 + ch.ang * 2);
      const da = ch.angV * dt;
      ch.ang += da;
      _q.setFromAxisAngle(ch.axis, da);
      ch.q.premultiply(_q);
      _rel.copy(ch.pos).sub(ch.pivot).applyQuaternion(_q);
      ch.pos.copy(ch.pivot).add(_rel);
      // the base slides down onto the ground while the rest keeps swinging over like a felled tree
      if (ch.pivot.y > 0.5) { const dy = Math.min(ch.pivot.y - 0.5, 4 * dt); ch.pivot.y -= dy; ch.pos.y -= dy; }
      if (ch.ang > 1.6) {   // safety: let go if it somehow never touches down
        ch.hinge = false;
        ch.w.copy(ch.axis).multiplyScalar(ch.angV);
        ch.v.copy(ch.w).cross(_rel);
      }
    } else {
      ch.v.y -= GRAV * dt;
      ch.pos.addScaledVector(ch.v, dt);
      const wl = ch.w.length();
      if (wl > 1e-4) { _q.setFromAxisAngle(_sv.copy(ch.w).divideScalar(wl), wl * dt); ch.q.premultiply(_q); }
    }
    // impact test against the island and standing blocks
    let hit = false;
    const step = ch.members.length > 200 ? 3 : 1;
    for (let m = 0; m < ch.members.length && !hit; m += step) {
      _wp.copy(ch.members[m].off).applyQuaternion(ch.q).add(ch.pos);
      const onIsland = _wp.x * _wp.x + _wp.z * _wp.z < ISLAND_R * ISLAND_R;
      if (onIsland && _wp.y < 0.45 && (!ch.hinge || ch.ang > 0.35)) hit = true;
      else if (!ch.hinge && ch.size < 200 && ch.t > 0.18 && solidAt(_wp.x, _wp.y - 0.3, _wp.z)) hit = true;
    }
    if (hit || ch.pos.y < -45) { shatter(ch); chunks.splice(ci, 1); continue; }
    _m.compose(ch.pos, ch.q, _sv.setScalar(1));
    for (const mb of ch.members) {
      if (n >= 4000) break;
      _wp.copy(mb.off).applyMatrix4(_m);
      _m.toArray(A, n * 16); A[n * 16 + 12] = _wp.x; A[n * 16 + 13] = _wp.y; A[n * 16 + 14] = _wp.z;
      C[n * 3] = mb.c.r; C[n * 3 + 1] = mb.c.g; C[n * 3 + 2] = mb.c.b;
      n++;
    }
  }
  chunkMesh.count = n; chunkMesh.instanceMatrix.needsUpdate = true; chunkMesh.instanceColor.needsUpdate = true;
}
function shatter(ch) {
  const lin = ch.hinge ? _t2.copy(ch.axis).multiplyScalar(ch.angV).cross(_rel.copy(ch.pos).sub(ch.pivot)) : _t2.copy(ch.v);
  const low = new THREE.Vector3(ch.pos.x, 0, ch.pos.z);
  for (const mb of ch.members) {
    _wp.copy(mb.off).applyQuaternion(ch.q);
    const p = _wp.clone().add(ch.pos);
    const spin = new THREE.Vector3().copy(ch.w).cross(_wp);
    const v = lin.clone().add(spin).multiplyScalar(0.55);
    v.x += rand(-3, 3); v.z += rand(-3, 3); v.y = Math.abs(v.y) * 0.25 + rand(1, 5);
    spawnDebris(p, v, mb.c);
  }
  const big = ch.size;
  ringDust(low, Math.min(6, 1.5 + big / 60));
  dust(low, Math.min(20, 4 + big / 15), 4, 1.4);
  shake(Math.min(1.1, 0.2 + big / 250));
  sfx.boom(Math.min(2, 0.4 + big / 200)); sfx.crumble(big);
  if (big >= 120) slowMo(0.45);
  if (big >= 40) hitStop(0.06);
  addChain(0, low);   // keeps the chain alive while pieces land
}

/* ---------------- destruction ---------------- */
const lastImpact = new THREE.Vector3();
let collapseDirty = false;
function destroy(b, v) {
  alive[b] = 0; left--;
  grid[gidx(BI[b], BJ[b], BK[b])] = 0;
  setBlock(b, 0);
  const c = BC[b].clone().lerp(CRACK, 0.65 * (1 - HP[b] / HP0[b]));
  const p = new THREE.Vector3(BI[b] * S, BJ[b] * S + S / 2, BK[b] * S);
  if (BG[b] === 1) { for (let k = 0; k < 3; k++) spawnDebris(p, v.clone().add(_t.set(rand(-2, 2), rand(0, 3), rand(-2, 2))), c, rand(0.25, 0.4)); }
  else spawnDebris(p, v, c);
  addChain(1, p);
}
// deal damage in a sphere: dmgIn at the centre fading to dmgOut at the edge, crackDmg just outside it
let tough = 0, toughTold = false;
function blast(c, radius, power, dmgIn, dmgOut, crackDmg = 1, crackR = radius + 1.6) {
  const R = Math.ceil(crackR) + 1, ci = cellI(c.x), cj = cellJ(c.y), ck = cellI(c.z);
  let count = 0;
  for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) for (let dk = -R; dk <= R; dk++) {
    const i = ci + di, j = cj + dj, k = ck + dk;
    if (!inGrid(i, j, k)) continue;
    const id = grid[gidx(i, j, k)];
    if (!id) continue;
    const b = id - 1;
    const p = _t.set(i * S - c.x, j * S + S / 2 - c.y, k * S - c.z), d = p.length();
    const lim = BG[b] === 1 ? radius * 1.5 : radius;
    let dmg = 0;
    if (d <= lim) dmg = dmgOut + (dmgIn - dmgOut) * (1 - d / lim);
    else if (d <= crackR) dmg = crackDmg;
    if (!dmg) continue;
    HP[b] -= dmg;
    if (HP[b] <= 0) {
      const f = Math.max(0, 1 - d / (radius * 1.2)), dirv = d > 0.01 ? p.divideScalar(d) : _t.set(0, 1, 0);
      destroy(b, dirv.multiplyScalar(power * (0.4 + 0.6 * f) * rand(0.7, 1.2)).add(_t2.set(0, power * 0.3 * f, 0)));
      count++;
    } else {
      tintBlock(b);
      if (HP0[b] >= 3) tough++;
    }
  }
  for (const d of deb) {
    const off = _t.copy(d.p).sub(c), dl = off.length();
    if (dl < radius * 2 && dl > 0.01) { d.rest = false; d.t = 0; if (d.add) { hm[d.col] -= d.add; d.add = 0; } d.v.addScaledVector(off.divideScalar(dl), power * 0.7 * (1 - dl / (radius * 2))); d.v.y += power * 0.3; }
  }
  lastImpact.copy(c);
  collapseDirty = true;
  wobble(Math.min(0.03, 0.006 + radius * 0.004));
  return count;
}
// everything no longer connected to the ground becomes falling chunks
const NB6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
function collapseCheck() {
  const seen = new Uint8Array(NB), q = [];
  for (let b = 0; b < NB; b++) if (alive[b] && BJ[b] === 0) { seen[b] = 1; q.push(b); }
  for (let h = 0; h < q.length; h++) {
    const b = q[h];
    for (const [a, c, e] of NB6) {
      const i = BI[b] + a, j = BJ[b] + c, k = BK[b] + e;
      if (!inGrid(i, j, k)) continue;
      const id = grid[gidx(i, j, k)];
      if (id && !seen[id - 1]) { seen[id - 1] = 1; q.push(id - 1); }
    }
  }
  const loose = [];
  for (let b = 0; b < NB; b++) if (alive[b] && !seen[b]) loose.push(b);
  if (!loose.length) { stabilityCheck(); return; }
  // split the loose blocks into connected pieces, each becomes one rigid chunk
  const mark = new Uint8Array(NB);
  for (const b of loose) mark[b] = 1;
  for (const b0 of loose) {
    if (mark[b0] !== 1) continue;
    const comp = [b0]; mark[b0] = 2;
    for (let h = 0; h < comp.length; h++) {
      const b = comp[h];
      for (const [a, c, e] of NB6) {
        const i = BI[b] + a, j = BJ[b] + c, k = BK[b] + e;
        if (!inGrid(i, j, k)) continue;
        const id = grid[gidx(i, j, k)];
        if (id && mark[id - 1] === 1) { mark[id - 1] = 2; comp.push(id - 1); }
      }
    }
    for (const b of comp) { alive[b] = 0; left--; grid[gidx(BI[b], BJ[b], BK[b])] = 0; setBlock(b, 0); }
    addChain(comp.length, new THREE.Vector3(BI[comp[0]] * S, BJ[comp[0]] * S, BK[comp[0]] * S));
    makeChunk(comp, lastImpact);
  }
  sfx.crumble(loose.length);
  banner(loose.length >= 60 ? '轰——整段坍塌！' : '');
  stabilityCheck();
}
function stabilityCheck() {
  const upper = [];
  let cx = 0, cz = 0, contacts = 0, minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9, all = 0, sx = 0, sz = 0;
  for (let b = 0; b < NB; b++) {
    if (!alive[b]) continue;
    all++; cx += BI[b]; cz += BK[b];
    if (BJ[b] >= SLAB) upper.push(b);
    if (BJ[b] === 0 && BG[b] === 0) { contacts++; sx += BI[b]; sz += BK[b]; minX = Math.min(minX, BI[b]); maxX = Math.max(maxX, BI[b]); minZ = Math.min(minZ, BK[b]); maxZ = Math.max(maxZ, BK[b]); }
  }
  if (!all || upper.length < 30) return;
  cx /= all; cz /= all;
  // the centre of mass must sit comfortably inside what is left standing, not on its edge
  const outside = cx < minX + 0.75 || cx > maxX - 0.75 || cz < minZ + 0.75 || cz > maxZ - 0.75;
  // a third of the legs gone is enough to bring it down
  const weak = contacts < CONTACT0 * 0.55;
  if (!outside && !weak) {
    // warn when it is getting close: the building creaks
    if (contacts < CONTACT0 * 0.72) { wobble(0.02); sfx.crumble(20); banner('楼在晃了……'); }
    return;
  }
  // it falls away from the legs that are left
  const sc = contacts ? new THREE.Vector3(sx / contacts * S, 0, sz / contacts * S) : new THREE.Vector3();
  if (contacts === 0) sc.set(lastImpact.x, 0, lastImpact.z);
  for (const b of upper) { alive[b] = 0; left--; grid[gidx(BI[b], BJ[b], BK[b])] = 0; setBlock(b, 0); }
  addChain(upper.length, new THREE.Vector3(cx * S, SLAB * S, cz * S));
  makeChunk(upper, sc);
  banner('整栋楼倒了！');
  sfx.crumble(upper.length); shake(0.4); slowMo(0.6);
  collapseDirty = true;   // the leftover legs settle on the next check
}

/* ---------------- feel: hit-stop, slow motion, shake, wobble ---------------- */
let freeze = 0, slow = 0, trauma = 0, wob = 0, wobV = 0;
const hitStop = t => { freeze = Math.max(freeze, t); };
const slowMo = t => { slow = Math.max(slow, t); };
const shake = a => { trauma = Math.min(1.2, trauma + a); };
const wobble = a => { wobV += a * 30; };

/* ---------------- chain score ---------------- */
let chain = 0, chainT = 0, best = 0, hits = 0, coins = 0, chainPos = new THREE.Vector3();
function addChain(n, p) {
  chain += n; chainT = 1.2;
  if (p) chainPos.copy(p);
  if (chain > best) best = chain;
}
function endChain() {
  if (chain >= 20) {
    const mult = 1 + Math.floor(Math.sqrt(chain / 25));
    const gain = chain * mult;
    coins += gain; saveProg();
    flyText(`+${gain.toLocaleString()} ${mult > 1 ? `（连锁 ×${mult}）` : ''}`);
    if (mult >= 3) sfx.chime(); else sfx.coin();
  }
  chain = 0;
}

/* ---------------- tools: free, with charges ---------------- */
const TOOLS = {
  hammer: { name: '锤子', key: 1, max: 1, recharge: 0.3, color: '#ff8a5b' },
  bomb: { name: '炸弹', key: 2, max: 3, recharge: 4, color: '#6c7bff' },
  meteor: { name: '陨石', key: 3, max: 1, recharge: 15, color: '#ffa51f' },
};
const charge = { hammer: 1, bomb: 3, meteor: 1 }, rech = { hammer: 0, bomb: 0, meteor: 0 };
let tool = 'hammer';
const sfx = createAudio();
const hammers = [], bombs = [], meteors = [];
const steelMat = new THREE.MeshStandardMaterial({ color: '#8890b3', roughness: 0.35, metalness: 0.35 });
const woodMat = new THREE.MeshStandardMaterial({ color: '#c98a55', roughness: 0.8 });
function useHammer(hit) {
  const toward = _t.copy(camera.position).sub(hit.point); toward.y = 0; toward.normalize();
  const target = hit.point.clone().addScaledVector(hit.normal, 0.7);
  const grip = target.clone().addScaledVector(toward, 5); grip.y += 0.8;
  const rig = new THREE.Group(); rig.position.copy(grip); rig.lookAt(target);
  const swing = new THREE.Group(); rig.add(swing);
  const L = grip.distanceTo(target);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, L, 10).rotateX(Math.PI / 2).translate(0, 0, L / 2), woodMat);
  const head = new THREE.Mesh(new RoundedBoxGeometry(1.4, 2.4, 1.4, 2, 0.22), steelMat); head.position.z = L;
  head.castShadow = handle.castShadow = true;
  swing.add(handle, head); rig.scale.setScalar(0.01);
  scene.add(rig);
  hammers.push({ rig, swing, hit, t: 0, done: false });
}
function updateHammers(dt) {
  for (let n = hammers.length - 1; n >= 0; n--) {
    const h = hammers[n]; h.t += dt; const t = h.t;
    let ang, sc = 1;
    if (t < 0.11) { const k = t / 0.11; ang = -0.7 - 1.4 * (1 - (1 - k) ** 2); sc = 0.3 + 0.7 * k; }
    else if (t < 0.2) { const k = (t - 0.11) / 0.09; ang = -2.1 * (1 - k * k); }
    else if (t < 0.34) { ang = -0.3 * Math.sin((t - 0.2) / 0.14 * Math.PI); }
    else { const k = Math.min(1, (t - 0.34) / 0.2); ang = -0.6 * k; sc = 1 - k * k; }
    h.swing.rotation.x = ang; h.rig.scale.setScalar(Math.max(0.001, sc));
    if (!h.done && t >= 0.2) {
      h.done = true;
      const p = h.hit.point;
      tough = 0;
      const cnt = blast(p.clone().addScaledVector(h.hit.normal, -0.4), 1.3, 7, 1, 1, 0);
      if (tough && !cnt) { sfx.clank(); if (!toughTold) { toughTold = true; banner('柱子很硬：多敲几下，或者用炸弹更快'); } }
      dust(p, 3 + Math.min(5, cnt), 2.5, 0.8);
      shake(0.25); hitStop(cnt ? 0.05 : 0.03); sfx.thud(); if (cnt) sfx.crumble(cnt * 2);
    }
    if (t > 0.55) { scene.remove(h.rig); hammers.splice(n, 1); }
  }
}
function useBomb(hit) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.7, 24, 16), new THREE.MeshStandardMaterial({ color: '#d9433a', roughness: 0.3, emissive: '#ffd34d', emissiveIntensity: 0 }));
  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 6), new THREE.MeshBasicMaterial({ color: '#ffb347' })); fuse.position.set(0.1, 0.85, 0); fuse.rotation.z = -0.3;
  body.castShadow = true; g.add(body, fuse);
  g.position.copy(hit.point).addScaledVector(hit.normal, 0.7);
  g.scale.setScalar(0.01);
  scene.add(g);
  bombs.push({ g, body, t: 0 });
  sfx.tick();
}
function updateBombs(dt) {
  for (let n = bombs.length - 1; n >= 0; n--) {
    const b = bombs[n]; b.t += dt;
    const k = b.t / 0.85, pulse = 0.5 + 0.5 * Math.sin(b.t * (12 + k * 30));
    b.body.material.emissiveIntensity = pulse * (0.4 + k * 2);
    b.g.scale.setScalar(Math.min(1, b.t / 0.1) * (1 + pulse * 0.08 + k * 0.15));
    if (Math.floor(b.t * 6) !== Math.floor((b.t - dt) * 6)) sfx.tick();
    if (b.t >= 0.85) {
      scene.remove(b.g); bombs.splice(n, 1);
      const c = b.g.position.clone();
      blast(c, 2.8, 12, 10, 3, 1);
      boom(c, 2.8);
      sfx.boom(1); shake(0.55); hitStop(0.08);
    }
  }
}
function useMeteor(hit) {
  const end = hit.point.clone();
  const start = end.clone().add(_t.set(rand(-25, 25), 50, rand(-25, 25)));
  const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(1.8, 1), new THREE.MeshStandardMaterial({ color: '#8b5e4a', flatShading: true, emissive: '#ff5a1f', emissiveIntensity: 0.8 }));
  rock.castShadow = true; rock.position.copy(start);
  const warn = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color: '#ff7a3d', transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  warn.position.copy(end).addScaledVector(hit.normal, 0.05); warn.quaternion.setFromUnitVectors(_t.set(0, 0, 1), hit.normal); warn.scale.setScalar(4.5);
  scene.add(rock, warn);
  meteors.push({ rock, warn, start, end, t: 0 });
  sfx.whoosh(1.1);
}
function updateMeteors(dt, time) {
  for (let n = meteors.length - 1; n >= 0; n--) {
    const m = meteors[n]; m.t += dt;
    const k = Math.min(1, m.t / 1.1);
    m.rock.position.lerpVectors(m.start, m.end, k * k); m.rock.rotation.x += dt * 5;
    m.warn.material.opacity = 0.4 + 0.5 * Math.abs(Math.sin(time * 12));
    if (Math.random() < 0.8) puffs.emit(m.rock.position, _t2.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)), pick(WARM), rand(0.8, 1.4), 0.7, 0.3);
    if (k >= 1) {
      scene.remove(m.rock, m.warn); meteors.splice(n, 1);
      blast(m.end, 4.5, 16, 14, 5, 2);
      boom(m.end, 4.5);
      sfx.boom(2); shake(1.1); hitStop(0.12); slowMo(0.35);
    }
  }
}
// fireball + smoke ring
const fx = [];
function boom(p, r) {
  const fb = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: '#fff1c0', transparent: true, depthWrite: false }));
  fb.position.copy(p); scene.add(fb);
  let t = 0;
  fx.push(dt => { t += dt; const k = t / 0.45; fb.scale.setScalar(r * (0.3 + 0.9 * (1 - (1 - Math.min(1, k * 2)) ** 3))); fb.material.opacity = 1 - k; fb.material.color.lerp(new THREE.Color('#ff8a3d'), dt * 4); if (k >= 1) { scene.remove(fb); return false; } return true; });
  for (let n = 0; n < r * 6; n++) { _t2.randomDirection(); _t2.y = Math.abs(_t2.y) * 0.6; puffs.emit(_t.copy(p).addScaledVector(_t2, r * 0.4), _t2.clone().multiplyScalar(r * 1.6), pick(n % 3 ? PUFF : WARM), rand(0.8, 1.4) * (0.5 + r * 0.2), rand(1, 1.7), 0.8); }
  ringDust(new THREE.Vector3(p.x, 0, p.z), r * 0.6);
}

/* ---------------- raycast (voxel DDA + ground) ---------------- */
function raycast(ray) {
  const o = ray.origin, d = ray.direction;
  let best = null;
  if (d.y < 0) { const t = -o.y / d.y, x = o.x + d.x * t, z = o.z + d.z * t; if (x * x + z * z < ISLAND_R * ISLAND_R) best = { dist: t, point: new THREE.Vector3(x, 0, z), normal: new THREE.Vector3(0, 1, 0) }; }
  const org = [o.x / S + 0.5 + OFF, o.y / S, o.z / S + 0.5 + OFF], dir = [d.x, d.y, d.z], hi = [GW, GH, GW];
  let tmin = 0, tmax = 1e9;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(dir[a]) < 1e-9) { if (org[a] < 0 || org[a] > hi[a]) return best; continue; }
    let t1 = -org[a] / dir[a], t2 = (hi[a] - org[a]) / dir[a]; if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  }
  if (tmin > tmax) return best;
  let t = tmin + 1e-5;
  const pos = org.map((v, a) => v + dir[a] * t), cell = pos.map(Math.floor), st = dir.map(Math.sign), td = dir.map(v => Math.abs(1 / v));
  const tm = [0, 1, 2].map(a => t + (st[a] > 0 ? cell[a] + 1 - pos[a] : pos[a] - cell[a]) * td[a]);
  let axis = -1;
  for (let n = 0; n < 400 && t <= tmax; n++) {
    const [ix, iy, iz] = cell;
    if (ix >= 0 && ix < GW && iy >= 0 && iy < GH && iz >= 0 && iz < GW && grid[ix + iz * GW + iy * GW * GW]) {
      const dist = t * S;
      if (best && best.dist < dist) return best;
      const normal = new THREE.Vector3(); if (axis >= 0) normal.setComponent(axis, -st[axis]); else normal.y = 1;
      return { dist, point: o.clone().addScaledVector(d, dist), normal, block: true };
    }
    axis = tm[0] < tm[1] ? (tm[0] < tm[2] ? 0 : 2) : (tm[1] < tm[2] ? 1 : 2);
    t = tm[axis]; tm[axis] += td[axis]; cell[axis] += st[axis];
  }
  return best;
}

/* ---------------- UI ---------------- */
const $ = id => document.getElementById(id);
const dock = $('dock');
dock.innerHTML = Object.entries(TOOLS).map(([t, T]) => `<button class="tool key" data-tool="${t}" style="--tc:${T.color}"><kbd>${T.key}</kbd><b>${T.name}</b><span class="pips"></span><i class="cd"></i></button>`).join('');
const btns = [...dock.querySelectorAll('.tool')];
function setTool(t) { tool = t; btns.forEach(b => b.classList.toggle('on', b.dataset.tool === t)); ring.material.color.set(TOOLS[t].color); }
btns.forEach(b => b.addEventListener('click', () => { sfx.init(); setTool(b.dataset.tool); }));
const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
scene.add(ring);
setTool('hammer');
function updateDockUI() {
  for (const b of btns) {
    const t = b.dataset.tool, T = TOOLS[t];
    b.querySelector('.pips').innerHTML = T.max > 1 ? Array.from({ length: T.max }, (_, i) => `<i class="${i < charge[t] ? 'on' : ''}"></i>`).join('') : '';
    const frac = charge[t] >= T.max ? 0 : 1 - rech[t] / T.recharge;
    b.querySelector('.cd').style.height = (charge[t] > 0 ? 0 : frac * 100) + '%';
    b.classList.toggle('empty', charge[t] <= 0);
  }
}
let bannerT = 0;
function banner(text) { if (!text) return; const el = $('banner'); el.textContent = text; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); bannerT = 1.6; }
function flyText(text) {
  const p = chainPos.clone().project(camera);
  const el = document.createElement('div'); el.className = 'fly'; el.textContent = text;
  el.style.left = (p.x * 0.5 + 0.5) * innerWidth + 'px'; el.style.top = (-p.y * 0.5 + 0.5) * innerHeight + 'px';
  document.body.appendChild(el); setTimeout(() => el.remove(), 1400);
}

/* ---------------- input ---------------- */
const mouse = new THREE.Vector2(), raycaster = new THREE.Raycaster();
let hasMouse = false, hover = null, done = false;
const pointers = new Set();
function setMouse(e) { mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); hasMouse = true; }
canvas.addEventListener('pointerdown', e => {
  pointers.add(e.pointerId); sfx.init();
  if (e.button !== 0 || pointers.size > 1 || done || mapOpen) return;
  setMouse(e);
  raycaster.setFromCamera(mouse, camera);
  const hit = raycast(raycaster.ray);
  if (!hit || charge[tool] <= 0) { if (charge[tool] <= 0) sfx.fail(); return; }
  charge[tool]--; hits++;
  ({ hammer: useHammer, bomb: useBomb, meteor: useMeteor })[tool](hit);
});
canvas.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || pointers.size <= 1) setMouse(e); });
addEventListener('pointerup', e => pointers.delete(e.pointerId));
addEventListener('pointercancel', e => pointers.delete(e.pointerId));
addEventListener('keydown', e => { const t = Object.keys(TOOLS).find(k => String(TOOLS[k].key) === e.key); if (t) setTool(t); });
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

/* ---------------- progress, map and level flow ---------------- */
const prog = { stars: {}, coins: 0 };
try { Object.assign(prog, JSON.parse(localStorage.getItem('cczz-lite') || '{}')); } catch (e) { /* no storage */ }
coins = prog.coins || 0;
const saveProg = () => { prog.coins = coins; try { localStorage.setItem('cczz-lite', JSON.stringify(prog)); } catch (e) { /* ignore */ } };
const lid = (c, i) => COUNTRIES[c].theme + '-' + i;
const starsOf = (c, i) => prog.stars[lid(c, i)] || 0;
const isOpen = (c, i) => (c === 0 && i === 0) || (i > 0 ? starsOf(c, i - 1) > 0 : starsOf(c - 1, COUNTRIES[c - 1].levels.length - 1) > 0);
let cur = null, mapOpen = false;
function startLevel(c, i) {
  cur = { c, i };
  mapOpen = false; $('map').classList.remove('show'); $('done').classList.remove('show');
  done = false;
  for (const ch of chunks) shatter(ch);
  chunks.length = 0;
  for (const d of deb) d.life = Math.min(d.life, rand(0, 0.5));
  applyTheme(COUNTRIES[c].theme);
  const def = COUNTRIES[c].levels[i];
  loadBuilding(def);
  hits = 0; best = 0; endT = 0;
  $('bname').textContent = `${THEMES[COUNTRIES[c].theme].name} ${i + 1}/${COUNTRIES[c].levels.length} · ${def.name}`;
  $('par').textContent = `${PAR[0]} 次内 ★★★ · ${PAR[1]} 次内 ★★`;
  if (def.tip) setTimeout(() => banner(def.tip), 700);
  building.position.y = -30; riseT = 0;
  sfx.init();
}
let riseT = 1, endT = 0;
function finish() {
  done = true;
  const pct = Math.round((1 - left / total) * 100);
  const stars = hits <= PAR[0] ? 3 : hits <= PAR[1] ? 2 : 1;
  const id = lid(cur.c, cur.i), was = prog.stars[id] || 0;
  prog.stars[id] = Math.max(was, stars);
  saveProg();
  $('dStars').innerHTML = [0, 1, 2].map(i => `<i class="${i < stars ? 'on' : ''}"></i>`).join('');
  $('dInfo').innerHTML = `拆除 <b>${pct}%</b> · 出手 <b>${hits}</b> 次 · 最大连锁 <b>${best}</b> 块`;
  $('dTip').textContent = stars === 3 ? (was < 3 ? '完美！找准承重柱，一下推倒整栋楼。' : '又是 3 星！') : `${PAR[0]} 次内拆完能拿 3 星：先看清哪一侧柱子最少，集中炸那一侧`;
  const nx = nextOf(cur.c, cur.i);
  $('next').textContent = nx ? (nx.c !== cur.c ? `解锁「${THEMES[COUNTRIES[nx.c].theme].name}」！` : '下一栋') : '回地图';
  $('done').classList.add('show');
  sfx.chime();
}
function nextOf(c, i) {
  if (i + 1 < COUNTRIES[c].levels.length) return { c, i: i + 1 };
  if (c + 1 < COUNTRIES.length) return { c: c + 1, i: 0 };
  return null;
}
$('next').addEventListener('click', () => { sfx.init(); sfx.click(); const nx = nextOf(cur.c, cur.i); if (nx) startLevel(nx.c, nx.i); else openMap(); });
$('again').addEventListener('click', () => { sfx.init(); sfx.click(); startLevel(cur.c, cur.i); });
$('toMap').addEventListener('click', () => { sfx.init(); sfx.click(); openMap(); });
$('mapBtn').addEventListener('click', () => { sfx.init(); sfx.click(); openMap(); });
function openMap() {
  mapOpen = true; done = true;
  $('done').classList.remove('show');
  const total3 = COUNTRIES.reduce((s2, C) => s2 + C.levels.length * 3, 0);
  const got = Object.values(prog.stars).reduce((s2, v) => s2 + v, 0);
  $('mStars').textContent = `${got} / ${total3}`;
  $('mCoins').textContent = coins.toLocaleString();
  $('countries').innerHTML = COUNTRIES.map((C, c) => {
    const T = THEMES[C.theme], open = isOpen(c, 0);
    const sum = C.levels.reduce((s2, _, i) => s2 + starsOf(c, i), 0);
    return `<section class="country ${open ? '' : 'locked'}" style="--s1:${T.sky[1]};--s2:${T.sky[3]}">
      <header><h2>${T.name}</h2><span>★ ${sum} / ${C.levels.length * 3}</span></header>
      ${open ? '' : `<p class="lockmsg">拆完「${THEMES[COUNTRIES[c - 1].theme].name}」最后一栋解锁</p>`}
      <ol class="path">${C.levels.map((L, i) => {
        const st = starsOf(c, i), ok = isOpen(c, i), now = ok && !st;
        return `<li class="${ok ? '' : 'lock'} ${now ? 'now' : ''} ${st ? 'done' : ''}">
          <button class="node" data-c="${c}" data-i="${i}" ${ok ? '' : 'disabled'}>${i + 1}</button>
          <b>${L.name}</b><span class="st">${[0, 1, 2].map(k => `<i class="${k < st ? 'on' : ''}"></i>`).join('')}</span></li>`;
      }).join('')}</ol></section>`;
  }).join('');
  $('map').classList.add('show');
}
$('countries').addEventListener('click', e => {
  const b = e.target.closest('.node');
  if (!b || b.disabled) return;
  sfx.init(); sfx.click();
  startLevel(+b.dataset.c, +b.dataset.i);
});
$('continue').addEventListener('click', () => {
  sfx.init(); sfx.click();
  for (let c = 0; c < COUNTRIES.length; c++) for (let i = 0; i < COUNTRIES[c].levels.length; i++) if (isOpen(c, i) && !starsOf(c, i)) return startLevel(c, i);
  startLevel(0, 0);
});

/* ---------------- main loop ---------------- */
const clock = new THREE.Timer();
let time = 0;
function step(dt) {
  time += dt;
  for (const t of Object.keys(TOOLS)) {
    if (charge[t] < TOOLS[t].max) { rech[t] += dt; if (rech[t] >= TOOLS[t].recharge) { rech[t] = 0; charge[t]++; } }
  }
  updateHammers(dt); updateBombs(dt); updateMeteors(dt, time);
  if (collapseDirty) { collapseDirty = false; collapseCheck(); }
  updateChunks(dt); updateDebris(dt); puffs.update(dt);
  for (let n = fx.length - 1; n >= 0; n--) if (!fx[n](dt)) fx.splice(n, 1);
  chainT -= dt; if (chainT <= 0 && chain) endChain();
  for (const c of clouds) { const u = c.userData; u.a += u.sp * dt; c.position.set(Math.cos(u.a) * u.r, u.y, Math.sin(u.a) * u.r); }
  if (riseT < 1) { riseT = Math.min(1, riseT + dt * 1.6); building.position.y = -30 * (1 - easeOutBack(riseT)); }
  // give the pile a moment to settle before the result card
  if (!done && riseT >= 1 && total && left / total <= 0.08 && !chunks.length) { endT += dt; if (endT > 1.8) finish(); } else endT = 0;
}
function frame() {
  clock.update();
  let real = Math.min(clock.getDelta(), 1 / 30);
  if (freeze > 0) { freeze -= real; real = 0; }               // hit-stop: the world holds its breath
  const scale = slow > 0 ? 0.3 : 1;
  if (slow > 0) slow -= real;
  const dt = real * scale;
  if (dt > 0) step(dt);
  // aim ring
  hover = hasMouse && !done ? (raycaster.setFromCamera(mouse, camera), raycast(raycaster.ray)) : null;
  ring.visible = !!hover;
  if (hover) {
    ring.position.copy(hover.point).addScaledVector(hover.normal, 0.04);
    ring.quaternion.setFromUnitVectors(_t.set(0, 0, 1), hover.normal);
    ring.scale.setScalar({ hammer: 1.25, bomb: 2.8, meteor: 4.5 }[tool]);
  }
  // building wobble (spring)
  wobV += -wob * 90 * real - wobV * 9 * real; wob += wobV * real;
  building.rotation.z = wob; building.rotation.x = wob * 0.6;
  // camera: shake + slight pull-back during slow motion
  controls.autoRotate = mapOpen; controls.autoRotateSpeed = 0.5;
  controls.update();
  trauma = Math.max(0, trauma - real * 1.8);
  const sh = trauma * trauma * 0.8;
  const off = _t.set(rand(-1, 1) * sh, rand(-1, 1) * sh, rand(-1, 1) * sh);
  camera.fov += ((slow > 0 ? 46 : 40) - camera.fov) * Math.min(1, real * 6); camera.updateProjectionMatrix();
  camera.position.add(off);
  renderer.render(scene, camera);
  camera.position.sub(off);
  updateDockUI();
  $('pct').textContent = total ? Math.round((1 - left / total) * 100) + '%' : '0%';
  $('bar').style.width = total ? (1 - left / total) * 100 + '%' : '0';
  $('coins').textContent = coins.toLocaleString();
  $('hits').textContent = hits;
  const ce = $('chain');
  if (chain >= 10) { ce.textContent = `连锁 ${chain}`; ce.classList.add('show'); } else ce.classList.remove('show');
  if (bannerT > 0) { bannerT -= real; if (bannerT <= 0) $('banner').classList.remove('show'); }
  requestAnimationFrame(frame);
}
window.__start = (c, i) => { startLevel(c, i); return [COUNTRIES[c].levels[i].name, total, CONTACT0, PAR]; };
window.__sim = n => { for (let k = 0; k < n; k++) step(1 / 60); };
window.__hit = (t, x, y, z) => { const hit = { point: new THREE.Vector3(x, y, z), normal: new THREE.Vector3(0, 0, 1) }; ({ hammer: useHammer, bomb: useBomb, meteor: useMeteor })[t](hit); };
window.__stab = () => { let c = 0, all = 0; const pts = []; for (let b = 0; b < NB; b++) { if (!alive[b]) continue; all++; if (BJ[b] === 0 && BG[b] === 0) { c++; pts.push(BI[b] + ',' + BK[b]); } } return { c, all, SLAB, pts: pts.join(' ') }; };
window.__state = () => ({ left, total, chunks: chunks.length, deb: deb.length, coins, hits });
// start on the map, with the first building of the latest open country standing behind it
{
  let c0 = 0; for (let c = 0; c < COUNTRIES.length; c++) if (isOpen(c, 0)) c0 = c;
  applyTheme(COUNTRIES[c0].theme);
  loadBuilding(COUNTRIES[c0].levels[0]);
}
openMap();
frame();
