import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createAudio } from './audio.js';
import { generate, generateCluster, generateWonder, WONDERS, STYLES } from './buildings.js';

/* =========================================================================
   Constants & voxel grid
   ========================================================================= */
const S = 0.5;
const GW = 128, GH = 96, OFF = 64;
const ISLAND_R = 16;
const RC = ISLAND_R / S;
const GRAV = 24;
const MAXD = 7000;
const START_MONEY = 6000;
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];
const fmt = n => '$' + Math.round(n).toLocaleString('en-US');
const roundTo = (n, s) => Math.round(n / s) * s;

const grid = new Int32Array(GW * GW * GH);
const gidx = (i, j, k) => (i + OFF) + (k + OFF) * GW + j * GW * GW;
const inGrid = (i, j, k) => i >= -OFF && i < OFF && k >= -OFF && k < OFF && j >= 0 && j < GH;
const cellI = x => Math.floor(x / S + 0.5);
const cellJ = y => Math.floor(y / S);
function solidAt(x, y, z) {
  const i = cellI(x), j = cellJ(y), k = cellI(z);
  return inGrid(i, j, k) && grid[gidx(i, j, k)] > 0;
}
const MAT_MATTE = 0, MAT_GLASS = 1, MAT_GLOW = 2, MAT_STEEL = 3;
const glow = (c, k = 2.6) => ({ c, m: MAT_GLOW, k });

/* =========================================================================
   Renderer / scene / camera
   ========================================================================= */
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#eef0ec', 110, 260);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 1000);
camera.position.set(-36, 28, 50);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 5, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enablePan = false;
controls.minDistance = 14;
controls.maxDistance = 110;
controls.maxPolarAngle = 1.48;
controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
controls.update();

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.35, 1.4));
composer.addPass(new OutputPass());

const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: {
    top: { value: new THREE.Color('#62a8e2') }, mid: { value: new THREE.Color('#a6d0ee') },
    hor: { value: new THREE.Color('#e6eff2') }, bot: { value: new THREE.Color('#fbe2c6') },
  },
  vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 top, mid, hor, bot; varying vec3 vP;
    void main(){ float h = vP.y; vec3 c;
      // the camera looks down at the island, so the blue reaches well below the horizon
      if (h > 0.1) c = mix(mid, top, smoothstep(0.1, 0.8, h));
      else if (h > -0.2) c = mix(hor, mid, smoothstep(-0.2, 0.1, h));
      else c = mix(bot, hor, smoothstep(-0.6, -0.2, h));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
});
scene.add(new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat));
const SKY_CLEAR = {}, SKY_STORM = { top: new THREE.Color('#4f6b78'), mid: new THREE.Color('#7f9aa3'), hor: new THREE.Color('#b8c7c6'), bot: new THREE.Color('#c9cfc6') };
for (const k of ['top', 'mid', 'hor', 'bot']) SKY_CLEAR[k] = skyMat.uniforms[k].value.clone();
let stormK = 0;
function skyEnv(r) {
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat));
  const pm = new THREE.PMREMGenerator(r);
  const tex = pm.fromScene(envScene, 0.02).texture;
  pm.dispose();
  return tex;
}
scene.environment = skyEnv(renderer);
scene.environmentIntensity = 0.55;

scene.add(new THREE.HemisphereLight('#c9d6ff', '#f0dcc6', 0.85));
const sun = new THREE.DirectionalLight('#ffe1b3', 3.0);
sun.position.set(18, 34, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 30, bottom: -26, near: 1, far: 100 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun);
const fill = new THREE.DirectionalLight('#9fb2ff', 0.55);
fill.position.set(-20, 12, -18);
scene.add(fill);
const flashLight = new THREE.PointLight('#ffb36b', 0, 40, 1.4);
scene.add(flashLight);
let flashLevel = 0;

const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0, ...o });
const hdr = (c, k) => new THREE.Color(c).multiplyScalar(k);

function patchBlock(mat, { heightAO = true, glowing = false } = {}) {
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying float vWY;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLoc = position;
        { vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          #endif
          wp = modelMatrix * wp; vWY = wp.y; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying float vWY;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 a = abs(vLoc) * ${(2 / S).toFixed(4)};
          vec3 e = smoothstep(0.78, 1.0, a);
          float edge = max(max(e.x * e.y, e.x * e.z), e.y * e.z);
          float ao = 1.0 - 0.32 * edge;
          ${heightAO ? 'ao *= mix(0.62, 1.0, smoothstep(0.0, 1.8, vWY));' : ''}
          diffuseColor.rgb *= ao; }`);
    if (glowing) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )\n totalEmissiveRadiance = vColor.rgb;\n#endif');
  };
  mat.customProgramCacheKey = () => `blk${heightAO}${glowing}`;
  return mat;
}
const blockGeo = new RoundedBoxGeometry(S, S, S, 1, S * 0.14);
const MATS = [
  patchBlock(new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 })),
  patchBlock(new THREE.MeshStandardMaterial({ roughness: 0.08, metalness: 0.15, envMapIntensity: 3.2 })),
  patchBlock(new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0, emissive: '#ffffff' }), { glowing: true }),
  patchBlock(new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.65, envMapIntensity: 1.8 })),
];
const terrainMat = patchBlock(new THREE.MeshStandardMaterial({ roughness: 0.9 }), { heightAO: false });

/* =========================================================================
   World (rebuilt for every contract)
   ========================================================================= */
let BI = [], BJ = [], BK = [], BC = [], BM = [], BEX = [], BOWN = [], BH = [], BPIPE = [], BPROT = [];
// BH: special material  0 none · 1 steel · 2 wood · 3 vault · 4 pipe
const HCODE = { steel: 1, wood: 2, vault: 3, pipe: 4 };
let NB = 0, alive = new Uint8Array(0), BX = new Int32Array(0), visit = new Uint32Array(0), queue = new Int32Array(0);
let staticMeshes = [], terrain = null, flowers = null;
let targetTotal = 0, targetAlive = 0, protTotal = 0, protAlive = 0;
const pipes = [];
let protectBox = null;
const tanks = [];
const staticDirty = [false, false, false, false], colorDirty = [false, false, false, false];
const staticAnims = new Map(), flashes = new Map();

function put(i, j, k, spec, ex = -1, own = 0, prot = 0) {
  if (!inGrid(i, j, k)) return false;
  const id = gidx(i, j, k);
  if (grid[id]) return false;
  const hex = typeof spec === 'string' ? spec : spec.c;
  const m = typeof spec === 'string' ? MAT_MATTE : spec.h === 'steel' ? MAT_STEEL : spec.m;
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, rand(-0.03, 0.03));
  if (spec.k) c.multiplyScalar(spec.k);
  BI.push(i); BJ.push(j); BK.push(k); BC.push(c); BM.push(m); BEX.push(ex); BOWN.push(prot ? 0 : own);
  BH.push(HCODE[spec.h] || 0); BPIPE.push(spec.pid ?? -1); BPROT.push(prot);
  grid[id] = BI.length;
  return true;
}
const free = (i, j, k) => inGrid(i, j, k) && !grid[gidx(i, j, k)];
const woodSpec = c => ({ c, m: MAT_MATTE, h: 'wood' });
function tree(x, z, hgt, rad, prot = 0, thick = 1) {
  for (let j = 0; j < hgt; j++) for (let a = 0; a < thick; a++) for (let b = 0; b < thick; b++) put(x + a, j, z + b, woodSpec('#9b6f50'), -1, 0, prot);
  const cy = Math.round(hgt + rad - 1), r = Math.ceil(rad);
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++)
    if (Math.hypot(a, b * 0.9, c) <= rad + 0.2) put(x + a, cy + b, z + c, woodSpec(pick(prot ? ['#4fae5a', '#5cbf63', '#3f9c50'] : ['#78c96e', '#8bd47a', '#68bd6a'])), -1, 0, prot);
}
function lamp(i, k) {
  for (let j = 0; j < 6; j++) put(i, j, k, '#6c7184');
  put(i, 6, k, glow('#fff0c4', 2.2));
}
function gasTank(i0, k0) {
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let j = 0; j < 4; j++) if (!free(i0 + a, j, k0 + b)) return false;
  const g = tanks.length;
  tanks.push({ p: new THREE.Vector3((i0 + 0.5) * S, 0.8, (k0 + 0.5) * S), fired: false });
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let j = 0; j < 3; j++)
    put(i0 + a, j, k0 + b, j === 1 ? ((a + b) % 2 ? '#2f2f33' : '#ffd23f') : '#e8443a', g);
  put(i0, 3, k0, glow('#ff5a3a', 1.8), g);
  return true;
}

function clearWorld() {
  grid.fill(0);
  for (const A of [BI, BJ, BK, BC, BM, BEX, BOWN, BH, BPIPE, BPROT]) A.length = 0;
  tanks.length = 0; pipes.length = 0;
  if (typeof burning !== 'undefined') burning.clear();
  if (protectBox) { scene.remove(protectBox); protectBox = null; }
  protTotal = protAlive = 0;
  for (const m of staticMeshes) { scene.remove(m); m.dispose(); }
  staticMeshes = [];
  nD = 0; debrisMesh.count = 0; hm.fill(0);
  for (const list of [hammers, bombs, meteors, balls, rockets, tornados, holes]) {
    for (const o of list) for (const key of ['rig', 'g', 'rock', 'mesh', 'warn', 'cable', 'hook']) if (o[key]) scene.remove(o[key]);
    list.length = 0;
  }
  pendingBlasts.length = 0;
  if (typeof sonar !== 'undefined' && sonar) { scene.remove(sonar.g); sonar = null; }
  for (const d of decals) { scene.remove(d); d.material.dispose(); }
  decals.length = 0;
  staticAnims.clear(); flashes.clear();
  stopLaser();
}

function buildWorld(listing) {
  clearWorld();
  const mod = listing.mod ? listing.mod.id : null;
  for (const [i, j, k, spec, part] of listing.blocks) put(i, j, k, spec, -1, 1, mod === 'protect' && listing.cluster && part === listing.protectPart ? 1 : 0);
  // mystery lots: a fat one is all glass and vaults, a hard one is full of steel
  if (listing.mystery) {
    const steelC = new THREE.Color('#8a93a6');
    for (let b = 0; b < BI.length; b++) {
      if (!BOWN[b] || BH[b] || BM[b] !== MAT_MATTE || Math.random() > 0.3) continue;
      if (listing.mystery === 'hard') { BH[b] = 1; BM[b] = MAT_STEEL; BC[b].lerp(steelC, 0.75); }
      else { BM[b] = MAT_GLASS; BC[b].set('#9fcdf2'); }
    }
  }
  placeSpecials(listing);
  const fr = listing.maxR + 3;
  if (mod === 'protect' && !listing.cluster) {
    let ok = false;
    for (let n = 0; n < 40 && !ok; n++) {
      const a = rand(0, Math.PI * 2), r = Math.min(RC - 6, fr + rand(2, 5));
      const i = Math.round(Math.cos(a) * r), k = Math.round(Math.sin(a) * r);
      let fits = true;
      for (let x = -4; x <= 5 && fits; x++) for (let z = -4; z <= 5 && fits; z++) for (let y = 0; y < 13; y++) if (!free(i + x, y, k + z)) { fits = false; break; }
      if (fits) { tree(i, k, 6, 3.6, 1, 2); ok = true; }
    }
    if (!ok) listing.mod = null;
  }
  targetTotal = targetAlive = BOWN.reduce((s, o) => s + o, 0);
  protTotal = protAlive = BPROT.reduce((s, o) => s + o, 0);
  if (protTotal) {
    const box = new THREE.Box3();
    for (let b = 0; b < BI.length; b++) if (BPROT[b]) box.expandByPoint(_v.set(BI[b] * S, BJ[b] * S + S / 2, BK[b] * S));
    box.expandByScalar(0.6);
    const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
    // protected object: a glowing ring on the ground plus a floating sign above it
    const rad = Math.hypot(size.x, size.z) / 2 + 0.4;
    protectBox = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(rad - 0.25, rad, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: hdr('#3ddc84', 1.6), transparent: true, opacity: 0.9, depthWrite: false }));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(rad - 0.25, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#3ddc84', transparent: true, opacity: 0.16, depthWrite: false }));
    ring.position.y = disc.position.y = 0.03 - (ctr.y);
    const c = document.createElement('canvas'); c.width = 256; c.height = 80;
    const x = c.getContext('2d');
    x.fillStyle = '#2fbf6e'; x.beginPath(); x.roundRect(4, 4, 248, 60, 30); x.fill();
    x.beginPath(); x.moveTo(116, 62); x.lineTo(128, 76); x.lineTo(140, 62); x.fill();
    x.fillStyle = '#fff'; x.font = '600 30px "PingFang SC","Microsoft YaHei",sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('保护对象 · 别拆', 128, 35);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sign.scale.set(4, 1.25, 1); sign.position.y = size.y / 2 + 1.4; sign.renderOrder = 9;
    protectBox.add(disc, ring, sign);
    protectBox.userData = { ring, sign, y0: sign.position.y };
    protectBox.position.copy(ctr);
    scene.add(protectBox);
  }
  // surroundings: gas tanks, lamps and trees around the building
  const tankCount = mod === 'quiet' ? 0 : save.tech.network >= 2 ? 3 + (Math.random() < 0.5 ? 1 : 0) : 2;
  let placed = 0;
  for (let n = 0; n < 24 && placed < tankCount; n++) {
    const a = rand(0, Math.PI * 2), r = Math.min(fr, RC - 5);
    if (gasTank(Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r))) placed++;
  }
  for (let n = 0; n < 3; n++) {
    const a = n / 3 * Math.PI * 2 + 0.4, r = Math.min(fr + 1, RC - 4);
    const i = Math.round(Math.cos(a) * r), k = Math.round(Math.sin(a) * r);
    if (free(i, 0, k) && free(i, 6, k)) lamp(i, k);
  }
  for (let n = 0; n < 14; n++) {
    const a = rand(0, Math.PI * 2), r = rand(Math.max(fr + 4, RC - 9), RC - 3);
    const i = Math.round(Math.cos(a) * r), k = Math.round(Math.sin(a) * r);
    let ok = true;
    for (let x = -3; x <= 3 && ok; x++) for (let z = -3; z <= 3 && ok; z++) for (let y = 0; y < 8; y++) if (!free(i + x, y, k + z)) { ok = false; break; }
    if (ok) tree(i, k, 3 + (n % 2), rand(1.6, 2.2));
  }
  NB = BI.length;
  alive = new Uint8Array(NB).fill(1);
  glints.clear();
  BX = new Int32Array(NB);
  visit = new Uint32Array(NB); queue = new Int32Array(NB);
  const counts = [0, 0, 0, 0];
  for (let b = 0; b < NB; b++) BX[b] = counts[BM[b]]++;
  staticMeshes = MATS.map((m, g) => {
    const mesh = new THREE.InstancedMesh(blockGeo, m, Math.max(1, counts[g]));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = counts[g];
    scene.add(mesh);
    return mesh;
  });
  for (let b = 0; b < NB; b++) {
    setStatic(b, 0); setStaticColor(b, BC[b]);
    staticAnims.set(b, { t: -(0.1 + BJ[b] * 0.018 + rand(0, 0.25)) });
  }
  buildTerrain(listing.maxR, listing.cluster);
}
// hidden vaults and gas pipes inside the building's floors
function placeSpecials(listing) {
  const spots = [];
  const n0 = BI.length;
  for (let b = 0; b < n0; b++) {
    if (!BOWN[b] || BJ[b] < 1 || BH[b]) continue;
    const i = BI[b], j = BJ[b] + 1, k = BK[b];
    if (!free(i, j, k) || !free(i, j + 1, k)) continue;
    let enclosed = true;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let hit = false;
      for (let s = 1; s <= 7; s++) if (inGrid(i + dx * s, j, k + dz * s) && grid[gidx(i + dx * s, j, k + dz * s)]) { hit = true; break; }
      if (!hit) { enclosed = false; break; }
    }
    if (enclosed) spots.push([i, j, k]);
  }
  for (let n = spots.length - 1; n > 0; n--) { const m = Math.floor(Math.random() * (n + 1)); [spots[n], spots[m]] = [spots[m], spots[n]]; }
  let v = 0, s = 0;
  for (; v < (listing.vaults || 0) && s < spots.length; s++) {
    const [i, j, k] = spots[s];
    if (put(i, j, k, { c: '#ffcf3a', m: MAT_GLOW, k: 1.25, h: 'vault' })) v++;
  }
  for (let p = 0; p < (listing.pipes || 0) && s < spots.length; s++) {
    const [i, j, k] = spots[s];
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      let len = 0;
      while (len < 14 && free(i + dx * len, j, k + dz * len) && inGrid(i + dx * len, j - 1, k + dz * len) && grid[gidx(i + dx * len, j - 1, k + dz * len)]) len++;
      if (len < 4) continue;
      const id = pipes.length, cells = [];
      for (let q = 0; q < len; q++) { put(i + dx * q, j, k + dz * q, { c: '#d8342c', m: MAT_MATTE, h: 'pipe', pid: id }, -1, 1); cells.push(BI.length - 1); }
      pipes.push({ cells, fired: false });
      p++;
      break;
    }
  }
}
function setStatic(b, s) {
  const mesh = staticMeshes[BM[b]], A = mesh.instanceMatrix.array, o = BX[b] * 16;
  A[o] = s; A[o + 1] = 0; A[o + 2] = 0; A[o + 3] = 0;
  A[o + 4] = 0; A[o + 5] = s; A[o + 6] = 0; A[o + 7] = 0;
  A[o + 8] = 0; A[o + 9] = 0; A[o + 10] = s; A[o + 11] = 0;
  A[o + 12] = BI[b] * S; A[o + 13] = BJ[b] * S + S / 2; A[o + 14] = BK[b] * S; A[o + 15] = 1;
  staticDirty[BM[b]] = true;
}
function setStaticColor(b, c) {
  staticMeshes[BM[b]].setColorAt(BX[b], c);
  colorDirty[BM[b]] = true;
}

/* --- voxel island --- */
const greens = ['#93d46e', '#8acb67', '#9edb79', '#86c866'];
const cliffTiles = [];
{
  const B = 1.0, layers = 16;
  const radiusAt = L => (ISLAND_R - 0.4) * (1 - Math.pow(L / layers, 1.5));
  for (let L = 0; L < layers; L++) {
    const r0 = radiusAt(L), r1 = radiusAt(L + 1), R = Math.ceil(r0);
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
      const dd = Math.hypot(a, b) + rand(-0.35, 0.35);
      if (dd > r0 || dd < r1 - 1.2) continue;
      const band = L < 2 ? ['#d99d74', '#cf946c'] : L < 6 ? ['#c08463', '#b67a5c', '#c98d6b'] : ['#9d8378', '#8f776d', '#a88d80'];
      cliffTiles.push([a * B, -1.0 - L * B, b * B, B / S, new THREE.Color(pick(band)).offsetHSL(0, 0, rand(-0.02, 0.02))]);
    }
  }
  // vines hanging off the rim
  for (let n = 0; n < 90; n++) {
    const a = rand(0, Math.PI * 2), r = ISLAND_R - rand(0.2, 0.7);
    const i = Math.round(Math.cos(a) * r / S), k = Math.round(Math.sin(a) * r / S), len = 2 + Math.floor(Math.random() * 6);
    for (let q = 0; q < len; q++) cliffTiles.push([i * S, -S * (3.5 + q), k * S, 1, new THREE.Color(pick(['#6fbf55', '#5fae4b', '#7fcf63'])).multiplyScalar(1 - q * 0.05)]);
  }
}
function buildTerrain(maxR, cluster) {
  if (terrain) { scene.remove(terrain, flowers); terrain.dispose(); flowers.dispose(); }
  const tiles = [];
  const near = (i, k, r) => {
    let best = 99;
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++)
      if (inGrid(i + a, 0, k + b) && grid[gidx(i + a, 0, k + b)] && BOWN[grid[gidx(i + a, 0, k + b)] - 1]) best = Math.min(best, Math.max(Math.abs(a), Math.abs(b)));
    return best;
  };
  const spots = [];
  const plaza = maxR + 2.5;
  for (let i = -RC; i <= RC; i++) for (let k = -RC; k <= RC; k++) {
    const d = Math.hypot(i, k);
    if (d > RC - 0.3) continue;
    let col;
    const pathAng = Math.abs(Math.atan2(k, i) - 2.2);
    const yard = cluster ? near(i, k, 3) : 99;
    if (cluster ? yard <= 2 || (d < 6 && d > 4.5) || Math.abs(i) <= 1 && d < RC - 3 || Math.abs(k) <= 1 && d < RC - 3 : d <= plaza) col = ((i * 3 + k) & 3) ? '#ece6dc' : '#e0d9cd';
    else if (cluster ? yard === 3 : d <= plaza + 1) col = '#d6cebf';
    else if (pathAng < 0.12 || (d > RC - 5 && d < RC - 3.6)) col = ((i + k) & 1) ? '#e8e1d5' : '#ddd5c8';
    else { col = pick(greens); if (Math.random() < 0.07) spots.push([i, k]); }
    const c = new THREE.Color(col).offsetHSL(0, 0, rand(-0.015, 0.015));
    if (near(i, k, 1) === 1) c.multiplyScalar(0.8);
    tiles.push([i * S, -S / 2, k * S, 1, c]);
    if (d > RC - 1.6) {
      tiles.push([i * S, -S * 1.5, k * S, 1, new THREE.Color(Math.random() < 0.65 ? pick(greens) : '#e7b48a')]);
      if (Math.random() < 0.35) tiles.push([i * S, -S * 2.5, k * S, 1, new THREE.Color(pick(greens)).multiplyScalar(0.92)]);
    }
  }
  const all = tiles.concat(cliffTiles);
  terrain = new THREE.InstancedMesh(blockGeo, terrainMat, all.length);
  const m4 = new THREE.Matrix4();
  all.forEach(([x, y, z, s, c], n) => { m4.makeScale(s, s, s).setPosition(x, y, z); terrain.setMatrixAt(n, m4); terrain.setColorAt(n, c); });
  terrain.receiveShadow = true;
  flowers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), std('#ffffff'), Math.max(1, spots.length));
  spots.forEach(([i, k], n) => {
    m4.makeTranslation(i * S + rand(-0.15, 0.15), 0.08, k * S + rand(-0.15, 0.15));
    flowers.setMatrixAt(n, m4);
    flowers.setColorAt(n, new THREE.Color(pick(['#ffffff', '#ffd35c', '#ff9cb8', '#c7b2ff'])));
  });
  scene.add(terrain, flowers);
}
const floaters = [];
{
  const m4 = new THREE.Matrix4();
  for (const [x, y, z, s] of [[-22, -5, 7, 3], [21, -7, -11, 2], [8, -10, 23, 2], [-12, -13, -20, 3], [-52, -8, -34, 5], [46, -14, 40, 4], [58, 4, -18, 3]]) {
    const g = new THREE.Group(), pieces = [];
    for (let a = -s; a <= s; a++) for (let b = -s; b <= s; b++) for (let c = -s; c <= 0; c++)
      if (Math.hypot(a, b) <= s + 0.3 - (-c) * 0.8) pieces.push([a, c, b, c === 0 ? pick(greens) : pick(['#d99d74', '#cf946c'])]);
    const im = new THREE.InstancedMesh(blockGeo, terrainMat, pieces.length);
    pieces.forEach(([a, c, b, col], n) => { m4.makeTranslation(a * S, c * S, b * S); im.setMatrixAt(n, m4); im.setColorAt(n, new THREE.Color(col)); });
    g.add(im); g.position.set(x, y, z); g.userData = { bob: rand(0, 6), y0: y };
    scene.add(g); floaters.push(g);
  }
}

/* =========================================================================
   Debris
   ========================================================================= */
const debrisMesh = new THREE.InstancedMesh(blockGeo, MATS[MAT_MATTE], MAXD);
debrisMesh.castShadow = debrisMesh.receiveShadow = true;
debrisMesh.frustumCulled = false;
debrisMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAXD * 3), 3);
debrisMesh.count = 0;
scene.add(debrisMesh);
const DM = debrisMesh.instanceMatrix.array, DC = debrisMesh.instanceColor.array;
const DCO = new Float32Array(MAXD * 3), FL = new Float32Array(MAXD);
const P = new Float32Array(MAXD * 3), V = new Float32Array(MAXD * 3), Q = new Float32Array(MAXD * 4), W = new Float32Array(MAXD * 3);
const SC = new Float32Array(MAXD), T = new Float32Array(MAXD), LIFE = new Float32Array(MAXD), FADE = new Float32Array(MAXD);
const ST = new Uint8Array(MAXD), SUP = new Int32Array(MAXD), RCOL = new Int32Array(MAXD), RA = new Float32Array(MAXD);
let nD = 0;
const hm = new Float32Array(GW * GW);
const hcol = (x, z) => {
  const i = cellI(x) + OFF, k = cellI(z) + OFF;
  return (i < 0 || i >= GW || k < 0 || k >= GW) ? -1 : i + k * GW;
};
const _q = new THREE.Quaternion();
function spawnDebris(x, y, z, vx, vy, vz, r, g, b, sc, aligned, flash = 0) {
  if (nD >= MAXD) evictDebris();
  const i = nD++;
  P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
  V[i * 3] = vx; V[i * 3 + 1] = vy; V[i * 3 + 2] = vz;
  if (aligned) { Q[i * 4] = 0; Q[i * 4 + 1] = 0; Q[i * 4 + 2] = 0; Q[i * 4 + 3] = 1; }
  else { _q.random(); Q[i * 4] = _q.x; Q[i * 4 + 1] = _q.y; Q[i * 4 + 2] = _q.z; Q[i * 4 + 3] = _q.w; }
  const ws = 2 + Math.hypot(vx, vy, vz) * 0.9;
  W[i * 3] = rand(-ws, ws); W[i * 3 + 1] = rand(-ws, ws); W[i * 3 + 2] = rand(-ws, ws);
  SC[i] = sc; T[i] = 0; LIFE[i] = rand(5, 9); FADE[i] = 1; ST[i] = 0; SUP[i] = -1; RCOL[i] = -1; RA[i] = 0;
  DCO[i * 3] = DC[i * 3] = r; DCO[i * 3 + 1] = DC[i * 3 + 1] = g; DCO[i * 3 + 2] = DC[i * 3 + 2] = b;
  FL[i] = flash;
  debrisMesh.instanceColor.needsUpdate = true;
}
function copyDebris(from, to) {
  for (const A of [P, V, W, DC, DCO]) A.copyWithin(to * 3, from * 3, from * 3 + 3);
  Q.copyWithin(to * 4, from * 4, from * 4 + 4);
  for (const A of [SC, T, LIFE, FADE, ST, SUP, RCOL, RA, FL]) A[to] = A[from];
}
function removeDebris(i) {
  if (RA[i] > 0 && RCOL[i] >= 0) hm[RCOL[i]] = Math.max(0, hm[RCOL[i]] - RA[i]);
  const last = --nD;
  if (i !== last) copyDebris(last, i);
  debrisMesh.instanceColor.needsUpdate = true;
}
function evictDebris() {
  for (let i = 0; i < nD; i++) if (ST[i] !== 0) { removeDebris(i); return; }
  removeDebris(0);
}
function wake(i) {
  if (ST[i] === 0) return;
  if (RA[i] > 0 && RCOL[i] >= 0) hm[RCOL[i]] = Math.max(0, hm[RCOL[i]] - RA[i]);
  RA[i] = 0; RCOL[i] = -1; SUP[i] = -1; ST[i] = 0; T[i] = 0; FADE[i] = 1;
}

/* =========================================================================
   Particles
   ========================================================================= */
const easeOutBack = k => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
class Sparks {
  constructor(max) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max); this.tw = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uScale: { value: 400 } },
      vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha; uniform float uScale;
        varying vec3 vC; varying float vA;
        void main(){ vC = aColor; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ vec2 p = gl_PointCoord - 0.5;
          float d = length(p); float a = smoothstep(0.5, 0.0, d);
          float star = max(0.0, 1.0 - abs(p.x * p.y) * 60.0) * smoothstep(0.5, 0.1, d);
          gl_FragColor = vec4(vC * (a + star * 0.6) * vA * 3.0, 1.0); }`,
    });
    const pts = new THREE.Points(g, this.mat);
    pts.frustumCulled = false; pts.renderOrder = 3;
    scene.add(pts);
  }
  emit(x, y, z, vx, vy, vz, color, size, life, o = {}) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.col.set([color.r, color.g, color.b], i * 3);
    this.size[i] = size; this.life[i] = this.maxLife[i] = life;
    this.drag[i] = o.drag ?? 1; this.grav[i] = o.grav ?? 0; this.tw[i] = o.twinkle ? rand(10, 30) : 0;
  }
  update(dt, time) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const l = --this.n;
        if (i !== l) {
          for (const A of [this.pos, this.vel, this.col]) A.copyWithin(i * 3, l * 3, l * 3 + 3);
          for (const A of [this.size, this.life, this.maxLife, this.drag, this.grav, this.tw]) A[i] = A[l];
        }
        continue;
      }
      const k = Math.max(0, 1 - this.drag[i] * dt), o = i * 3;
      this.vel[o] *= k; this.vel[o + 1] = this.vel[o + 1] * k - this.grav[i] * dt; this.vel[o + 2] *= k;
      this.pos[o] += this.vel[o] * dt; this.pos[o + 1] += this.vel[o + 1] * dt; this.pos[o + 2] += this.vel[o + 2] * dt;
      if (this.pos[o + 1] < 0.05 && this.grav[i] > 0 && Math.hypot(this.pos[o], this.pos[o + 2]) < ISLAND_R) {
        this.pos[o + 1] = 0.05; this.vel[o + 1] *= -0.4;
      }
      const t = this.life[i] / this.maxLife[i];
      let a = Math.min(1, t * 2.5);
      if (this.tw[i]) a *= 0.4 + 0.6 * Math.abs(Math.sin(time * this.tw[i] + i));
      this.alpha[i] = a;
      i++;
    }
    this.geo.setDrawRange(0, this.n);
    for (const a of ['position', 'aColor', 'aSize', 'aAlpha']) this.geo.attributes[a].needsUpdate = true;
  }
}
class Puffs {
  constructor(max) {
    this.max = max; this.n = 0;
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), max);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.frustumCulled = false; this.mesh.count = 0;
    scene.add(this.mesh);
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.drag = new Float32Array(max); this.rise = new Float32Array(max);
  }
  emit(x, y, z, vx, vy, vz, color, size, life, o = {}) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3);
    this.mesh.instanceColor.array.set([color.r, color.g, color.b], i * 3);
    this.size[i] = size; this.life[i] = this.maxLife[i] = life; this.drag[i] = o.drag ?? 2.2; this.rise[i] = o.rise ?? 0.6;
    this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt) {
    const A = this.mesh.instanceMatrix.array, C = this.mesh.instanceColor.array;
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const l = --this.n;
        if (i !== l) {
          for (const B of [this.p, this.v, C]) B.copyWithin(i * 3, l * 3, l * 3 + 3);
          for (const B of [this.size, this.life, this.maxLife, this.drag, this.rise]) B[i] = B[l];
        }
        this.mesh.instanceColor.needsUpdate = true;
        continue;
      }
      const o = i * 3, k = Math.max(0, 1 - this.drag[i] * dt);
      this.v[o] *= k; this.v[o + 1] = this.v[o + 1] * k + this.rise[i] * dt; this.v[o + 2] *= k;
      this.p[o] += this.v[o] * dt; this.p[o + 1] += this.v[o + 1] * dt; this.p[o + 2] += this.v[o + 2] * dt;
      const t = 1 - this.life[i] / this.maxLife[i];
      const s = this.size[i] * (t < 0.18 ? easeOutBack(t / 0.18) : 1 - Math.pow((t - 0.18) / 0.82, 2));
      const m = i * 16;
      A[m] = s; A[m + 1] = 0; A[m + 2] = 0; A[m + 3] = 0; A[m + 4] = 0; A[m + 5] = s; A[m + 6] = 0; A[m + 7] = 0;
      A[m + 8] = 0; A[m + 9] = 0; A[m + 10] = s; A[m + 11] = 0; A[m + 12] = this.p[o]; A[m + 13] = this.p[o + 1]; A[m + 14] = this.p[o + 2]; A[m + 15] = 1;
      i++;
    }
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
const sparks = new Sparks(3500);
const puffs = new Puffs(1600);
const _c = new THREE.Color(), _c2 = new THREE.Color(), WHITE = new THREE.Color(1, 1, 1);
const PUFF_COLS = ['#ffffff', '#f7f2ea', '#efeaf3', '#f3ebe1'].map(c => new THREE.Color(c));
const WARM_PUFF = ['#ffe3c4', '#ffd2b0', '#fff1dc'].map(c => new THREE.Color(c));
const GREY_PUFF = ['#d8d4d0', '#c9c6cc', '#e2ded8'].map(c => new THREE.Color(c));
const SPARK_COLS = ['#fff3b0', '#ffc35c', '#ff8a5b', '#ff6f91'].map(c => new THREE.Color(c));
const VOID_COLS = ['#c9a2ff', '#ff8fe8', '#8fd8ff', '#ffffff'].map(c => new THREE.Color(c));
const GLITTER = ['#ffffff', '#d9f3ff', '#bfe6ff'].map(c => new THREE.Color(c));
function puff(x, y, z, n, spread, size = 1, cols = PUFF_COLS) {
  for (let k = 0; k < n; k++) {
    const a = rand(0, Math.PI * 2), s = rand(0.3, 1) * spread;
    puffs.emit(x + rand(-0.3, 0.3), y + rand(0, 0.3), z + rand(-0.3, 0.3), Math.cos(a) * s, rand(0.3, 1.5), Math.sin(a) * s,
      pick(cols), rand(0.3, 0.6) * size, rand(0.7, 1.3));
  }
}

/* =========================================================================
   Effects
   ========================================================================= */
const fx = [];
const sphereGeo = new THREE.SphereGeometry(1, 24, 16);
const ringGeo = new THREE.RingGeometry(0.82, 1, 64);
const scorchTex = (() => {
  const N = 24, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d');
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = Math.hypot(x - N / 2 + 0.5, y - N / 2 + 0.5) / (N / 2) + rand(-0.12, 0.12);
    if (d > 1) continue;
    g.fillStyle = `rgba(${d < 0.4 ? '52,38,34' : '74,56,46'},${d < 0.55 ? 0.78 : d < 0.8 ? 0.5 : 0.25})`;
    g.fillRect(x, y, 1, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();
const decals = [];
const decalGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
function scorch(x, z, r) {
  if (x * x + z * z > (ISLAND_R - 0.5) ** 2) return;
  const m = new THREE.Mesh(decalGeo, new THREE.MeshStandardMaterial({ map: scorchTex, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.position.set(x, 0.012, z); m.rotation.y = rand(0, Math.PI * 2); m.receiveShadow = true;
  m.scale.setScalar(0.01); m.userData = { r, t: 0 };
  scene.add(m); decals.push(m);
  if (decals.length > 14) { const o = decals.shift(); scene.remove(o); o.material.dispose(); }
}
function explosionFx(p, r, big) {
  const fb = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: hdr('#fff4c8', 4), transparent: true, depthWrite: false, fog: false }));
  const fb2 = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: hdr('#ff9a52', 2.2), transparent: true, depthWrite: false, opacity: 0.7, fog: false }));
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  fb.position.copy(p); fb2.position.copy(p);
  ring.position.set(p.x, Math.max(0.06, p.y - r * 0.3), p.z); ring.rotation.x = -Math.PI / 2;
  scene.add(fb, fb2, ring);
  const dur = big ? 0.75 : 0.5;
  let t = 0;
  const c0 = hdr('#fff4c8', 4), c1 = hdr('#ff8a3d', 1.5);
  fx.push(dt => {
    t += dt;
    const k = Math.min(1, t / dur), e = 1 - Math.pow(1 - Math.min(1, t / 0.16), 3);
    fb.scale.setScalar(r * (0.25 + 0.6 * e));
    fb2.scale.setScalar(r * (0.35 + 0.85 * e + k * 0.2));
    fb.material.opacity = Math.max(0, 1 - k * 1.6);
    fb2.material.opacity = 0.75 * Math.max(0, 1 - k * 1.2);
    fb.material.color.lerpColors(c0, c1, k);
    ring.scale.setScalar(r * (0.4 + 2.4 * (1 - Math.pow(1 - k, 2))));
    ring.material.opacity = 0.9 * (1 - k);
    if (k >= 1) { scene.remove(fb, fb2, ring); fb.material.dispose(); fb2.material.dispose(); ring.material.dispose(); return false; }
    return true;
  });
  flashLight.position.set(p.x, p.y + 1, p.z);
  flashLevel = Math.max(flashLevel, big ? 90 : 45);
  const ns = Math.round(r * (big ? 40 : 28));
  for (let k = 0; k < ns; k++) {
    _v.randomDirection(); const sp = rand(r * 2.5, r * 6.5);
    sparks.emit(p.x, p.y, p.z, _v.x * sp, Math.abs(_v.y) * sp + 2, _v.z * sp, pick(SPARK_COLS), rand(0.25, 0.55), rand(0.5, 1.1), { drag: 1.4, grav: 14 });
  }
  const nd = Math.round(r * (big ? 9 : 7));
  for (let k = 0; k < nd; k++) {
    _v.randomDirection(); _v.y = Math.abs(_v.y) * 0.7;
    puffs.emit(p.x + _v.x * r * 0.4, p.y + _v.y * r * 0.4, p.z + _v.z * r * 0.4, _v.x * r * 1.5, _v.y * r * 1.1 + 0.8, _v.z * r * 1.5,
      pick(k % 3 ? PUFF_COLS : WARM_PUFF), rand(0.45, 0.8) * (0.5 + r * 0.25), rand(1.0, 1.8), { drag: 2.4, rise: 0.8 });
  }
  if (p.y < r * 0.6) scorch(p.x, p.z, r * (big ? 1.1 : 0.9));
}

/* =========================================================================
   Destruction core (with payouts)
   ========================================================================= */
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const lastImpact = new THREE.Vector3();
let collapseDirty = false, collapseCd = 0;
let combo = 0, comboT = 0, comboMoney = 0;
const HOT = new THREE.Color('#ffb070');
const pendingBlasts = [];
let glassBroken = 0, lastGlass = 0, steelHit = 0;

/* ---- fire: wood burns, spreads to touching wood, and pays when it falls ---- */
const burning = new Map();
const FLAME = ['#ffe07a', '#ffa13d', '#ff6a3a'].map(c => new THREE.Color(c));
const CHAR = new THREE.Color('#3a2018');
function ignite(b) { if (alive[b] && BH[b] === 2 && !burning.has(b) && burning.size < 700) burning.set(b, { t: rand(1.4, 2.4) }); }
let fireAcc = 0, crackleT = 0;
function updateFire(dt) {
  if (!burning.size) return;
  fireAcc += dt; crackleT -= dt;
  const spread = fireAcc > 0.22;
  if (spread) fireAcc = 0;
  let n = 0;
  for (const [b, f] of burning) {
    if (!alive[b]) { burning.delete(b); continue; }
    f.t -= dt;
    const x = BI[b] * S, y = BJ[b] * S + S / 2, z = BK[b] * S;
    if (n++ < 260 && Math.random() < 0.3) sparks.emit(x + rand(-0.2, 0.2), y + 0.2, z + rand(-0.2, 0.2), rand(-0.4, 0.4), rand(1.5, 3), rand(-0.4, 0.4), pick(FLAME), rand(0.45, 0.8), rand(0.35, 0.6), { grav: -2, drag: 1 });
    if (n < 40 && Math.random() < 0.03) puffs.emit(x, y + 0.4, z, rand(-0.3, 0.3), rand(1, 2), rand(-0.3, 0.3), pick(GREY_PUFF), rand(0.3, 0.5), rand(1, 1.6), { rise: 1.2 });
    setStaticColor(b, _c2.copy(BC[b]).lerp(CHAR, Math.min(0.85, 0.3 + (1 - f.t / 2.4) * 0.6)));
    if (spread) for (const [a, c, e] of NBR6) {
      const i = BI[b] + a, j = BJ[b] + c, k = BK[b] + e;
      if (!inGrid(i, j, k)) continue;
      const id = grid[gidx(i, j, k)];
      if (id && BH[id - 1] === 2 && Math.random() < (c === 1 ? 0.6 : 0.35)) ignite(id - 1);
    }
    if (f.t <= 0) { burning.delete(b); lastImpact.set(x, y - 2, z); destroyBlock(b, rand(-1, 1), rand(0.5, 2), rand(-1, 1), true, 0); collapseDirty = true; }
  }
  if (crackleT <= 0) { crackleT = 0.18; sfx.crackle(Math.min(1, burning.size / 120)); }
}
const NBR6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

function destroyBlock(b, vx, vy, vz, hot, shard = 0, flash = 0) {
  alive[b] = 0; combo++; comboT = 1.1;
  grid[gidx(BI[b], BJ[b], BK[b])] = 0;
  setStatic(b, 0);
  staticAnims.delete(b);
  if (flashes.delete(b)) setStaticColor(b, BC[b]);
  if (BOWN[b]) { targetAlive--; earn(game.v || 0); }
  if (BPROT[b]) protAlive--;
  burning.delete(b);
  if (BH[b] === 3) vaultPrize(b);
  if (BH[b] === 4 && BPIPE[b] >= 0 && !pipes[BPIPE[b]].fired) {
    const pp = pipes[BPIPE[b]]; pp.fired = true;
    pp.cells.forEach((cb, q) => pendingBlasts.push({ p: new THREE.Vector3(BI[cb] * S, BJ[cb] * S + S / 2, BK[cb] * S), t: 0.08 + q * 0.05, r: 1.5, pow: 7 }));
  }
  const x = BI[b] * S, y = BJ[b] * S + S / 2, z = BK[b] * S;
  _c.copy(BC[b]); _c.r = Math.min(1, _c.r); _c.g = Math.min(1, _c.g); _c.b = Math.min(1, _c.b);
  if (hot) _c.lerp(HOT, 0.55);
  if (BM[b] === MAT_GLASS) {
    glassBroken++;
    for (let s = 0; s < 3; s++) sparks.emit(x, y, z, vx * 0.6 + rand(-2, 2), vy * 0.6 + rand(0, 3), vz * 0.6 + rand(-2, 2), pick(GLITTER), rand(0.12, 0.22), rand(0.6, 1.2), { grav: 7, drag: 1.2, twinkle: true });
    for (let s = 0; s < 2; s++) spawnDebris(x + rand(-0.12, 0.12), y + rand(-0.12, 0.12), z + rand(-0.12, 0.12),
      vx + rand(-1.5, 1.5), vy + rand(0, 2), vz + rand(-1.5, 1.5), _c.r, _c.g, _c.b, rand(0.3, 0.45), false, flash);
  } else {
    spawnDebris(x, y, z, vx, vy, vz, _c.r, _c.g, _c.b, rand(0.88, 0.98), true, flash);
    for (let s = 0; s < shard; s++) {
      if (Math.random() < 0.5) spawnDebris(x + rand(-0.15, 0.15), y + rand(-0.15, 0.15), z + rand(-0.15, 0.15),
        vx * 1.3 + rand(-2, 2), vy * 1.2 + rand(0, 3), vz * 1.3 + rand(-2, 2), _c.r, _c.g, _c.b, rand(0.35, 0.55), false, flash);
    }
  }
  const ex = BEX[b];
  if (ex >= 0 && !tanks[ex].fired) { tanks[ex].fired = true; pendingBlasts.push({ p: tanks[ex].p.clone(), t: 0.14, r: 3.0, pow: 12, big: true, fire: true }); }
}
function blast(c, radius, power, o = {}) {
  const ci = cellI(c.x), cj = cellJ(c.y), ck = cellI(c.z);
  const glassR = o.glassR || radius * 1.5, flashR = radius + 1.1, sy = o.sy || 1, fireR = radius * 1.4;
  const R = Math.ceil(Math.max(glassR, flashR, o.fire ? fireR : 0) / S) + 1;
  let count = 0;
  for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) for (let dk = -R; dk <= R; dk++) {
    const i = ci + di, j = cj + dj, k = ck + dk;
    if (!inGrid(i, j, k)) continue;
    const id = grid[gidx(i, j, k)];
    if (!id) continue;
    const b = id - 1;
    const dx = i * S - c.x, dy = j * S + S / 2 - c.y, dz = k * S - c.z;
    const d = Math.hypot(dx, dy / sy, dz);
    const lim = BM[b] === MAT_GLASS && !o.precise ? glassR : radius * (o.precise ? 1 : rand(0.8, 1.12));
    if (o.fire && BH[b] === 2 && d < fireR) ignite(b);
    if (d > lim) { if (o.flash !== false && d < flashR) flashes.set(b, 0.16); continue; }
    if (BH[b] === 1 && !o.pierce) { flashes.set(b, 0.2); steelHit++; continue; }
    const f = Math.max(0, 1 - d / radius);
    let nx, ny, nz;
    if (d < 0.01) { _v.randomDirection(); nx = _v.x; ny = Math.abs(_v.y); nz = _v.z; } else { nx = dx / d; ny = dy / d; nz = dz / d; }
    const sp = power * (0.35 + 0.65 * f) * rand(0.7, 1.25);
    const bx = o.bias ? o.bias.x : 0, by = o.bias ? o.bias.y : 0, bz = o.bias ? o.bias.z : 0;
    destroyBlock(b, nx * sp + bx, ny * sp + by + power * 0.3 * rand(0, 1) * f, nz * sp + bz, o.hot, o.shards ?? 1, o.flash === false ? 0 : 0.14);
    count++;
  }
  const R2 = radius * 1.9;
  for (let i = 0; i < nD; i++) {
    const dx = P[i * 3] - c.x, dy = P[i * 3 + 1] - c.y, dz = P[i * 3 + 2] - c.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > R2 || d < 0.001) continue;
    const f = 1 - d / R2;
    wake(i);
    V[i * 3] += dx / d * power * 0.8 * f; V[i * 3 + 1] += (Math.max(0, dy / d) + 0.5) * power * 0.6 * f; V[i * 3 + 2] += dz / d * power * 0.8 * f;
  }
  for (const bm of bombs) if (bm.state !== 'boom' && bm.pos.distanceTo(c) < radius * 1.25) bm.fuse = Math.min(bm.fuse, bm.t + 0.08);
  lastImpact.copy(c);
  collapseDirty = true;
  return count;
}
function collapseCheck() {
  if (!NB) return;
  const stamp = (visit.stamp = (visit.stamp || 0) + 1);
  let qh = 0, qt = 0;
  for (let b = 0; b < NB; b++) if (alive[b] && BJ[b] === 0) { visit[b] = stamp; queue[qt++] = b; }
  while (qh < qt) {
    const b = queue[qh++];
    for (let n = 0; n < 6; n++) {
      const i = BI[b] + (n === 0 ? 1 : n === 1 ? -1 : 0), j = BJ[b] + (n === 2 ? 1 : n === 3 ? -1 : 0), k = BK[b] + (n === 4 ? 1 : n === 5 ? -1 : 0);
      if (!inGrid(i, j, k)) continue;
      const id = grid[gidx(i, j, k)];
      if (id && visit[id - 1] !== stamp) { visit[id - 1] = stamp; queue[qt++] = id - 1; }
    }
  }
  const fall = [];
  let minJ = 1e9;
  for (let b = 0; b < NB; b++) if (alive[b] && visit[b] !== stamp) { fall.push(b); if (BJ[b] < minJ) minJ = BJ[b]; }
  if (!fall.length) return;
  let cx = 0, cz = 0;
  for (const b of fall) { cx += BI[b] * S; cz += BK[b] * S; }
  cx /= fall.length; cz /= fall.length;
  let dx = cx - lastImpact.x, dz = cz - lastImpact.z;
  const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
  const lean = rand(0.25, 0.45) * (save.news && save.news.type === 'typhoon' ? 1.8 : 1), n0 = nD;
  for (const b of fall) {
    const h = (BJ[b] - minJ) * S;
    destroyBlock(b, dx * h * lean + rand(-0.3, 0.3), rand(-0.6, 0.2), dz * h * lean + rand(-0.3, 0.3), false, 0);
  }
  for (let i = Math.min(n0, nD); i < nD; i++) { W[i * 3] *= 0.25; W[i * 3 + 1] *= 0.25; W[i * 3 + 2] *= 0.25; }
  const paid = fall.filter(b => BOWN[b]).length;
  if (game.mode === 'play' && paid >= 40) flyCoins(_v.set(cx, (minJ + 4) * S, cz), paid * game.v);
  sfx.crumble(fall.length);
  shake(Math.min(0.5, 0.08 + fall.length / 900));
}

/* =========================================================================
   Debris physics
   ========================================================================= */
let impactCd = 0;
function updateDebris(dt) {
  let landDust = 10, colorChanged = false, landN = 0, lx = 0, lz = 0;
  impactCd -= dt;
  for (let i = 0; i < nD; i++) {
    const s = ST[i], h = SC[i] * S * 0.5;
    if (s === 1) {
      if (SUP[i] >= 0 && grid[SUP[i]] === 0) { wake(i); continue; }
      LIFE[i] -= dt;
      if (LIFE[i] <= 0) ST[i] = 2;
      continue;
    }
    if (s === 2) {
      FADE[i] -= dt * 1.6;
      if (FADE[i] <= 0) { removeDebris(i); i--; }
      continue;
    }
    const o = i * 3;
    let vx = V[o], vy = V[o + 1] - GRAV * dt, vz = V[o + 2];
    const drag = 1 - 0.12 * dt;
    vx *= drag; vz *= drag;
    let x = P[o], y = P[o + 1], z = P[o + 2];
    let nx = x + vx * dt;
    if (solidAt(nx, y, z)) { vx *= -0.3; nx = x; }
    let nz = z + vz * dt;
    if (solidAt(nx, y, nz)) { vz *= -0.3; nz = z; }
    x = nx; z = nz;
    let ny = y + vy * dt;
    const col = hcol(x, z);
    let floor = x * x + z * z < ISLAND_R * ISLAND_R && col >= 0 ? hm[col] : -1e9;
    let sup = -1;
    if (vy <= 0 && solidAt(x, ny - h, z)) {
      const j = cellJ(ny - h), top = (j + 1) * S;
      if (top > floor && top <= y - h + 0.3) { floor = top; sup = gidx(cellI(x), j, cellI(z)); }
    }
    let grounded = false;
    if (ny - h < floor) {
      ny = floor + h;
      if (vy < -3.2) {
        if (vy < -6) { landN++; lx += x; lz += z; }
        if (vy < -7 && landDust > 0 && Math.random() < 0.3) { landDust--; puff(x, floor, z, 2, 1.4, 0.8); }
        vy = -vy * rand(0.18, 0.34);
        vx *= 0.62; vz *= 0.62;
        W[o] = W[o] * 0.5 + rand(-3, 3); W[o + 1] *= 0.5; W[o + 2] = W[o + 2] * 0.5 + rand(-3, 3);
      } else {
        vy = 0;
        const fr = Math.max(0, 1 - 7 * dt);
        vx *= fr; vz *= fr; W[o] *= fr; W[o + 1] *= fr; W[o + 2] *= fr;
        grounded = true;
      }
    }
    P[o] = x; P[o + 1] = ny; P[o + 2] = z;
    V[o] = vx; V[o + 1] = vy; V[o + 2] = vz;
    const wx = W[o], wy = W[o + 1], wz = W[o + 2], wl = Math.hypot(wx, wy, wz);
    if (wl > 1e-3) {
      const a = wl * dt * 0.5, sn = Math.sin(a) / wl;
      const dx = wx * sn, dy = wy * sn, dz = wz * sn, dw = Math.cos(a);
      const q = i * 4, qx = Q[q], qy = Q[q + 1], qz = Q[q + 2], qw = Q[q + 3];
      const rx = dw * qx + dx * qw + dy * qz - dz * qy;
      const ry = dw * qy - dx * qz + dy * qw + dz * qx;
      const rz = dw * qz + dx * qy - dy * qx + dz * qw;
      const rw = dw * qw - dx * qx - dy * qy - dz * qz;
      const ql = 1 / Math.hypot(rx, ry, rz, rw);
      Q[q] = rx * ql; Q[q + 1] = ry * ql; Q[q + 2] = rz * ql; Q[q + 3] = rw * ql;
    }
    if (grounded && vx * vx + vz * vz < 0.2) {
      T[i] += dt;
      if (T[i] > 0.18) {
        ST[i] = 1; V[o] = V[o + 1] = V[o + 2] = 0; W[o] = W[o + 1] = W[o + 2] = 0;
        if (sup >= 0) SUP[i] = sup;
        else if (col >= 0) { const add = SC[i] * S * 0.5; hm[col] += add; RCOL[i] = col; RA[i] = add; }
      }
    } else T[i] = 0;
    if (ny < -45) { removeDebris(i); i--; }
  }
  for (let i = 0; i < nD; i++) {
    if (FL[i] > 0) {
      FL[i] = Math.max(0, FL[i] - dt);
      const f = FL[i] / 0.14;
      for (let c = 0; c < 3; c++) DC[i * 3 + c] = DCO[i * 3 + c] + (1 - DCO[i * 3 + c]) * f;
      colorChanged = true;
    }
    const q = i * 4, x = Q[q], y = Q[q + 1], z = Q[q + 2], w = Q[q + 3];
    const s = SC[i] * (ST[i] === 2 ? Math.max(0, FADE[i]) : 1);
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    const m = i * 16;
    DM[m] = (1 - (yy + zz)) * s; DM[m + 1] = (xy + wz) * s; DM[m + 2] = (xz - wy) * s; DM[m + 3] = 0;
    DM[m + 4] = (xy - wz) * s; DM[m + 5] = (1 - (xx + zz)) * s; DM[m + 6] = (yz + wx) * s; DM[m + 7] = 0;
    DM[m + 8] = (xz + wy) * s; DM[m + 9] = (yz - wx) * s; DM[m + 10] = (1 - (xx + yy)) * s; DM[m + 11] = 0;
    DM[m + 12] = P[i * 3]; DM[m + 13] = P[i * 3 + 1]; DM[m + 14] = P[i * 3 + 2]; DM[m + 15] = 1;
  }
  if (landN >= 18 && impactCd <= 0) {
    // a big chunk hits the ground: short jolt and a ring of white block dust
    impactCd = 0.3;
    shake(0.18);
    lx /= landN; lz /= landN;
    for (let n = 0; n < 14; n++) {
      const a = n / 14 * Math.PI * 2;
      puffs.emit(lx + Math.cos(a) * 1.5, 0.3, lz + Math.sin(a) * 1.5, Math.cos(a) * 5, rand(0.5, 1.5), Math.sin(a) * 5, pick(PUFF_COLS), rand(0.5, 0.8), rand(0.8, 1.2), { drag: 3, rise: 0.4 });
    }
  }
  if (colorChanged) debrisMesh.instanceColor.needsUpdate = true;
  debrisMesh.count = nD;
  debrisMesh.instanceMatrix.needsUpdate = true;
}

/* =========================================================================
   Raycast
   ========================================================================= */
function raycast(ray) {
  const o = ray.origin, d = ray.direction;
  let best = null;
  if (d.y < 0) {
    const t = -o.y / d.y, x = o.x + d.x * t, z = o.z + d.z * t;
    if (x * x + z * z < ISLAND_R * ISLAND_R) best = { dist: t, point: new THREE.Vector3(x, 0, z), normal: new THREE.Vector3(0, 1, 0), ground: true };
  }
  const ox = o.x / S + 0.5 + OFF, oy = o.y / S, oz = o.z / S + 0.5 + OFF;
  let tmin = 0, tmax = 1e9;
  const org = [ox, oy, oz], dir = [d.x, d.y, d.z], hi = [GW, GH, GW];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(dir[a]) < 1e-9) { if (org[a] < 0 || org[a] > hi[a]) return best; continue; }
    let t1 = (0 - org[a]) / dir[a], t2 = (hi[a] - org[a]) / dir[a];
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  }
  if (tmin > tmax) return best;
  let t = tmin + 1e-5;
  let ix = Math.floor(ox + d.x * t), iy = Math.floor(oy + d.y * t), iz = Math.floor(oz + d.z * t);
  const sx = Math.sign(d.x), sy = Math.sign(d.y), sz = Math.sign(d.z);
  const tdx = Math.abs(1 / d.x), tdy = Math.abs(1 / d.y), tdz = Math.abs(1 / d.z);
  const px = ox + d.x * t, py = oy + d.y * t, pz = oz + d.z * t;
  let tx = t + (sx > 0 ? ix + 1 - px : px - ix) * tdx;
  let ty = t + (sy > 0 ? iy + 1 - py : py - iy) * tdy;
  let tz = t + (sz > 0 ? iz + 1 - pz : pz - iz) * tdz;
  let axis = -1;
  for (let n = 0; n < 600 && t <= tmax; n++) {
    if (ix >= 0 && ix < GW && iy >= 0 && iy < GH && iz >= 0 && iz < GW) {
      const id = grid[ix + iz * GW + iy * GW * GW];
      if (id) {
        const dist = t * S;
        if (best && best.dist < dist) return best;
        const normal = new THREE.Vector3();
        if (axis === 0) normal.x = -sx; else if (axis === 1) normal.y = -sy; else if (axis === 2) normal.z = -sz; else normal.y = 1;
        return { dist, point: o.clone().addScaledVector(d, dist), normal, block: id - 1 };
      }
    }
    if (tx < ty && tx < tz) { t = tx; tx += tdx; ix += sx; axis = 0; }
    else if (ty < tz) { t = ty; ty += tdy; iy += sy; axis = 1; }
    else { t = tz; tz += tdz; iz += sz; axis = 2; }
  }
  return best;
}

/* =========================================================================
   Tool models
   ========================================================================= */
const woodMat = std('#c98a55'), steelMat = std('#8890b3', { roughness: 0.35, metalness: 0.35 }), bandMat = std('#ff6a5c');
const handleGeo = new THREE.CylinderGeometry(0.11, 0.14, 1, 12).rotateX(Math.PI / 2).translate(0, 0, 0.5);
const headGeo = new RoundedBoxGeometry(0.95, 1.7, 0.95, 2, 0.16);
const bandGeo = new RoundedBoxGeometry(1.02, 0.22, 1.02, 1, 0.08);
function makeHammer(L) {
  const g = new THREE.Group();
  const handle = new THREE.Mesh(handleGeo, woodMat); handle.scale.z = L + 0.1; handle.castShadow = true;
  const head = new THREE.Group(); head.position.z = L;
  const h1 = new THREE.Mesh(headGeo, steelMat); h1.castShadow = true;
  const b1 = new THREE.Mesh(bandGeo, bandMat); b1.position.y = 0.48;
  const b2 = new THREE.Mesh(bandGeo, bandMat); b2.position.y = -0.48;
  head.add(h1, b1, b2); g.add(handle, head);
  return g;
}
const glowMat = new THREE.MeshBasicMaterial({ color: hdr('#ffd45c', 4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
function makeBomb() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.46, 28, 18), std('#d9433a', { roughness: 0.3, metalness: 0.05, emissive: '#ffd34d', emissiveIntensity: 0 }));
  body.castShadow = true;
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.06, 8, 32), std('#2f2f33', { roughness: 0.5 })); band.rotation.x = Math.PI / 2;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.2, 12), std('#2f2f33', { roughness: 0.4, metalness: 0.3 })); cap.position.y = 0.45;
  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.42, 6), new THREE.MeshBasicMaterial({ color: hdr('#ff9a3d', 1.6) })); fuse.position.set(0.08, 0.68, 0); fuse.rotation.z = -0.35;
  const spark = new THREE.Mesh(sphereGeo, glowMat); spark.position.set(0.16, 0.9, 0); spark.scale.setScalar(0.17);
  g.add(body, band, cap, fuse, spark);
  return { g, body, spark };
}
const ballMat = std('#3d4152', { roughness: 0.35, metalness: 0.55 });
function makeBall() {
  const g = new THREE.Group();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1.1, 32, 20), ballMat); ball.castShadow = true;
  const band = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.09, 8, 40), std('#ffc94a', { roughness: 0.4, metalness: 0.4 }));
  band.rotation.x = Math.PI / 2;
  const lug = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.08, 8, 16), steelMat); lug.position.y = 1.2;
  g.add(ball, band, lug);
  return g;
}
const rocketBody = std('#f7f4ee', { roughness: 0.5 }), rocketRed = std('#e8443a', { roughness: 0.5 });
function makeRocket() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.9, 12), rocketBody);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.38, 12), rocketRed); nose.position.y = 0.64;
  g.add(body, nose);
  for (let n = 0; n < 3; n++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.22), rocketRed);
    const a = n / 3 * Math.PI * 2;
    fin.position.set(Math.cos(a) * 0.2, -0.36, Math.sin(a) * 0.2); fin.rotation.y = -a;
    g.add(fin);
  }
  const flame = new THREE.Mesh(sphereGeo, glowMat); flame.scale.set(0.16, 0.3, 0.16); flame.position.y = -0.6;
  g.add(flame);
  return g;
}
const torusGeo = new THREE.TorusGeometry(1, 0.17, 8, 36);
const windMat = new THREE.MeshStandardMaterial({ color: '#f4f7fa', roughness: 1, transparent: true, opacity: 0.6, emissive: '#cfe3ee', emissiveIntensity: 0.25, depthWrite: false });
function makeTornado() {
  const g = new THREE.Group(), rings = [];
  for (let i = 0; i < 15; i++) {
    const r = new THREE.Mesh(torusGeo, windMat);
    const s = 0.45 + i * 0.24;
    r.scale.set(s, s, 1 + i * 0.05); r.rotation.x = Math.PI / 2; r.position.y = i * 1.05;
    g.add(r); rings.push(r);
  }
  return { g, rings };
}
function makeHole() {
  const g = new THREE.Group();
  const core = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: '#000000' })); core.scale.setScalar(1.15);
  const halo = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: hdr('#9b6bff', 1.4), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(1.7);
  const disk = new THREE.Group();
  const d1 = new THREE.Mesh(new THREE.RingGeometry(1.35, 2.5, 64), new THREE.MeshBasicMaterial({ color: hdr('#ffb35c', 2.4), transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  const d2 = new THREE.Mesh(new THREE.RingGeometry(2.5, 3.8, 64), new THREE.MeshBasicMaterial({ color: hdr('#b66bff', 1.6), transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  disk.add(d1, d2); disk.rotation.x = -1.25;
  g.add(halo, disk, core);
  return { g, disk };
}
const rockGeo = new THREE.IcosahedronGeometry(1.1, 1);
{
  const p = rockGeo.attributes.position, v = new THREE.Vector3();
  for (let n = 0; n < p.count; n++) { v.fromBufferAttribute(p, n); v.multiplyScalar(1 + Math.sin(v.x * 5.1 + v.y * 3.7) * 0.12); p.setXYZ(n, v.x, v.y, v.z); }
  rockGeo.computeVertexNormals();
}
const makeRock = () => new THREE.Mesh(rockGeo, std('#8b5e4a', { flatShading: true, emissive: '#ff5a1f', emissiveIntensity: 0.7 }));
function makeUfo() {
  const ufo = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.SphereGeometry(1.7, 40, 16), std('#e3e6f3', { roughness: 0.3, metalness: 0.4 }));
  disc.scale.y = 0.3; disc.castShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.1, 10, 48), std('#2bb3a3', { roughness: 0.4 })); rim.rotation.x = Math.PI / 2;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.85, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#9ff2ff', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.8, envMapIntensity: 2 }));
  dome.position.y = 0.25;
  const pilot = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), std('#8be27a')); pilot.position.y = 0.45;
  const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.22, 0.3, 16), new THREE.MeshBasicMaterial({ color: hdr('#ff8fe8', 2.5) })); emitter.position.y = -0.5;
  ufo.add(disc, rim, dome, pilot, emitter);
  ufo.userData.lights = [];
  for (let n = 0; n < 10; n++) {
    const a = n / 10 * Math.PI * 2;
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ color: hdr(n % 2 ? '#ffcf4a' : '#ff6f91', 2.5) }));
    l.position.set(Math.cos(a) * 1.45, -0.12, Math.sin(a) * 1.45);
    ufo.add(l); ufo.userData.lights.push(l);
  }
  return ufo;
}

/* =========================================================================
   Tools (cost money per use; laser per second)
   ========================================================================= */
const TOOLS = {
  hammer: { name: '锤子', cost: 5, color: '#ff8a5b', dark: '#d9653a', radius: 1.15 },
  bomb: { name: '炸弹', cost: 60, color: '#6c7bff', dark: '#4a57d6', radius: 2.7 },
  ball: { name: '铁球', cost: 90, color: '#5f6b8a', dark: '#424c66', radius: 1.4 },
  laser: { name: '激光', cost: 40, perSec: true, color: '#e64fd0', dark: '#b532a0', radius: 0.6 },
  rocket: { name: '火箭雨', cost: 180, color: '#e8443a', dark: '#b8281f', radius: 3.0 },
  meteor: { name: '陨石', cost: 350, color: '#ffa51f', dark: '#d9800a', radius: 4.3 },
  tornado: { name: '龙卷风', cost: 600, color: '#3fb3a6', dark: '#24877c', radius: 2.2 },
  hole: { name: '黑洞', cost: 1200, color: '#7a4fe0', dark: '#5733b0', radius: 4.8 },
  orbital: { name: '轨道炮', cost: 0, color: '#3aa7e0', dark: '#1f7cb0', radius: 2.4 },
};
const ORDER = ['hammer', 'bomb', 'ball', 'laser', 'rocket', 'meteor', 'tornado', 'hole'];
let tool = 'hammer';
const sfx = createAudio();

const marker = new THREE.Group();
const markerRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
const markerFill = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
marker.add(markerFill, markerRing);
scene.add(marker);
const aimColumn = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 60, 32, 1, true).translate(0, 30, 0), new THREE.MeshBasicMaterial({ color: '#8fdcff', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
aimColumn.visible = false;
scene.add(aimColumn);

// --- hammer ---
const hammers = [];
function useHammer(hit) {
  const toward = _v.copy(camera.position).sub(hit.point); toward.y = 0; toward.normalize();
  const target = hit.point.clone().addScaledVector(hit.normal, 0.5);
  const grip = target.clone().addScaledVector(toward, 3.4); grip.y += 0.5;
  const rig = new THREE.Group(); rig.position.copy(grip); rig.lookAt(target);
  const swing = new THREE.Group(); rig.add(swing);
  swing.add(makeHammer(grip.distanceTo(target)));
  rig.scale.setScalar(0.01);
  scene.add(rig);
  hammers.push({ rig, swing, hit, t: 0, done: false });
}
function updateHammers(dt) {
  for (let n = hammers.length - 1; n >= 0; n--) {
    const h = hammers[n];
    h.t += dt;
    const t = h.t;
    let ang, sc = 1;
    if (t < 0.13) { const k = t / 0.13; ang = -0.7 - 1.4 * (1 - (1 - k) * (1 - k)); sc = 0.3 + 0.7 * k; }
    else if (t < 0.24) { const k = (t - 0.13) / 0.11; ang = -2.1 * (1 - k * k); }
    else if (t < 0.4) { const k = (t - 0.24) / 0.16; ang = -0.35 * Math.sin(k * Math.PI); }
    else { const k = Math.min(1, (t - 0.4) / 0.22); ang = -0.6 * k; sc = 1 - k * k; }
    h.swing.rotation.x = ang;
    h.rig.scale.setScalar(Math.max(0.001, sc));
    if (!h.done && t >= 0.24) {
      h.done = true;
      const n2 = h.hit.normal, p = h.hit.point;
      const L3 = lvl('hammer') >= 2;
      const cnt = blast(p.clone().addScaledVector(n2, -0.25), toolR('hammer'), 7, { bias: _v2.copy(n2).multiplyScalar(-2.5).setY(1.5), shards: 2, pierce: L3, glassR: L3 ? 4.5 : 0 });
      if (L3) { const rg = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#bfe6ff', transparent: true, depthWrite: false, side: THREE.DoubleSide })); rg.position.copy(p); rg.quaternion.setFromUnitVectors(_v.set(0, 0, 1), n2); scene.add(rg); let tt = 0; fx.push(dt => { tt += dt; rg.scale.setScalar(0.5 + tt * 14); rg.material.opacity = 1 - tt / 0.3; if (tt > 0.3) { scene.remove(rg); rg.material.dispose(); return false; } return true; }); }
      puff(p.x, p.y, p.z, 4 + Math.min(6, cnt >> 1), 2.2, 1);
      for (let k = 0; k < 10; k++) { _v.randomDirection(); sparks.emit(p.x, p.y, p.z, _v.x * 5, Math.abs(_v.y) * 5 + 2, _v.z * 5, pick(SPARK_COLS), rand(0.2, 0.35), rand(0.3, 0.6), { drag: 2, grav: 12 }); }
      shake(0.32); sfx.thud();
      if (cnt) sfx.crumble(cnt);
    }
    if (t > 0.62) { scene.remove(h.rig); hammers.splice(n, 1); }
  }
}

// --- bomb ---
const bombs = [];
function floorBelow(x, y, z) {
  const i = cellI(x), k = cellI(z);
  for (let j = Math.min(GH - 1, cellJ(y)); j >= 0; j--) if (inGrid(i, j, k) && grid[gidx(i, j, k)]) return (j + 1) * S;
  return x * x + z * z < ISLAND_R * ISLAND_R ? 0 : -60;
}
function useBomb(hit) {
  const { g, body, spark } = makeBomb();
  const p = hit.point.clone().addScaledVector(hit.normal, 0.46);
  scene.add(g);
  if (hit.normal.y < 0.5 && hit.block !== undefined) {
    g.position.copy(p); g.scale.setScalar(0.01);
    bombs.push({ g, body, spark, pos: g.position, vy: 0, restY: p.y, state: 'armed', t: 0, fuse: 1.15, landed: 0, cell: gidx(BI[hit.block], BJ[hit.block], BK[hit.block]) });
    sfx.tick();
  } else {
    g.position.set(p.x, p.y + 9, p.z);
    bombs.push({ g, body, spark, pos: g.position, vy: -4, restY: p.y, state: 'drop', t: 0, fuse: 1.05, landed: 0, cell: -1 });
  }
}
function updateBombs(dt) {
  for (let n = bombs.length - 1; n >= 0; n--) {
    const b = bombs[n];
    b.t += dt;
    if (b.state === 'drop') {
      b.vy -= 30 * dt; b.pos.y += b.vy * dt;
      b.g.rotation.z = Math.sin(b.t * 9) * 0.15;
      if (b.pos.y <= b.restY) {
        b.pos.y = b.restY;
        if (b.vy < -4) { b.vy = -b.vy * 0.25; sfx.tick(); puff(b.pos.x, b.pos.y - 0.4, b.pos.z, 3, 1.2, 0.7); }
        else { b.state = 'armed'; b.landed = b.t; b.fuse = Math.max(b.fuse, b.t + 0.9); }
      }
      if (b.pos.y < -40) { scene.remove(b.g); bombs.splice(n, 1); continue; }
    } else if (b.state === 'armed') {
      if (b.cell >= 0) {
        if (!grid[b.cell]) { b.cell = -1; b.restY = floorBelow(b.pos.x, b.pos.y - 0.3, b.pos.z) + 0.46; b.state = 'drop'; b.vy = 0; }
      } else {
        const fl = floorBelow(b.pos.x, b.pos.y - 0.3, b.pos.z) + 0.46;
        if (fl < b.pos.y - 0.05) { b.restY = fl; b.state = 'drop'; b.vy = 0; }
      }
      const k = Math.min(1, (b.t - b.landed) / Math.max(0.1, b.fuse - b.landed));
      const pulse = 0.5 + 0.5 * Math.sin(b.t * (10 + k * 30));
      b.body.material.emissiveIntensity = pulse * (0.5 + k * 2.5);
      const s = (1 + pulse * 0.08 + k * 0.12) * Math.min(1, (b.t - b.landed) / 0.12 + 0.01);
      b.g.scale.set(s, 1 / Math.sqrt(s) * (1 + k * 0.05), s);
      b.g.rotation.z *= 0.9;
      if (Math.random() < 0.6) sparks.emit(b.pos.x + 0.1, b.pos.y + 0.85, b.pos.z, rand(-1, 1), rand(1, 3), rand(-1, 1), pick(SPARK_COLS), rand(0.12, 0.25), rand(0.2, 0.4), { grav: 6 });
      if (Math.floor(b.t * 6) !== Math.floor((b.t - dt) * 6)) sfx.tick();
      if (b.t >= b.fuse) b.state = 'boom';
    }
    b.spark.scale.setScalar(0.1 + Math.random() * 0.08);
    if (b.state === 'boom') {
      scene.remove(b.g); bombs.splice(n, 1);
      const c = b.pos.clone();
      if (lvl('bomb') >= 2) blast(c, toolR('bomb') * 1.6, 10, { shards: 1, sy: 0.3, bias: _v2.set(0, 1.5, 0) });
      else blast(c, toolR('bomb'), 10, { shards: 1 });
      explosionFx(c, toolR('bomb'), false);
      shake(0.65); sfx.boom(1);
    }
  }
}
function updatePendingBlasts(dt) {
  for (let n = pendingBlasts.length - 1; n >= 0; n--) {
    const pb = pendingBlasts[n];
    pb.t -= dt;
    if (pb.t > 0) continue;
    pendingBlasts.splice(n, 1);
    blast(pb.p, pb.r, pb.pow, { shards: 1, bias: _v2.set(0, 2, 0), fire: !!pb.fire });
    explosionFx(pb.p, pb.r, !!pb.big);
    shake(pb.big ? 0.8 : 0.25);
    if (pb.big) sfx.boom(1.5); else if (rocketBoomCd <= 0) { rocketBoomCd = 0.06; sfx.boom(0.4); }
  }
}

// --- wrecking ball: swings on a cable through the clicked spot ---
const balls = [];
const cableMat = std('#4a4e5c', { roughness: 0.6, metalness: 0.4 });
const cableGeo = new THREE.CylinderGeometry(0.07, 0.07, 1, 8).translate(0, 0.5, 0);
function useBall(hit) {
  if (lvl('ball') >= 2) {
    const d = _v3.copy(hit.point).sub(camera.position); d.y = 0; d.normalize();
    const side = new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(1.6);
    spawnBall({ point: hit.point.clone().add(side), normal: hit.normal }, true);
    spawnBall({ point: hit.point.clone().sub(side), normal: hit.normal }, true);
  } else spawnBall(hit, false);
}
function spawnBall(hit, flaming) {
  const d = _v.copy(hit.point).sub(camera.position); d.y = 0; d.normalize();
  const center = hit.point.clone().addScaledVector(hit.normal, 0.9);
  if (hit.normal.y > 0.5) center.y = hit.point.y + 0.9;
  const L = 13;
  const pivot = center.clone(); pivot.y += L;
  const g = makeBall();
  const cable = new THREE.Mesh(cableGeo, cableMat);
  const hook = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.6), std('#ffc94a')); hook.position.copy(pivot);
  scene.add(g, cable, hook);
  if (flaming) g.children[0].material = std('#5a2a1a', { emissive: '#ff5a1f', emissiveIntensity: 1.2, roughness: 0.4 });
  balls.push({ g, cable, hook, pivot, d: d.clone(), L, t: 0, last: null, hitT: 0, flaming });
  sfx.whoosh(0.9);
}
function updateBalls(dt) {
  for (let n = balls.length - 1; n >= 0; n--) {
    const b = balls[n];
    b.t += dt; b.hitT -= dt;
    const u = Math.min(1, b.t / 1.0);
    const th = -1.3 + 2.25 * Math.pow(u, 1.7);
    const pos = _v.copy(b.pivot).addScaledVector(b.d, Math.sin(th) * b.L); pos.y -= Math.cos(th) * b.L;
    const fade = b.t > 1.1 ? Math.max(0, 1 - (b.t - 1.1) / 0.35) : Math.min(1, b.t / 0.12);
    b.g.position.copy(pos); b.g.scale.setScalar(Math.max(0.01, fade)); b.g.rotation.z -= dt * 4;
    b.cable.position.copy(b.pivot);
    b.cable.quaternion.setFromUnitVectors(UP, _v2.copy(pos).sub(b.pivot).normalize());
    b.cable.scale.set(fade || 0.01, b.L - 1.2, fade || 0.01);
    b.hook.scale.setScalar(Math.max(0.01, fade));
    if (b.last && u < 1 && th > -0.95) {
      const vel = _v3.copy(pos).sub(b.last).divideScalar(Math.max(dt, 1e-3));
      const sp = vel.length();
      const cnt = blast(pos, toolR('ball'), 5 + sp * 0.35, { bias: vel.clone().multiplyScalar(0.45), shards: 1, flash: false, pierce: true, fire: b.flaming });
      if (b.flaming && Math.random() < 0.8) sparks.emit(pos.x, pos.y, pos.z, rand(-1, 1), rand(0, 2), rand(-1, 1), pick(FLAME), rand(0.6, 1), 0.4, { grav: -2 });
      if (cnt && b.hitT <= 0) { b.hitT = 0.18; sfx.thud(); sfx.crumble(cnt * 3); shake(0.3); puff(pos.x, pos.y, pos.z, 3, 2, 1); }
    }
    b.last = (b.last || new THREE.Vector3()).copy(pos);
    if (b.t > 1.5) { scene.remove(b.g, b.cable, b.hook); balls.splice(n, 1); }
  }
}

// --- rocket barrage ---
const rockets = [];
function useRocket(hit) {
  const back = _v.copy(camera.position).sub(hit.point); back.y = 0; back.normalize();
  const side = _v2.set(-back.z, 0, back.x);
  const t1 = new THREE.Vector3().crossVectors(hit.normal, Math.abs(hit.normal.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize();
  const t2 = new THREE.Vector3().crossVectors(hit.normal, t1).normalize();
  const N = lvl('rocket') >= 2 ? 14 : 8, spread = 2.6 * (lvl('rocket') >= 1 ? 1.25 : 1);
  for (let n = 0; n < N; n++) {
    const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * spread;
    const target = hit.point.clone().addScaledVector(t1, Math.cos(a) * r).addScaledVector(t2, Math.sin(a) * r);
    const start = hit.point.clone().addScaledVector(back, 26).addScaledVector(side, rand(-9, 9)); start.y = Math.max(2, hit.point.y * 0.3) + rand(0, 3);
    const ctrl = start.clone().lerp(target, 0.5); ctrl.y += rand(9, 14);
    const mesh = makeRocket(); mesh.visible = false;
    scene.add(mesh);
    rockets.push({ mesh, start, ctrl, target, t: -n * 0.09, dur: rand(0.7, 0.9), launched: false });
  }
}
const bez = (o, a, b, c, t) => o.set(
  (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * b.x + t * t * c.x,
  (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * b.y + t * t * c.y,
  (1 - t) * (1 - t) * a.z + 2 * (1 - t) * t * b.z + t * t * c.z);
let rocketBoomCd = 0;
function updateRockets(dt) {
  rocketBoomCd -= dt;
  for (let n = rockets.length - 1; n >= 0; n--) {
    const r = rockets[n];
    r.t += dt;
    if (r.t < 0) continue;
    if (!r.launched) { r.launched = true; r.mesh.visible = true; sfx.launch(); }
    const k = Math.min(1, r.t / r.dur);
    bez(r.mesh.position, r.start, r.ctrl, r.target, k);
    bez(_v, r.start, r.ctrl, r.target, Math.min(1, k + 0.02));
    if (_v.distanceToSquared(r.mesh.position) > 1e-6) r.mesh.quaternion.setFromUnitVectors(UP, _v.sub(r.mesh.position).normalize());
    const p = r.mesh.position;
    puffs.emit(p.x, p.y, p.z, rand(-0.3, 0.3), rand(-0.3, 0.3), rand(-0.3, 0.3), pick(PUFF_COLS), rand(0.2, 0.35), rand(0.5, 0.8), { drag: 1, rise: 0.2 });
    sparks.emit(p.x, p.y, p.z, rand(-1, 1), rand(-1, 1), rand(-1, 1), pick(SPARK_COLS), rand(0.3, 0.5), 0.2, { drag: 2 });
    if (k >= 1) {
      scene.remove(r.mesh); rockets.splice(n, 1);
      blast(r.target, 1.7, 8, { shards: 1, fire: true });
      explosionFx(r.target, 1.7, false);
      shake(0.22);
      if (rocketBoomCd <= 0) { rocketBoomCd = 0.07; sfx.boom(0.5); }
    }
  }
}

// --- meteor ---
const meteors = [];
function useMeteor(hit) {
  launchMeteor(hit, toolR('meteor'), 0);
  if (lvl('meteor') >= 2) for (let n = 1; n <= 2; n++) {
    const a = rand(0, Math.PI * 2);
    launchMeteor({ point: hit.point.clone().add(_v3.set(Math.cos(a) * rand(4, 6), 0, Math.sin(a) * rand(4, 6))), normal: hit.normal }, 2.4, n * 0.45);
  }
}
function launchMeteor(hit, radius, delay) {
  const right = _v.set(1, 0, 0).applyQuaternion(camera.quaternion); right.y = 0; right.normalize();
  const end = hit.point.clone();
  const start = end.clone().addScaledVector(right, Math.random() < 0.5 ? 22 : -22).add(_v2.set(rand(-6, 6), 38, rand(-6, 6)));
  const rock = makeRock(); rock.castShadow = true;
  const glowS = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: hdr('#ff9a3d', 2), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  glowS.scale.setScalar(1.9); rock.add(glowS);
  rock.position.copy(start);
  const warn = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ff7a3d', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
  warn.position.copy(hit.point).addScaledVector(hit.normal, 0.05);
  warn.quaternion.setFromUnitVectors(_v.set(0, 0, 1), hit.normal);
  scene.add(rock, warn);
  if (radius < 3) rock.scale.setScalar(0.6);
  meteors.push({ rock, warn, start, end, t: -delay, dur: 1.15, radius });
  rock.visible = delay <= 0;
  sfx.whoosh(1.15);
}
function updateMeteors(dt, time) {
  for (let n = meteors.length - 1; n >= 0; n--) {
    const m = meteors[n];
    m.t += dt;
    if (m.t < 0) continue;
    m.rock.visible = true;
    const k = Math.min(1, m.t / m.dur);
    m.rock.position.lerpVectors(m.start, m.end, k * k);
    m.rock.rotation.x += dt * 5; m.rock.rotation.y += dt * 3;
    m.warn.scale.setScalar(m.radius * (1.1 - 0.25 * k) * (1 + 0.05 * Math.sin(time * 20)));
    m.warn.material.opacity = 0.4 + 0.5 * Math.abs(Math.sin(time * 12));
    const p = m.rock.position;
    for (let s = 0; s < 6; s++) sparks.emit(p.x + rand(-0.6, 0.6), p.y + rand(-0.6, 0.6), p.z + rand(-0.6, 0.6), rand(-1, 1), rand(-1, 1), rand(-1, 1), pick(SPARK_COLS), rand(0.6, 1.3), rand(0.2, 0.45), { drag: 2 });
    if (Math.random() < 0.6) puffs.emit(p.x, p.y, p.z, rand(-0.5, 0.5), rand(-0.5, 0.5), rand(-0.5, 0.5), pick(GREY_PUFF), rand(0.5, 0.9), rand(0.8, 1.3), { drag: 1, rise: 0.3 });
    if (k >= 1) {
      scene.remove(m.rock, m.warn); m.warn.material.dispose();
      meteors.splice(n, 1);
      blast(m.end, m.radius, 12, { bias: _v2.set(0, 2, 0), shards: 1, fire: true });
      explosionFx(m.end, m.radius, true);
      puff(m.end.x, m.end.y, m.end.z, 14, 7, 2.2);
      shake(1.2); sfx.boom(2);
    }
  }
}

// --- tornado: wanders for a few seconds, rips blocks up and spins debris ---
const tornados = [];
function useTornado(hit) {
  const { g, rings } = makeTornado();
  const pos = new THREE.Vector3(hit.point.x, 0, hit.point.z);
  const a = rand(0, Math.PI * 2);
  scene.add(g);
  tornados.push({ g, rings, pos, vel: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(1.2), t: 0, life: 7 + (lvl('tornado') >= 2 ? 4 : 0) + (save.news && save.news.type === 'typhoon' ? 3 : 0), acc: 0, w: (lvl('tornado') >= 1 ? 1.25 : 1) + (lvl('tornado') >= 2 ? 0.2 : 0) });
  sfx.wind(tornados[tornados.length - 1].life);
}
function updateTornados(dt, time) {
  for (let n = tornados.length - 1; n >= 0; n--) {
    const T0 = tornados[n];
    T0.t += dt;
    const s = Math.max(0, Math.min(1, T0.t / 0.5, (T0.life - T0.t) / 0.6));
    // wander, drift toward the middle, stay on the island
    T0.vel.x += rand(-2, 2) * dt - T0.pos.x * 0.05 * dt; T0.vel.z += rand(-2, 2) * dt - T0.pos.z * 0.05 * dt;
    const sp = Math.hypot(T0.vel.x, T0.vel.z); if (sp > 1.8) T0.vel.multiplyScalar(1.8 / sp);
    T0.pos.addScaledVector(T0.vel, dt);
    const pr = Math.hypot(T0.pos.x, T0.pos.z); if (pr > 13) T0.pos.multiplyScalar(13 / pr);
    T0.g.position.copy(T0.pos);
    T0.rings.forEach((r, i) => {
      r.rotation.z += dt * (7 - i * 0.2);
      r.position.x = Math.sin(time * 2.6 + i * 0.45) * 0.09 * i;
      r.position.z = Math.cos(time * 2.1 + i * 0.4) * 0.07 * i;
    });
    T0.g.scale.setScalar(Math.max(0.01, s));
    if (Math.random() < 0.7) puffs.emit(T0.pos.x + rand(-1, 1), 0.2, T0.pos.z + rand(-1, 1), rand(-2, 2), rand(0.5, 2), rand(-2, 2), pick(GREY_PUFF), rand(0.4, 0.8), rand(0.6, 1.1), { drag: 1.5 });
    // rip blocks
    T0.acc += dt;
    while (T0.acc > 0.06) {
      T0.acc -= 0.06;
      const ci = cellI(T0.pos.x), ck = cellI(T0.pos.z);
      for (let j = 0; j < 34; j++) {
        const rr = (0.9 + j * S * 0.13) * s * T0.w, R = Math.ceil(rr / S);
        for (let di = -R; di <= R; di++) for (let dk = -R; dk <= R; dk++) {
          const i = ci + di, k = ck + dk;
          if (!inGrid(i, j, k)) continue;
          const id = grid[gidx(i, j, k)];
          if (!id) continue;
          const dx = i * S - T0.pos.x, dz = k * S - T0.pos.z, d = Math.hypot(dx, dz) || 0.01;
          if (d > rr || Math.random() > 0.3 || BH[id - 1] === 1) continue;
          destroyBlock(id - 1, -dz / d * 9 - dx / d, rand(5, 9), dx / d * 9 - dz / d, false, 0, 0.1);
        }
      }
      lastImpact.copy(T0.pos); collapseDirty = true;
    }
    // swirl debris
    for (let i = 0; i < nD; i++) {
      const dx = P[i * 3] - T0.pos.x, dz = P[i * 3 + 2] - T0.pos.z, d = Math.hypot(dx, dz) || 0.01, y = P[i * 3 + 1];
      if (d > 6 || y > 22) continue;
      wake(i);
      const f = (1 - d / 6) * s;
      V[i * 3] += (-dz / d * 30 * f - dx / d * 9 * f) * dt;
      V[i * 3 + 2] += (dx / d * 30 * f - dz / d * 9 * f) * dt;
      V[i * 3 + 1] += (GRAV + 10) * f * dt * (y > 16 ? 0.3 : 1);
      if (y > 16) { V[i * 3] += dx / d * 14 * dt; V[i * 3 + 2] += dz / d * 14 * dt; }
    }
    if (T0.t >= T0.life) { scene.remove(T0.g); tornados.splice(n, 1); }
  }
}

// --- black hole: grows, eats blocks, swallows debris, then pops ---
const holes = [];
function useHole(hit) {
  const { g, disk } = makeHole();
  const c = hit.point.clone().addScaledVector(hit.normal, 1.5); c.y = Math.max(c.y, 2.2);
  g.position.copy(c); g.scale.setScalar(0.01);
  scene.add(g);
  holes.push({ g, disk, c, t: 0, life: 5, acc: 0 });
  sfx.rumble(5);
}
function updateHoles(dt, time) {
  for (let n = holes.length - 1; n >= 0; n--) {
    const h = holes[n];
    h.t += dt;
    const grow = smooth(0, 0.6, h.t) * (h.t > h.life - 0.25 ? Math.max(0, (h.life - h.t) / 0.25) : 1);
    h.g.scale.setScalar(Math.max(0.01, grow * (1 + 0.03 * Math.sin(time * 20))));
    h.disk.rotation.z += dt * 3;
    const rr = 0.6 + 4.2 * smooth(0.2, 3.4, h.t);
    h.acc += dt;
    while (h.acc > 0.05 && h.t < h.life - 0.3) {
      h.acc -= 0.05;
      const ci = cellI(h.c.x), cj = cellJ(h.c.y), ck = cellI(h.c.z), R = Math.ceil((rr + 1.2) / S);
      for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) for (let dk = -R; dk <= R; dk++) {
        const i = ci + di, j = cj + dj, k = ck + dk;
        if (!inGrid(i, j, k)) continue;
        const id = grid[gidx(i, j, k)];
        if (!id) continue;
        const dx = h.c.x - i * S, dy = h.c.y - (j * S + S / 2), dz = h.c.z - k * S, d = Math.hypot(dx, dy, dz) || 0.01;
        if (d > rr) { if (d < rr + 1.2) flashes.set(id - 1, 0.12); continue; }
        destroyBlock(id - 1, dx / d * 4 - dz / d * 3, dy / d * 4, dz / d * 4 + dx / d * 3, false, 0, 0.1);
      }
      lastImpact.copy(h.c); collapseDirty = true;
    }
    for (let i = 0; i < nD; i++) {
      const dx = h.c.x - P[i * 3], dy = h.c.y - P[i * 3 + 1], dz = h.c.z - P[i * 3 + 2], d = Math.hypot(dx, dy, dz) || 0.01;
      if (d < 1.1 * Math.max(grow, 0.3)) {
        if (Math.random() < 0.3) sparks.emit(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], rand(-2, 2), rand(-2, 2), rand(-2, 2), pick(VOID_COLS), rand(0.2, 0.4), 0.4);
        removeDebris(i); i--; continue;
      }
      if (d > 18) continue;
      wake(i);
      const a = 130 / (0.35 * d + 1) * grow, sw = 26 / (d + 1) * grow;
      V[i * 3] += (dx / d * a - dz / d * sw) * dt; V[i * 3 + 1] += (dy / d * a + GRAV * 0.6 * grow) * dt; V[i * 3 + 2] += (dz / d * a + dx / d * sw) * dt;
      const damp = Math.max(0, 1 - 1.2 * dt);
      V[i * 3] *= damp; V[i * 3 + 1] *= damp; V[i * 3 + 2] *= damp;
    }
    if (Math.random() < 0.8) {
      _v.randomDirection().multiplyScalar(rand(3, 5));
      sparks.emit(h.c.x + _v.x, h.c.y + _v.y, h.c.z + _v.z, -_v.x * 1.5, -_v.y * 1.5, -_v.z * 1.5, pick(VOID_COLS), rand(0.15, 0.3), 0.6, { drag: 0 });
    }
    if (h.t >= h.life) {
      scene.remove(h.g); holes.splice(n, 1);
      if (lvl('hole') >= 2) {
        // singularity collapse: yank everything nearby toward the centre
        const ci = cellI(h.c.x), cj = cellJ(h.c.y), ck = cellI(h.c.z), R = Math.ceil(9 / S);
        for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) for (let dk = -R; dk <= R; dk++) {
          const i = ci + di, j = cj + dj, k = ck + dk;
          if (!inGrid(i, j, k)) continue;
          const id = grid[gidx(i, j, k)];
          if (!id) continue;
          const dx = h.c.x - i * S, dy = h.c.y - (j * S + S / 2), dz = h.c.z - k * S, d = Math.hypot(dx, dy, dz) || 0.01;
          if (d > 9 * rand(0.75, 1)) continue;
          destroyBlock(id - 1, dx / d * 14, dy / d * 10 + 3, dz / d * 14, false, 0, 0.14);
        }
        collapseDirty = true;
      }
      blast(h.c, 2.4, 14, { shards: 1, pierce: true });
      explosionFx(h.c, 3.2, true);
      shake(1.0); sfx.boom(2);
    }
  }
}

// --- laser UFO ---
const ufo = makeUfo();
ufo.visible = false; ufo.position.set(0, 16, 0);
scene.add(ufo);
const beam = new THREE.Group();
const beamCore = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 10, 1, true).translate(0, 0.5, 0),
  new THREE.MeshBasicMaterial({ color: hdr('#ffffff', 4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
const beamGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1, 16, 1, true).translate(0, 0.5, 0),
  new THREE.MeshBasicMaterial({ color: hdr('#ff4fd8', 1.6), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
const beamHit = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: hdr('#ff9cf0', 3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
beam.add(beamCore, beamGlow);
beam.visible = beamHit.visible = false;
scene.add(beam, beamHit);
let laserOn = false, laserAcc = 0, refractCd = 0;
const refrMat = new THREE.MeshBasicMaterial({ color: hdr('#9ff0ff', 3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
const refrGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 6, 1, true).translate(0, 0.5, 0);
// laser mastery: shattered glass splits the beam into extra rays that cut deeper
function refract(p, n) {
  for (let q = 0; q < 3; q++) {
    const dir = new THREE.Vector3(rand(-1, 1), rand(-0.4, 0.4), rand(-1, 1)).normalize();
    if (dir.dot(n) > 0) dir.addScaledVector(n, -2 * dir.dot(n));
    const o = p.clone().addScaledVector(n, -0.3);
    const hit = raycast(new THREE.Ray(o, dir));
    const end = hit && hit.dist < 12 ? hit.point : o.clone().addScaledVector(dir, 12);
    if (hit && hit.dist < 12) blast(end, 0.7, 3, { hot: true, precise: true, pierce: true, flash: false, shards: 0 });
    const m = new THREE.Mesh(refrGeo, refrMat);
    m.position.copy(o); m.quaternion.setFromUnitVectors(UP, _v.copy(end).sub(o).normalize()); m.scale.set(1, o.distanceTo(end), 1);
    scene.add(m);
    let t = 0;
    fx.push(dt => { t += dt; m.scale.x = m.scale.z = Math.max(0.01, 1 - t / 0.15); if (t > 0.15) { scene.remove(m); return false; } return true; });
  }
}
const ufoTarget = new THREE.Vector3(0, 16, 0);
function stopLaser() { laserOn = false; if (laserHum) { laserHum = false; sfx.laserOff(); } }
let laserHum = false;
function updateLaser(dt, hit, time) {
  refractCd -= dt;
  ufo.visible = tool === 'laser' && game.mode === 'play';
  if (!ufo.visible) { beam.visible = beamHit.visible = false; return; }
  if (hit) {
    const toward = _v.copy(camera.position).sub(hit.point); toward.y = 0; toward.normalize();
    ufoTarget.set(hit.point.x + toward.x * 3, Math.max(hit.point.y + 7, 13), hit.point.z + toward.z * 3);
  }
  const prev = _v2.copy(ufo.position);
  ufo.position.lerp(ufoTarget, 1 - Math.exp(-5 * dt));
  const vx = (ufo.position.x - prev.x) / Math.max(dt, 1e-3), vz = (ufo.position.z - prev.z) / Math.max(dt, 1e-3);
  ufo.rotation.z += ((-vx * 0.04) - ufo.rotation.z) * 0.15;
  ufo.rotation.x += ((vz * 0.04) - ufo.rotation.x) * 0.15;
  ufo.userData.lights.forEach((l, n) => l.scale.setScalar(0.7 + 0.5 * Math.max(0, Math.sin(time * 8 + n * 0.9))));
  ufo.updateMatrixWorld();
  const firing = laserOn && hit;
  beam.visible = beamHit.visible = !!firing;
  if (!!firing !== laserHum) { laserHum = !!firing; if (laserHum) sfx.laserOn(); else sfx.laserOff(); }
  if (!firing) return;
  if (hit.block !== undefined && game.feverT <= 0 && !charge(toolPrice('laser') * dt, true)) { stopLaser(); return; }
  const from = _v.set(0, -0.6, 0).applyMatrix4(ufo.matrixWorld);
  const dir = _v2.copy(hit.point).sub(from);
  const len = dir.length();
  beam.position.copy(from);
  beam.quaternion.setFromUnitVectors(UP, dir.normalize());
  const fl = 0.8 + Math.random() * 0.4;
  beam.scale.set(fl, len, fl);
  beamHit.position.copy(hit.point);
  beamHit.scale.setScalar(0.45 + Math.random() * 0.25);
  laserAcc += dt;
  if (hit.block === undefined) laserAcc = 0;   // grazing the lawn only throws sparks
  while (laserAcc > 0.035) {
    laserAcc -= 0.035;
    const g0 = glassBroken;
    blast(hit.point.clone().addScaledVector(hit.normal, -0.18), toolR('laser'), 3.5, { hot: true, bias: _v.copy(hit.normal).multiplyScalar(3).setY(2.5), shards: 0, precise: true, flash: false, pierce: true });
    for (let k = -1; k <= 1; k++) for (let q = -1; q <= 1; q++) {
      const id = inGrid(cellI(hit.point.x) + k, cellJ(hit.point.y) + q, cellI(hit.point.z)) && grid[gidx(cellI(hit.point.x) + k, cellJ(hit.point.y) + q, cellI(hit.point.z))];
      if (id && BH[id - 1] === 2 && Math.random() < 0.15) ignite(id - 1);
    }
    if (lvl('laser') >= 2 && glassBroken > g0 && refractCd <= 0) { refractCd = 0.12; refract(hit.point, hit.normal); }
  }
  for (let k = 0; k < 4; k++) sparks.emit(hit.point.x, hit.point.y, hit.point.z, hit.normal.x * 4 + rand(-3, 3), hit.normal.y * 4 + rand(1, 5), hit.normal.z * 4 + rand(-3, 3), pick(SPARK_COLS), rand(0.15, 0.3), rand(0.25, 0.5), { drag: 1.5, grav: 14 });
  if (Math.random() < 0.25) puff(hit.point.x, hit.point.y, hit.point.z, 1, 1, 0.6);
  shake(0.03);
}
// --- orbital cannon (fever reward / vault ticket): a pillar of light through the whole building ---
const orbMat = new THREE.MeshBasicMaterial({ color: hdr('#8fdcff', 3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
function useOrbital(hit) {
  const p = hit.point;
  const beamM = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 70, 24, 1, true).translate(0, 35, 0), orbMat);
  beamM.position.set(p.x, 0, p.z);
  scene.add(beamM);
  let t = 0;
  fx.push(dt => { t += dt; const k = t / 0.8; beamM.scale.set(Math.max(0.01, 1 - k * k) * (1 + Math.random() * 0.1), 1, Math.max(0.01, 1 - k * k)); if (k >= 1) { scene.remove(beamM); beamM.geometry.dispose(); return false; } return true; });
  for (let y = 48; y >= 0; y -= 0.9) blast(_v3.set(p.x, y, p.z), 2.4, 8, { pierce: true, shards: 0, flash: false, bias: _v2.set(0, -2, 0) });
  explosionFx(new THREE.Vector3(p.x, Math.max(0.5, p.y), p.z), 3.2, true);
  shake(1.1); sfx.boom(2);
}
const USE = { hammer: useHammer, bomb: useBomb, ball: useBall, rocket: useRocket, meteor: useMeteor, tornado: useTornado, hole: useHole, orbital: useOrbital };

/* =========================================================================
   Persistent company save: money, rank, tech, tool mastery, tickets, records
   ========================================================================= */
const RANKS = [
  { id: 'D', name: 'D 级 · 小包工头', tools: 4, maxCount: 2700, clusters: 0, cost: 0 },
  { id: 'C', name: 'C 级 · 拆迁队', tools: 6, maxCount: 3600, clusters: 0, cost: 12000 },
  { id: 'B', name: 'B 级 · 拆迁公司', tools: 7, maxCount: 1e9, clusters: 1, cost: 30000 },
  { id: 'A', name: 'A 级 · 爆破集团', tools: 8, maxCount: 1e9, clusters: 2, cost: 70000 },
  { id: 'S', name: 'S 级 · 天灾工程', tools: 8, maxCount: 1e9, clusters: 2, cost: 150000, perk: '所有工具永久 8 折，每单开场送 1 发轨道炮' },
];
const TECH = {
  overtime: { name: '加班许可', max: 3, costs: [2000, 5000, 12000], desc: l => `80% 后倒计时 ${[15, 18, 22, 25][l]} 秒` },
  purify: { name: '废料提纯', max: 3, costs: [3000, 8000, 18000], desc: l => l ? `所有方块单价 +${l * 10}%` : '方块按原价回收' },
  network: { name: '人脉关系', max: 2, costs: [1500, 6000], desc: l => ['没有门路', '每轮市场免费刷新 1 次', '免费刷新 + 现场煤气罐 3～4 个'][l] },
  magnet: { name: '残骸磁铁', max: 2, costs: [2500, 9000], desc: l => ['—', '倒计时中金光标出零散残块', '标出并自动震碎零散残块'][l] },
};
const TOOL_UP = {
  hammer: { costs: [1200, 4000], special: '震荡大锤', sdesc: '震碎周围一大圈玻璃，还能敲穿钢筋' },
  bomb: { costs: [2500, 8000], special: '定向聚能炸药', sdesc: '爆炸压扁成横向切割，一炸切断整层' },
  ball: { costs: [3000, 10000], special: '烈焰双排铁球', sdesc: '两颗燃烧铁球并排横扫，点燃木结构' },
  laser: { costs: [3000, 10000], special: '玻璃折射', sdesc: '打碎玻璃时折射出多道激光' },
  rocket: { costs: [5000, 15000], special: '集束火箭', sdesc: '一次发射 14 枚火箭' },
  meteor: { costs: [8000, 22000], special: '流星群', sdesc: '主陨石后再追加两颗小陨石' },
  tornado: { costs: [12000, 30000], special: '超级龙卷', sdesc: '持续 +4 秒，范围更大' },
  hole: { costs: [20000, 45000], special: '奇点坍缩', sdesc: '消失时把周围建筑猛拉向中心扯断' },
};
const CURIO_SETS = [
  { name: '古代珍宝', color: '#c9962f', items: ['法老面具', '青铜鼎', '传国玉玺', '黄金皇冠', '青花瓷瓶', '翡翠圣杯'] },
  { name: '奇葩收藏', color: '#7a4fe0', items: ['黄金马桶', '恐龙化石', '镶钻怀表', '外星人模型', '签名电吉他', '古董留声机'] },
];
const MODS = {
  protect: { name: '精准爆破', color: '#2fbf6e', desc: l => l.cluster ? '绿框里的那栋楼要保住，损坏不能超过 5%' : '楼旁的百年古树要保住，损坏不能超过 5%', reward: '奖励 ×2，失败扣 30% 楼价违约金' },
  quiet: { name: '静音环保', color: '#3aa7e0', desc: () => '禁用炸弹、火箭雨、陨石，现场没有煤气罐', reward: '每块单价 +50%' },
  budget: { name: '极限预算', color: '#e0a21f', desc: () => '整单工具花费不超过 $150', reward: '达成额外奖励 $2,000' },
  blitz: { name: '闪电强拆', color: '#e5484d', desc: () => `进场直接开始 ${blitzLen()} 秒倒计时`, reward: '拆到 80% 以上奖励 ×2' },
};
const QUIET_BAN = ['bomb', 'rocket', 'meteor'];

const save = {
  money: START_MONEY, rank: 0, tech: { overtime: 0, purify: 0, network: 0, magnet: 0 }, tools: {}, tickets: {},
  bosses: [], curios: [], news: null, toolsV2: false, pending: null, dockNudged: false,
  stats: { blocks: 0, contracts: 0, perfect: 0, bestCombo: 0, earned: 0, vaults: 0, styleH: {} },
};
(function loadSave() {
  try {
    const raw = localStorage.getItem('cczz-save');
    if (raw) {
      const d = JSON.parse(raw);
      for (const k of Object.keys(save)) {
        if (d[k] === undefined) continue;
        if (save[k] && typeof save[k] === 'object' && !Array.isArray(save[k])) Object.assign(save[k], d[k]); else save[k] = d[k];
      }
    } else {
      const m = parseFloat(localStorage.getItem('cczz-money'));
      if (isFinite(m)) save.money = m;
    }
  } catch (e) { /* storage unavailable: play without saving */ }
})();
// tool mastery went from 3 levels to 2: old 1–2 become 1, old 3 becomes 2
if (!save.toolsV2) { for (const t of Object.keys(save.tools)) save.tools[t] = save.tools[t] >= 3 ? 2 : save.tools[t] ? 1 : 0; save.toolsV2 = true; }
function saveGame() {
  if (save.pending && game.mode === 'play') save.pending.earned = game.earned + game.vaultCash; try { localStorage.setItem('cczz-save', JSON.stringify(save)); } catch (e) { /* ignore */ } }

const game = { grace: -1, mode: 'market', tab: 'market', contract: null, earned: 0, spent: 0, vaultCash: 0, countdown: -1, ending: 0, listings: [], v: 0, fever: 0, feverT: 0, feverN: 0, freeRefresh: false };
Object.defineProperty(game, 'money', { get: () => save.money, set: v => { save.money = v; } });

const lvl = t => save.tools[t] || 0;
const toolR = t => TOOLS[t].radius * (lvl(t) >= 1 ? 1.25 : 1);
const rankOfTool = t => RANKS.findIndex(r => ORDER.indexOf(t) < r.tools);
const unlocked = t => t !== 'orbital' && ORDER.indexOf(t) < RANKS[save.rank].tools;
const banned = t => game.contract && game.contract.mod && game.contract.mod.id === 'quiet' && QUIET_BAN.includes(t);
const setsDone = () => CURIO_SETS.filter(cs => cs.items.every(x => save.curios.includes(x))).length;
const incomeMult = () => (1 + 0.1 * save.tech.purify) * (1 + 0.1 * setsDone());
const countdownLen = () => [15, 18, 22, 25][save.tech.overtime];
const blitzLen = () => (save.rank === 0 ? 45 : 35);
function toolPrice(t) {
  let p = TOOLS[t].cost;
  if (save.news && save.news.type === 'sale' && save.news.tool === t) p *= 0.5;
  if (save.rank >= 4) p *= 0.8;
  return p;
}
function earn(v) {
  if (game.mode !== 'play') return;
  game.money += v; game.earned += v; comboMoney += v;
  save.stats.blocks++;
  if (game.feverT <= 0) game.fever = Math.min(100, game.fever + (combo >= 10 ? 0.12 : 0.03));
}
function charge(amount, silent) {
  if (game.money < amount) {
    if (!silent || game.money < 1) noMoney();
    return false;
  }
  game.money -= amount; game.spent += amount;
  if (!silent) floatMoney(-amount);
  return true;
}
let noMoneyCd = 0;
function noMoney() {
  if (noMoneyCd > 0) return;
  noMoneyCd = 1;
  toast('余额不足');
  moneyEl.classList.remove('shake'); void moneyEl.offsetWidth; moneyEl.classList.add('shake');
  sfx.fail();
}
function banner(text) {
  mileEl.textContent = text;
  mileEl.classList.remove('show'); void mileEl.offsetWidth; mileEl.classList.add('show');
  mileT = 2.2;
}
function vaultPrize(b) {
  if (game.mode !== 'play') return;
  const x = BI[b] * S, y = BJ[b] * S + S / 2, z = BK[b] * S;
  for (let n = 0; n < 40; n++) { _v.randomDirection(); sparks.emit(x, y, z, _v.x * 6, Math.abs(_v.y) * 6 + 2, _v.z * 6, pick(GOLD_COLS), rand(0.25, 0.45), rand(0.6, 1.2), { grav: 9, drag: 1, twinkle: true }); }
  save.stats.vaults++;
  const left = CURIO_SETS.flatMap(cs => cs.items).filter(x2 => !save.curios.includes(x2));
  const r = Math.random();
  if (r < 0.25 && left.length) {
    const c = pick(left);
    save.curios.push(c);
    const set = CURIO_SETS.find(cs => cs.items.includes(c));
    banner(`古董：${c}！`);
    if (set.items.every(x2 => save.curios.includes(x2))) setTimeout(() => banner(`集齐「${set.name}」· 收益永久 +10%`), 2300);
  } else if (r < 0.4) {
    save.tickets.orbital = (save.tickets.orbital || 0) + 1;
    banner('轨道炮呼叫券 ×1！按 9 呼叫');
    updateDock();
  } else {
    const cash = roundTo(rand(500, 2000) * (1 + save.rank * 0.3), 10);
    game.money += cash; game.vaultCash += cash;
    flyCoins(_v.set(x, y, z), cash);
    banner(`金库 +${fmt(cash)}`);
  }
  sfx.coin();
  saveGame();
}

/* ---- market news, listings, contract modifiers ---- */
function rollNews() {
  const r = Math.random();
  if (r < 0.3) {
    const a = Math.floor(Math.random() * STYLES.length);
    let b2 = Math.floor(Math.random() * STYLES.length); if (b2 === a) b2 = (a + 3) % STYLES.length;
    return { type: 'style', styles: [a, b2], text: `今日砖石紧缺：${STYLES[a].country}、${STYLES[b2].country}风格建筑回收单价 +35%` };
  }
  if (r < 0.55) {
    const pool = ORDER.slice(1, RANKS[save.rank].tools);
    const t = pick(pool);
    return { type: 'sale', tool: t, text: `军火商清库存：本轮${TOOLS[t].name}半价（$${TOOLS[t].cost / 2}${TOOLS[t].perSec ? '/秒' : ''}）` };
  }
  if (r < 0.7) return { type: 'typhoon', text: '台风过境：楼体倒塌更猛烈，龙卷风持续 +3 秒' };
  if (r < 0.85) return { type: 'scrap', text: '废品价格上涨：所有建筑回收单价 +15%' };
  return { type: 'vault', text: '传闻老楼藏宝：本轮每栋楼多藏 2 个金库' };
}
function baseV(styleV, si) {
  let v = styleV * rand(0.85, 1.2);
  const nw = save.news;
  if (nw && nw.type === 'style' && nw.styles.includes(si)) v *= 1.35;
  if (nw && nw.type === 'scrap') v *= 1.15;
  return Math.round(v * 10) / 10;
}
function makeListing(opt = {}) {
  const rank = RANKS[save.rank];
  for (let tries = 0; tries < 40; tries++) {
    const pool = STYLES.map((_, i) => i).filter(i => !(opt.exclude && opt.exclude.has(i)));
    const si = opt.si ?? pool[Math.floor(Math.random() * pool.length)], seed = (Math.random() * 1e9) | 0;
    const g = opt.cluster ? generateCluster(seed) : generate(si, seed);
    if (!opt.cluster && (g.count > (opt.maxCount || rank.maxCount) || g.count < (opt.minCount || 0)) && tries < 39 && opt.si == null) continue;
    const v = baseV(g.style.v, opt.cluster ? -1 : si);
    const full = g.count * v;
    // the blocks alone barely pay the purchase back: profit comes from the bonus, vaults and saved tool money
    let price = full * rand(0.75, 0.85) * (opt.cluster ? 0.9 : 1);
    const l = { ...g, si, seed, v, bonusBase: roundTo(full * 0.35, 10), status: 'open', thumb: null,
      vaults: 1 + Math.floor(Math.random() * 3) + (save.news && save.news.type === 'vault' ? 2 : 0), pipes: 1 + (g.count > 2000 ? 1 : 0) };
    if (opt.mystery) {
      l.mystery = Math.random() < 0.5 ? 'fat' : 'hard';
      price *= 0.65;
      if (l.mystery === 'fat') l.vaults += 3;
      else { l.v = Math.round(l.v * 15) / 10; l.vaults = Math.max(4, l.vaults); }   // hard to chew, but rich
    }
    l.price = roundTo(price, 50);
    if (opt.maxPrice && l.price > opt.maxPrice && tries < 39) continue;
    if (opt.exclude && !opt.cluster) opt.exclude.add(si);
    return l;
  }
}
function makeWonderListing(idx) {
  const g = generateWonder(idx);
  const full = g.count * g.style.v;
  return { ...g, v: g.style.v, price: roundTo(full * 0.8, 50), bonusBase: roundTo(full * 0.5, 10), status: 'open', thumb: null, vaults: WONDERS[idx].vaults || 3, pipes: WONDERS[idx].pipes || 2, boss: true };
}
function refreshMarket(roll) {
  if (roll || !save.news) { save.news = rollNews(); game.freeRefresh = save.tech.network >= 1; }
  const rank = RANKS[save.rank];
  const cheap = Math.max(800, game.money * 0.85);
  const used = new Set();   // no two single buildings of the same style in one batch
  // a gentle first two jobs: small lots that leave plenty of money for tools
  const rookie = save.stats.contracts < 2 ? { minCount: 900, maxCount: 2100 } : {};
  const cheapR = save.stats.contracts < 2 ? Math.min(cheap, 3600) : cheap;
  const L = [];
  for (let n = 0; n < 2; n++) {
    let l = makeListing({ maxPrice: cheapR, exclude: used, ...rookie });
    for (let k = 0; k < 4 && l.price > cheapR; k++) l = makeListing({ maxPrice: cheapR, ...rookie });   // allow a repeat style if nothing small is left
    used.add(l.si);
    L.push(l);
  }
  while (L.length < 6 - rank.clusters) L.push(makeListing({ exclude: used, mystery: L.length === 3 && Math.random() < 0.45 }));
  for (let n = 0; n < rank.clusters; n++) L.push(makeListing({ cluster: true }));
  // 2–3 lots carry special contract terms
  const cand = L.filter(l => !l.mystery).sort(() => Math.random() - 0.5);
  const nMods = 2 + (Math.random() < 0.4 ? 1 : 0);
  for (let n = 0; n < nMods && n < cand.length; n++) {
    const l = cand[n], id = pick(Object.keys(MODS));
    l.mod = { id };
    if (id === 'protect' && l.cluster) {
      l.protectPart = Math.floor(Math.random() * l.parts.length);
      // the protected building pays nothing, so the lot is priced on the others only
      const keep = l.blocks.filter(b => b[4] !== l.protectPart).length;
      const k = keep / l.count;
      l.count = keep; l.price = roundTo(l.price * k, 50); l.bonusBase = roundTo(l.bonusBase * k, 10);
    }
  }
  L.sort((a, b) => a.price - b.price);
  if (!save.bosses.includes(save.rank)) L.unshift(makeWonderListing(save.rank));
  game.listings = L;
  saveGame();
  renderMarket();
}
function buyLot(idx) {
  const l = game.listings[idx];
  if (!l || l.status !== 'open') return;
  sfx.init();
  if (game.money < l.price) { noMoney(); return; }
  game.money -= l.price;
  save.pending = { price: l.price, earned: 0, name: l.name };
  l.status = 'won';
  floatMoney(-l.price);
  sfx.chime();
  saveGame();
  startContract(l);
}
function startContract(l) {
  hideModal();
  game.contract = l; game.earned = 0; game.spent = 0; game.vaultCash = 0; game.ending = 0;
  game.fever = 0; game.feverT = 0; game.grace = -1;
  if (save.rank >= 4 && !(save.tickets.orbital > 0)) save.tickets.orbital = 1;
  cdEl.querySelector('span').textContent = '倒计时';
  game.mode = 'play';
  document.body.classList.remove('mode-market');
  document.body.classList.add('mode-play');
  buildWorld(l);
  const mod = l.mod ? l.mod.id : null;
  game.v = l.v * incomeMult() * (mod === 'quiet' ? 1.5 : 1);
  game.countdown = mod === 'blitz' ? blitzLen() : -1;
  cdEl.hidden = game.countdown < 0;
  // frame the building
  const H = (l.maxH + 2) * S, R = l.maxR * S;
  controls.target.set(0, Math.min(H * 0.4, 9), 0);
  const dir = _v.set(-0.55, 0.42, 0.72).normalize();
  let dist = Math.max(30, Math.min(95, 20 + H * 1.25 + R * 0.9)) + (l.cluster ? 14 : 0);
  const a = innerWidth / innerHeight;
  if (a < 1.1) { dist = Math.min(140, dist * Math.min(1.8, 0.95 / a)); controls.target.y += 4; }
  camera.position.copy(controls.target).addScaledVector(dir, dist);
  controls.update();
  ctagEl.textContent = l.boss ? '世界奇观 · BOSS' : l.style.country; ctagEl.style.background = l.boss ? '#c9962f' : l.style.color;
  cnameEl.textContent = l.name;
  milestonesReset();
  updateDock();
  nudgeDock();
  startSonar();
  if (l.mystery) toast(l.mystery === 'fat' ? '揭晓：肥羊楼！到处是玻璃和金库' : '揭晓：硬骨头！浑身钢筋');
  else if (l.mod) toast(`${MODS[mod].name}：${MODS[mod].desc(l)}`);
  else toast(`买下「${l.name}」· 拆到 80% 开始 ${countdownLen()} 秒倒计时`);
  sfx.init();
}
function finishContract(reason) {
  if (game.mode !== 'play') return;
  game.mode = 'settle';
  stopLaser();
  sfx.cut();
  game.grace = -1;
  const l = game.contract, mod = l.mod ? l.mod.id : null;
  const pct = (1 - targetAlive / targetTotal) * 100;
  const tier = pct >= 99.5 ? { m: 3, t: '完美拆除' } : pct >= 90 ? { m: 1.8, t: '优秀' } : pct >= 80 ? { m: 1, t: '达标' } : { m: 0, t: '未达标' };
  let mult = tier.m, extra = 0, modRow = '';
  if (mod === 'protect') {
    const dmg = protTotal ? (1 - protAlive / protTotal) * 100 : 0;
    if (dmg > 5) { extra -= roundTo(l.price * 0.3, 10); modRow = `<tr><td>精准爆破失败 · 损坏 ${dmg.toFixed(1)}%</td><td class="neg">−${fmt(-extra)}</td></tr>`; }
    else if (pct >= 80) { mult *= 2; modRow = `<tr><td>精准爆破 · 保护对象损坏 ${dmg.toFixed(1)}%</td><td class="pos">奖励 ×2</td></tr>`; }
    else modRow = `<tr><td>保护完好（${dmg.toFixed(1)}%），但总进度未达 80%，没有翻倍</td><td>—</td></tr>`;
  } else if (mod === 'budget') {
    if (game.spent <= 150 && pct >= 80) { extra += 2000; modRow = `<tr><td>极限预算达成（${fmt(game.spent)}）</td><td class="pos">+$2,000</td></tr>`; }
    else modRow = `<tr><td>极限预算未达成（${fmt(game.spent)}）</td><td>—</td></tr>`;
  } else if (mod === 'blitz') {
    if (pct >= 80) { mult *= 2; modRow = '<tr><td>闪电强拆达成</td><td class="pos">奖励 ×2</td></tr>'; }
    else modRow = '<tr><td>闪电强拆未达 80%</td><td>—</td></tr>';
  } else if (mod === 'quiet') modRow = '<tr><td>静音环保 · 单价已 +50%</td><td>—</td></tr>';
  const bonus = Math.round(l.bonusBase * mult);
  // a penalty never pushes the balance below zero
  if (game.money + bonus + extra < 0) extra = -(game.money + bonus);
  game.money += bonus + extra;
  save.pending = null;
  const net = game.earned + game.vaultCash + bonus + extra - l.price - game.spent;
  // records
  const st = save.stats;
  st.contracts++; if (tier.m === 3) st.perfect++;
  st.earned += Math.max(0, game.earned + game.vaultCash + bonus + extra);
  let trophy = '';
  if (pct >= 80) {
    const h = (l.maxH + 1) * S;
    const ids = l.boss ? [] : l.cluster ? l.parts.map(q => STYLES.find(s2 => s2.title === q.title).id) : [l.style.id];
    for (const id of ids) st.styleH[id] = Math.max(st.styleH[id] || 0, h);
    if (l.boss && !save.bosses.includes(l.wonder)) { save.bosses.push(l.wonder); trophy = `<p class="trophy">获得奖杯「${l.name}」！${l.wonder === save.rank && save.rank < RANKS.length - 1 ? `现在可以去「公司升级」考取 ${RANKS[save.rank + 1].id} 级资质。` : ''}</p>`; }
  }
  saveGame();
  if (tier.m) sfx.chime(); else sfx.fail();
  showModal(tier.m ? `${tier.t}！` : '收工', `<p class="big">${l.name}</p>
    <div class="pct-big">${Math.floor(pct)}<small>%</small></div>
    <table class="sheet">
      <tr><td>买楼花费</td><td class="neg">−${fmt(l.price)}</td></tr>
      <tr><td>拆除收入</td><td class="pos">+${fmt(game.earned)}</td></tr>
      ${game.vaultCash ? `<tr><td>金库收获</td><td class="pos">+${fmt(game.vaultCash)}</td></tr>` : ''}
      <tr><td>工具花费</td><td class="neg">−${fmt(game.spent)}</td></tr>
      <tr><td>完成奖励 <span class="mult">×${mult}</span></td><td class="pos">+${fmt(bonus)}</td></tr>
      ${modRow}
      <tr class="tot"><td>净利润</td><td class="${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : '−'}${fmt(Math.abs(net))}</td></tr>
    </table>${trophy}
    <p class="note">${reason === 'time' ? '倒计时结束。' : reason === 'full' ? '一块不剩！' : '你提前收工了。'} 80% 拿 ×1 奖励，90% 拿 ×1.8，100% 拿 ×3。</p>`,
    [{ text: '回到拆迁市场', primary: true, fn: openMarket }]);
}
function openMarket() {
  hideModal();
  game.mode = 'market'; game.contract = null;
  document.body.classList.add('mode-market');
  document.body.classList.remove('mode-play', 'fever');
  showTab('market');
  refreshMarket(true);
}

/* ---- sonar sweep: shows where vaults and gas pipes hide ---- */
const sonarTex = {};
function sonarIcon(kind) {
  if (sonarTex[kind]) return sonarTex[kind];
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = kind === 'vault' ? '#ffd34d' : '#ff5a4a';
  x.strokeStyle = '#fff'; x.lineWidth = 6;
  x.beginPath();
  if (kind === 'vault') { x.moveTo(32, 6); x.lineTo(58, 32); x.lineTo(32, 58); x.lineTo(6, 32); x.closePath(); }
  else x.arc(32, 32, 16, 0, Math.PI * 2);
  x.fill(); x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return (sonarTex[kind] = t);
}
let sonar = null;
function startSonar() {
  if (sonar) { scene.remove(sonar.g); sonar = null; }
  const g = new THREE.Group();
  for (let b = 0; b < NB; b++) {
    if (BH[b] !== 3 && BH[b] !== 4) continue;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: sonarIcon(BH[b] === 3 ? 'vault' : 'pipe'), depthTest: false, transparent: true }));
    sp.position.set(BI[b] * S, BJ[b] * S + S / 2, BK[b] * S);
    sp.scale.setScalar(BH[b] === 3 ? 1.7 : 0.7);
    sp.renderOrder = 10;
    g.add(sp);
  }
  const wave = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: '#7fe0ff', transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide }));
  g.add(wave);
  scene.add(g);
  sonar = { g, wave, t: -1.0, dur: save.tech.network >= 2 ? 4.5 : 3 };
}
function updateSonar(dt) {
  if (!sonar) return;
  sonar.t += dt;
  const t = sonar.t;
  sonar.g.visible = t > 0;
  const k = Math.max(0, t) / 0.8;
  sonar.wave.scale.setScalar(2 + k * 26);
  sonar.wave.material.opacity = Math.max(0, 0.3 * (1 - k));
  const fade = t < sonar.dur - 0.6 ? 1 : Math.max(0, (sonar.dur - t) / 0.6);
  for (const sp of sonar.g.children) if (sp.isSprite) {
    sp.material.opacity = fade * (t < 0.4 ? t / 0.4 : 0.7 + 0.3 * Math.sin(t * 10));
    if (!alive[grid[gidx(cellI(sp.position.x), cellJ(sp.position.y), cellI(sp.position.z))] - 1] && grid[gidx(cellI(sp.position.x), cellJ(sp.position.y), cellI(sp.position.z))] === 0) sp.visible = false;
  }
  if (t > sonar.dur) { scene.remove(sonar.g); sonar = null; }
}

/* ---- fever and scrap magnet ---- */
function triggerFever() {
  game.fever = 0;
  game.feverT = 6;
  document.body.classList.add('fever');
  banner('狂热时间！工具全部免费 6 秒');
  updateDock();
  sfx.chime();
}
const glints = new Set();
const GOLD = new THREE.Color('#ffd34d');
const GOLD_COLS = ['#fff3b0', '#ffd34d', '#ffb21f'].map(c => new THREE.Color(c));
let scrapT = 0, autoT = 0, scraps = [];
function findScraps() {
  const stamp = (visit.stamp = (visit.stamp || 0) + 1), out = [];
  for (let b0 = 0; b0 < NB; b0++) {
    if (!alive[b0] || !BOWN[b0] || visit[b0] === stamp) continue;
    let qh = 0, qt = 0; queue[qt++] = b0; visit[b0] = stamp;
    while (qh < qt && qt <= 13) {
      const b = queue[qh++];
      for (const [a, c, e] of NBR6) {
        const i = BI[b] + a, j = BJ[b] + c, k = BK[b] + e;
        if (!inGrid(i, j, k)) continue;
        const id = grid[gidx(i, j, k)];
        if (id && BOWN[id - 1] && visit[id - 1] !== stamp) { visit[id - 1] = stamp; queue[qt++] = id - 1; }
      }
    }
    if (qt <= 12) out.push(Array.from(queue.subarray(0, qt)));
  }
  return out;
}
function updateMagnet(dt) {
  if (save.tech.magnet < 1 || game.countdown < 0 || game.mode !== 'play') {
    if (glints.size) { for (const b of glints) if (alive[b]) setStaticColor(b, BC[b]); glints.clear(); }
    return;
  }
  scrapT -= dt;
  if (scrapT <= 0) {
    scrapT = 0.5;
    for (const b of glints) if (alive[b]) setStaticColor(b, BC[b]);
    glints.clear();
    scraps = findScraps();
    for (const comp of scraps) for (const b of comp) glints.add(b);
  }
  const k = 0.35 + 0.35 * Math.sin(time * 9);
  for (const b of glints) if (alive[b] && !burning.has(b)) setStaticColor(b, _c2.copy(BC[b]).lerp(GOLD, k));
  if (save.tech.magnet >= 2) {
    autoT -= dt;
    if (autoT <= 0 && scraps.length) {
      autoT = 0.9;
      const comp = scraps.shift();
      for (const b of comp) if (alive[b]) {
        const x = BI[b] * S, y = BJ[b] * S + S / 2, z = BK[b] * S;
        for (let n = 0; n < 3; n++) sparks.emit(x, y, z, rand(-2, 2), rand(1, 4), rand(-2, 2), pick(GOLD_COLS), 0.3, 0.6, { grav: 8 });
        destroyBlock(b, rand(-1.5, 1.5), rand(2, 4), rand(-1.5, 1.5), false, 0, 0.14);
      }
      sfx.thud(); collapseDirty = true;
    }
  }
}

/* =========================================================================
   Offscreen renders: tool icons and market thumbnails
   ========================================================================= */
const aux = (() => {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.toneMapping = THREE.NeutralToneMapping;
  const sc = new THREE.Scene();
  sc.environment = skyEnv(r); sc.environmentIntensity = 0.7;
  sc.add(new THREE.HemisphereLight('#c9d6ff', '#f0dcc6', 1.0));
  const l = new THREE.DirectionalLight('#ffe1b3', 3.2); l.position.set(3, 5, 4); sc.add(l);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 400);
  function shoot(obj, w, h, dirv, pad = 1.02) {
    r.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix();
    sc.add(obj);
    const sph = new THREE.Box3().setFromObject(obj).getBoundingSphere(new THREE.Sphere());
    const fov = THREE.MathUtils.degToRad(15) * Math.min(1, cam.aspect);
    cam.position.copy(sph.center).add(dirv.clone().normalize().multiplyScalar(sph.radius / Math.sin(fov) * pad));
    cam.lookAt(sph.center);
    r.render(sc, cam);
    sc.remove(obj);
    return r.domElement.toDataURL('image/png');
  }
  return { shoot };
})();
function iconModel(t) {
  const g = new THREE.Group();
  if (t === 'hammer') { const h = makeHammer(2.0); h.rotation.set(-Math.PI / 2, 0, 0); h.position.y = -1; g.add(h); g.rotation.set(0, 0.5, -0.7); }
  if (t === 'bomb') { const b = makeBomb().g; b.rotation.z = -0.35; g.add(b); }
  if (t === 'ball') {
    const b = makeBall(); g.add(b);
    for (let n = 0; n < 4; n++) { const link = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.06, 8, 16), steelMat); link.position.y = 1.45 + n * 0.32; link.rotation.y = n % 2 ? Math.PI / 2 : 0; g.add(link); }
    const arc = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.12, 6, 32, 1.2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85 }));
    arc.position.set(0.3, 1.8, -0.4); arc.rotation.z = Math.PI + 0.55; g.add(arc);
    g.rotation.z = 0.3;
  }
  if (t === 'laser') {
    const u = makeUfo(); u.rotation.x = 0.35; g.add(u);
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.7, 1.8, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#ff8fe8', transparent: true, opacity: 0.6, depthWrite: false }));
    b.position.y = -1.3; g.add(b);
  }
  if (t === 'rocket') { for (let n = 0; n < 3; n++) { const r = makeRocket(); r.position.set(n * 0.55 - 0.55, n === 1 ? 0.3 : 0, 0); r.rotation.z = -0.5; g.add(r); } }
  if (t === 'meteor') {
    g.add(makeRock());
    [[0.9, 0.8, 0.55], [1.5, 1.4, 0.4], [2.0, 1.9, 0.28]].forEach(([x, y, s]) => {
      const f = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), std('#ffb347', { emissive: '#ff7a1f', emissiveIntensity: 0.8, flatShading: true }));
      f.position.set(x, y, 0); f.scale.setScalar(s); g.add(f);
    });
  }
  if (t === 'tornado') { const tw = makeTornado(); const im = std('#8fcfd8', { roughness: 0.6 }); tw.rings.forEach((r, i) => { r.material = im; r.position.x = Math.sin(i * 0.5) * 0.1 * i; }); g.add(tw.g); }
  if (t === 'hole') { const h = makeHole(); g.add(h.g); }
  if (t === 'orbital') {
    const sat = new THREE.Mesh(new THREE.BoxGeometry(1, 0.6, 0.6), std('#d7dbe8', { metalness: 0.4, roughness: 0.3 })); sat.position.y = 2;
    const pan = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.06, 0.7), std('#3a6fd8', { roughness: 0.3 })); pan.position.y = 2;
    const bm = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 2.4, 12), new THREE.MeshBasicMaterial({ color: '#7fd6ff' })); bm.position.y = 0.6;
    g.add(sat, pan, bm);
  }
  return g;
}
// thumbnail base: a little floating island slice (grass, soil band, rocky cone)
const thumbGround = (() => {
  const g = new THREE.Group();
  const top = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.3, 40), std('#8cc96a')); top.position.y = -0.15;
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.96, 0.7, 40), std('#c98d6b')); soil.position.y = -0.65;
  const rock = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 0.35, 1.6, 10), std('#a88d80', { flatShading: true })); rock.position.y = -1.8;
  g.add(top, soil, rock);
  return g;
})();
const shadowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(40,30,20,.55)'); gr.addColorStop(0.6, 'rgba(40,30,20,.25)'); gr.addColorStop(1, 'rgba(40,30,20,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const thumbShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
thumbShadow.position.y = 0.01;
function thumbFor(l) {
  const g = new THREE.Group();
  const matOf = sp => typeof sp === 'string' ? 0 : sp.h === 'steel' ? MAT_STEEL : sp.m;
  const counts = [0, 0, 0, 0];
  for (const b of l.blocks) counts[matOf(b[3])]++;
  const meshes = MATS.map((m, k) => new THREE.InstancedMesh(blockGeo, m, Math.max(1, counts[k])));
  const idx = [0, 0, 0, 0], m4 = new THREE.Matrix4(), c = new THREE.Color();
  for (const [i, j, k, spec] of l.blocks) {
    const mm = matOf(spec);
    m4.makeTranslation(i * S, j * S + S / 2, k * S);
    meshes[mm].setMatrixAt(idx[mm], m4);
    c.set(typeof spec === 'string' ? spec : spec.c); if (spec.k) c.multiplyScalar(spec.k);
    meshes[mm].setColorAt(idx[mm]++, c);
  }
  meshes.forEach((m, k) => { m.count = counts[k]; g.add(m); });
  const gr = thumbGround.clone(); gr.scale.set(l.maxR * S + 2, 1, l.maxR * S + 2); g.add(gr);
  const sh = thumbShadow.clone(); sh.scale.setScalar((l.maxR * S + 1.2) * 2); g.add(sh);
  const url = aux.shoot(g, 360, 270, new THREE.Vector3(-0.8, 0.55, 1));
  meshes.forEach(m => m.dispose());
  return url;
}

/* =========================================================================
   DOM / UI
   ========================================================================= */
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const moneyEl = $('money'), moneyVal = $('moneyVal');
const pctEl = $('pct'), barEl = $('bar'), earnEl = $('earn'), cdEl = $('cd'), cdNum = $('cdNum');
const ctagEl = $('ctag'), cnameEl = $('cname'), feverEl = $('feverBar'), modLineEl = $('modline');
const comboEl = $('combo'), comboN = $('comboN'), comboM = $('comboM'), mileEl = $('mile'), toastEl = $('toast');
const dock = $('dock'), listEl = $('list');
let mileT = 0;

const DOCK_TOOLS = [...ORDER, 'orbital'];
const iconURL = {};
dock.innerHTML = DOCK_TOOLS.map((t, n) => {
  const T = TOOLS[t];
  return `<button class="tool key" data-tool="${t}" style="--tc:${T.color};--td:${T.dark}">${n < 8 ? `<kbd>${n + 1}</kbd>` : ''}<img alt=""><span class="tn">${T.name}</span><span class="tp"></span><i class="badge"></i></button>`;
}).join('');
const toolBtns = [...dock.querySelectorAll('.tool')];
try { for (const b of toolBtns) b.querySelector('img').src = iconURL[b.dataset.tool] = aux.shoot(iconModel(b.dataset.tool), 160, 160, new THREE.Vector3(0.3, 0.35, 1)); }
catch (e) { console.warn('icon render failed', e); }
function updateDock() {
  for (const b of toolBtns) {
    const t = b.dataset.tool, tk = save.tickets[t] || 0;
    const lock = !unlocked(t) && t !== 'orbital';
    b.hidden = t === 'orbital' && !tk;
    b.classList.toggle('locked', lock && !tk);
    b.classList.toggle('banned', !!banned(t));
    const p = toolPrice(t);
    b.querySelector('.tp').textContent = t === 'orbital' ? '免费' : lock ? `${RANKS[rankOfTool(t)].id} 级解锁` : banned(t) ? '本单禁用' : `$${p}${TOOLS[t].perSec ? '/秒' : ''}`;
    b.classList.toggle('sale', p < TOOLS[t].cost);
    const bd = b.querySelector('.badge');
    bd.textContent = tk ? `券×${tk}` : lvl(t) ? '★'.repeat(lvl(t)) : '';
    bd.className = 'badge' + (tk ? ' tk' : lvl(t) ? ' lv' : '');
  }
}
function dockEdge() { dock.classList.toggle('more', dock.scrollWidth - dock.clientWidth - dock.scrollLeft > 8); }
dock.addEventListener('scroll', dockEdge, { passive: true });
addEventListener('resize', dockEdge);
function nudgeDock() {
  dockEdge();
  if (dock.scrollWidth > dock.clientWidth + 8 && !save.dockNudged) {
    save.dockNudged = true;
    setTimeout(() => { dock.scrollTo({ left: 90, behavior: 'smooth' }); setTimeout(() => dock.scrollTo({ left: 0, behavior: 'smooth' }), 650); }, 900);
  }
}
function setTool(t) {
  tool = t; stopLaser();
  toolBtns.forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  markerRing.material.color.set(TOOLS[t].color);
  markerFill.material.color.set(TOOLS[t].color);
  if (t === 'laser' && hover) ufo.position.set(hover.point.x, 20, hover.point.z);
}
toolBtns.forEach(b => b.addEventListener('click', () => { sfx.init(); sfx.click(); setTool(b.dataset.tool); }));
setTool('hammer');

/* ---- market / HQ / honour pages ---- */
function showTab(t) {
  game.tab = t;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  for (const id of ['market', 'hq', 'honor']) $('p-' + id).hidden = id !== t;
  $('newsbar').hidden = t !== 'market';
  if (t === 'market') renderMarket(); else if (t === 'hq') renderHQ(); else renderHonor();
}
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => { sfx.init(); sfx.click(); showTab(b.dataset.tab); }));
function renderHeader() {
  $('mMoney').textContent = fmt(game.money);
  $('rankChip').textContent = RANKS[save.rank].name;
}
function matTags(l) {
  if (l.tags) return l.tags;
  let wood = 0, steel = 0, glass = 0;
  for (const b of l.blocks) { const sp = b[3]; if (typeof sp === 'string') continue; if (sp.h === 'wood') wood++; else if (sp.h === 'steel') steel++; if (sp.m === 1) glass++; }
  const t = [];
  if (wood > l.count * 0.12) t.push(['wood', '易燃木构']);
  if (steel > 0) t.push(['steel', '含钢筋']);
  if (glass > l.count * 0.08) t.push(['glass', '多玻璃']);
  return (l.tags = t);
}
function maxNet(l, vShow) {
  const m = l.mod ? l.mod.id : null;
  return l.count * vShow + l.bonusBase * 3 * (m === 'protect' || m === 'blitz' ? 2 : 1) + (m === 'budget' ? 2000 : 0) - l.price;
}
function modChip(l) {
  if (!l.mod) return '';
  const M = MODS[l.mod.id];
  const dbl = l.mod.id === 'protect' || l.mod.id === 'blitz';
  return `<div class="mod" style="--mc:${M.color}"><b>${M.name}</b><span>${esc(M.desc(l))}</span><em>${M.reward}${dbl ? `：满分奖励 <s>${fmt(l.bonusBase * 3)}</s> <mark>${fmt(l.bonusBase * 6)}</mark>` : ''}</em></div>`;
}
function renderMarket() {
  renderHeader();
  $('news').textContent = save.news ? save.news.text : '';
  const open = game.listings.filter(l => l.status === 'open');
  const cheapest = Math.min(...open.map(l => l.price), Infinity);
  $('relief').hidden = !(game.money < 600 || (open.length && game.money < cheapest));
  $('refresh').innerHTML = !open.length || game.freeRefresh ? '刷新市场 <b>免费</b>' : '刷新市场 <b>$100</b>';
  listEl.innerHTML = game.listings.map((l, n) => {
    if (!l.thumb && !l.mystery) { try { l.thumb = thumbFor(l); } catch (e) { l.thumb = ''; } }
    const afford = game.money >= l.price;
    const vShow = l.v * incomeMult() * (l.mod && l.mod.id === 'quiet' ? 1.5 : 1);
    const net = maxNet(l, vShow);
    const tagHtml = l.mystery ? '<span class="mt q">材质未知</span>' : matTags(l).map(([k, t]) => `<span class="mt ${k}">${t}</span>`).join('');
    const bg = l.boss ? 'linear-gradient(#ffe7a6,#fff8e6)' : l.mystery ? '' : `linear-gradient(${l.cluster ? '#e6edf2' : l.style.bg || '#dfeaf2'},#fffaf3)`;
    const flags = l.boss ? '<span class="flag" style="background:#c9962f">世界奇观 · BOSS</span>'
      : l.mystery ? '<span class="flag" style="background:#45394a">神秘违建</span>'
      : l.cluster ? `<span class="flag" style="background:${l.style.color}">${l.style.country}</span>` + l.parts.map(q => `<span class="flag" style="background:${q.color}">${q.country}</span>`).join('')
      : `<span class="flag" style="background:${l.style.color}">${l.style.country}</span>`;
    const pic = l.mystery ? '<div class="cloth"><b>?</b><span>盖着黑布，进场才揭晓</span></div>' : (l.thumb ? `<img src="${l.thumb}" alt="">` : '');
    const vaultTxt = l.vaults ? `金库约 ${l.vaults}` : '';
    const stats = l.mystery
      ? `<p class="meta">占地约 ${roundTo(l.count, 100).toLocaleString()} 块 · 单价 ??? · 起拍价超低</p><p class="est">可能是满屋玻璃金库的肥羊，也可能是浑身钢筋的硬骨头（硬骨头单价更高、金库更多）</p>`
      : `<p class="meta">${l.count.toLocaleString()} 块 · 每块 $${vShow.toFixed(1)}${vaultTxt ? ' · ' + vaultTxt : ''}</p>`;
    return `<article class="lot ${l.status}${l.boss ? ' boss' : ''}${l.mystery ? ' myst' : ''}" data-i="${n}">
      <div class="pic" style="background:${bg}">${pic}<span class="flags">${flags}</span><span class="mtags">${tagHtml}</span></div>
      <div class="info">
        <h3>${esc(l.mystery ? '神秘违建' : l.name)}</h3>
        ${l.boss ? '<p class="bossnote">拆到 80% 获得奖杯，解锁下一级资质考试</p>' : ''}
        ${stats}
        ${modChip(l)}
        ${l.status === 'open' ? `
        <div class="price"><div><small>售价</small><b>${fmt(l.price)}</b></div>${l.mystery ? '<div class="net"><small>最高净赚</small><b>???</b></div>' : `<div class="net"><small>拆光最高净赚</small><b>+${fmt(net)}</b></div>`}</div>
        <button class="key go" data-act="buy" ${afford ? '' : 'disabled'}>${afford ? '买下并进场' : '余额不足'}</button>`
        : '<div class="closed">已售出</div>'}
      </div></article>`;
  }).join('');
}
listEl.addEventListener('click', e => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  if (btn.dataset.act === 'buy') buyLot(+btn.closest('.lot').dataset.i);
});
$('refresh').addEventListener('click', () => {
  sfx.init();
  const open = game.listings.some(l => l.status === 'open');
  if (open && !game.freeRefresh) { if (game.money < 100) { noMoney(); return; } game.money -= 100; }
  else if (open) game.freeRefresh = false;
  sfx.click(); refreshMarket(false);
});
$('reliefBtn').addEventListener('click', () => { sfx.init(); game.money += 3000; saveGame(); sfx.chime(); toast('拆迁补贴 +$3,000'); renderMarket(); });

function pips(n, max) { return `<span class="pips">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`; }
function renderHQ() {
  renderHeader();
  const r = save.rank, next = RANKS[r + 1];
  const bossDone = save.bosses.includes(r);
  let rankHtml = `<div class="rank card"><div><small>当前资质</small><h2>${RANKS[r].name}</h2>
    <p>可用工具：${ORDER.slice(0, RANKS[r].tools).map(t => TOOLS[t].name).join('、')}${RANKS[r].clusters ? ' · 可接建筑群' : ''}</p></div>`;
  if (next) {
    rankHtml += `<div class="next"><small>考取 ${next.id} 级资质</small>
      <ul><li class="${bossDone ? 'ok' : ''}">拆除本级奇观「${WONDERS[r].name}」到 80%</li><li class="${game.money >= next.cost ? 'ok' : ''}">考试费 ${fmt(next.cost)}</li></ul>
      <p class="unl">解锁：${next.perk ? next.perk + ' · ' : ''}${ORDER.slice(RANKS[r].tools, next.tools).map(t => TOOLS[t].name).join('、') || '更大的楼'}${next.clusters > RANKS[r].clusters ? ' · 更多建筑群' : ''} · 新奇观「${WONDERS[r + 1].name}」</p>
      <button class="key go" data-rank="1" ${bossDone && game.money >= next.cost ? '' : 'disabled'}>考取 ${next.id} 级</button></div>`;
  } else rankHtml += `<div class="next"><small>最高资质</small><p>你已经是天灾级拆迁公司了。${save.bosses.includes(r) ? '巴别塔也拆过了！' : `还差最后的奇观「${WONDERS[r].name}」。`}</p></div>`;
  rankHtml += '</div>';
  const techHtml = Object.entries(TECH).map(([k, T]) => {
    const l = save.tech[k], max = l >= T.max;
    return `<div class="up card" data-card="tech-${k}"><h3>${T.name} ${pips(l, T.max)}</h3><p>${T.desc(l)}</p>
      ${max ? '<p class="maxed">已满级</p>' : `<p class="nx">下一级：${T.desc(l + 1)}</p><button class="key go" data-tech="${k}" ${game.money >= T.costs[l] ? '' : 'disabled'}>升级 ${fmt(T.costs[l])}</button>`}</div>`;
  }).join('');
  const hiddenTools = ORDER.filter(t => !unlocked(t));
  const toolHtml = ORDER.filter(t => unlocked(t)).map(t => {
    const U = TOOL_UP[t], l = lvl(t), max = l >= 2;
    const nxt = l < 1 ? '强化：作用范围 +25%' : `质变改装「${U.special}」：${U.sdesc}`;
    return `<div class="up card tool-up" data-card="tool-${t}"><img src="${iconURL[t] || ''}" alt=""><div><h3>${TOOLS[t].name} ${pips(l, 2)}</h3>
      <p>${l >= 2 ? `「${U.special}」：${U.sdesc}` : l ? '已强化：作用范围 +25%' : '原厂型号'}</p>
      ${max ? '<p class="maxed">已满级</p>' : `<p class="nx">下一级：${nxt}</p><button class="key go" data-tool-up="${t}" ${game.money >= U.costs[l] ? '' : 'disabled'}>改装 ${fmt(U.costs[l])}</button>`}</div></div>`;
  }).join('') + (hiddenTools.length ? `<div class="up card more"><p>还有 ${hiddenTools.length} 种重型工具（${hiddenTools.map(t => TOOLS[t].name).join('、')}），考取更高资质后在这里改装。</p></div>` : '');
  const tk = Object.entries(save.tickets).filter(([, n]) => n > 0);
  $('p-hq').innerHTML = rankHtml +
    `<h2 class="sec">公司科技</h2><div class="ups">${techHtml}</div>
     <h2 class="sec">工具改装 <small>强化 → 质变改装</small></h2><div class="ups">${toolHtml}</div>
     <h2 class="sec">轨道炮呼叫券 <small>从金库里开出，现场按 9 呼叫</small></h2>
     <p class="tickets">${tk.length ? tk.map(([t, n]) => `<span>${TOOLS[t].name} ×${n}</span>`).join('') : '还没有，砸开楼里的金色保险柜试试'}</p>`;
}
$('p-hq').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  sfx.init();
  let cost = 0, sel = '';
  if (b.dataset.rank) { const next = RANKS[save.rank + 1]; cost = next.cost; save.rank++; banner(`考取 ${next.name}！`); sfx.chime(); sel = '.rank'; }
  if (b.dataset.tech) { const k = b.dataset.tech; cost = TECH[k].costs[save.tech[k]]; save.tech[k]++; sfx.coin(); sel = `[data-card="tech-${k}"]`; }
  if (b.dataset.toolUp) { const t = b.dataset.toolUp; cost = TOOL_UP[t].costs[lvl(t)]; save.tools[t] = lvl(t) + 1; sfx.coin(); if (lvl(t) === 2) banner(`解锁「${TOOL_UP[t].special}」！`); sel = `[data-card="tool-${t}"]`; }
  game.money -= cost;
  floatMoney(-cost);
  saveGame(); updateDock(); renderHQ();
  const card = sel && $('p-hq').querySelector(sel);
  if (card) { card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop'); }
  if (b.dataset.rank) refreshMarket(false);
});
function renderHonor() {
  renderHeader();
  const st = save.stats;
  const big = [['累计拆除方块', st.blocks.toLocaleString()], ['完成合同', st.contracts], ['完美拆除', st.perfect], ['最高连碎', st.bestCombo.toLocaleString()], ['累计进账', fmt(st.earned)], ['砸开金库', st.vaults]];
  const styles = STYLES.map(s2 => `<li><span class="flag" style="background:${s2.color}">${s2.country}</span><b>${s2.title}</b><em>${st.styleH[s2.id] ? `最高拆过 ${st.styleH[s2.id].toFixed(1)} 米` : '还没拆过'}</em></li>`).join('');
  const wonders = WONDERS.map((w, i) => `<li class="${save.bosses.includes(i) ? 'got' : ''}"><svg viewBox="0 0 24 24"><path d="M7 3h10v3a5 5 0 0 1-10 0zM5 4H3v2a4 4 0 0 0 4 4M19 4h2v2a4 4 0 0 1-4 4M12 11v5M8 21h8l-1-5H9z"/></svg><b>${w.name}</b><em>${save.bosses.includes(i) ? '已获得' : `${RANKS[i].id} 级奇观`}</em></li>`).join('');
  const sets = CURIO_SETS.map(cs => {
    const done = cs.items.every(x => save.curios.includes(x));
    return `<div class="set card"><h3 style="color:${cs.color}">${cs.name} ${done ? '<span class="done">已集齐 · 收益 +10%</span>' : `<small>${cs.items.filter(x => save.curios.includes(x)).length}/6 · 集齐收益 +10%</small>`}</h3>
      <ul>${cs.items.map(x => `<li class="${save.curios.includes(x) ? 'got' : ''}" style="--cc:${cs.color}">${save.curios.includes(x) ? x : '？？？'}</li>`).join('')}</ul></div>`;
  }).join('');
  $('p-honor').innerHTML = `<div class="statgrid">${big.map(([k, v]) => `<div class="card"><small>${k}</small><b>${v}</b></div>`).join('')}</div>
    <h2 class="sec">世界奇观奖杯</h2><ul class="trophies">${wonders}</ul>
    <h2 class="sec">古董收藏 <small>从楼里的金库开出</small></h2><div class="sets">${sets}</div>
    <h2 class="sec">八国建筑纪录</h2><ul class="records">${styles}</ul>`;
}

$('leave').addEventListener('click', () => {
  if (game.mode !== 'play') return;
  const pct = (1 - targetAlive / targetTotal) * 100;
  if (pct >= 80) { finishContract('early'); return; }
  showModal('现在收工？', `<p>当前进度 <b>${Math.floor(pct)}%</b>，还没到 80%，收工将<b>拿不到完成奖励</b>。已拆的收入照常保留。</p>`,
    [{ text: '继续拆', primary: true, fn: hideModal }, { text: '确定收工', fn: () => { hideModal(); finishContract('early'); } }]);
});
const sndBtn = $('snd');
function toggleSound() { sfx.init(); sfx.setEnabled(!sfx.enabled); sndBtn.classList.toggle('muted', !sfx.enabled); }
sndBtn.addEventListener('click', toggleSound);

function showModal(title, html, btns) {
  $('mTitle').textContent = title;
  $('mBody').innerHTML = html;
  const box = $('mBtns'); box.innerHTML = '';
  for (const b of btns) {
    const el = document.createElement('button');
    el.className = 'key' + (b.primary ? ' primary' : '');
    el.textContent = b.text;
    el.addEventListener('click', b.fn);
    box.appendChild(el);
  }
  $('modal').classList.add('show');
}
function hideModal() { $('modal').classList.remove('show'); }
let toastT = 0;
function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('show'); toastT = 2.2; }
// coins fly from the demolition spot into the wallet, which then bounces
function flyCoins(world, amount) {
  const p = world.clone().project(camera);
  if (p.z > 1) return;
  const sx = (p.x * 0.5 + 0.5) * innerWidth, sy = (-p.y * 0.5 + 0.5) * innerHeight;
  const r = moneyEl.getBoundingClientRect(), tx = r.left + 26, ty = r.top + r.height / 2;
  const n = Math.min(10, 3 + Math.floor(amount / 150));
  for (let k = 0; k < n; k++) {
    const c = document.createElement('i');
    c.className = 'coin';
    document.body.appendChild(c);
    const ox = rand(-40, 40), oy = rand(-40, 20);
    const anim = c.animate([
      { transform: `translate(${sx}px,${sy}px) scale(.6)`, opacity: 0 },
      { transform: `translate(${sx + ox}px,${sy + oy}px) scale(1.1)`, opacity: 1, offset: 0.25 },
      { transform: `translate(${tx}px,${ty}px) scale(.7)`, opacity: 1 },
    ], { duration: 700 + k * 45, easing: 'cubic-bezier(.5,0,.6,1)' });
    anim.onfinish = () => {
      c.remove();
      if (k === n - 1) { moneyEl.classList.remove('bump'); void moneyEl.offsetWidth; moneyEl.classList.add('bump'); floatMoney(amount); }
    };
  }
}
function floatMoney(amount) {
  const el = document.createElement('span');
  el.className = 'fm ' + (amount < 0 ? 'neg' : 'pos');
  el.textContent = (amount < 0 ? '−' : '+') + fmt(Math.abs(amount));
  moneyEl.appendChild(el);
  setTimeout(() => el.remove(), 1000);
}

/* =========================================================================
   Input
   ========================================================================= */
const mouse = new THREE.Vector2(), raycaster = new THREE.Raycaster();
let hasMouse = false, hover = null;
const pointers = new Set();
function setMouse(e) {
  const r = canvas.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  hasMouse = true;
}
function pickHit() { raycaster.setFromCamera(mouse, camera); return raycast(raycaster.ray); }
// returns true if the tool may fire now (and pays for it)
function payFor(t) {
  const tk = save.tickets[t] || 0;
  if (t === 'orbital') { if (!tk) return false; save.tickets.orbital--; updateDock(); saveGame(); return true; }
  if (!unlocked(t) && !tk) { toast(`${RANKS[rankOfTool(t)].id} 级资质才能使用${TOOLS[t].name}`); sfx.fail(); return false; }
  if (banned(t)) { toast('静音环保合同：本单禁用这个工具'); sfx.fail(); return false; }
  if (game.feverT > 0) return true;
  if (tk && !TOOLS[t].perSec) { save.tickets[t]--; toast(`用掉一张免费券：${TOOLS[t].name}`); updateDock(); saveGame(); return true; }
  if (TOOLS[t].perSec) { if (game.money >= 1) return true; noMoney(); return false; }
  return charge(toolPrice(t));
}
canvas.addEventListener('pointerdown', e => {
  pointers.add(e.pointerId);
  sfx.init();
  if (e.button !== 0 || pointers.size > 1) { stopLaser(); return; }
  if (game.mode !== 'play' || game.grace >= 0) return;
  setMouse(e);
  hideHint();
  if (tool === 'laser') { if (payFor('laser')) laserOn = true; return; }
  const hit = pickHit();
  if (!hit) return;
  if (!payFor(tool)) return;
  USE[tool](hit);
  if (tool === 'orbital' && !(save.tickets.orbital > 0)) setTool('hammer');
});
canvas.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || pointers.size <= 1) setMouse(e); });
addEventListener('pointerup', e => { pointers.delete(e.pointerId); if (e.button === 0 || e.pointerType !== 'mouse') stopLaser(); });
addEventListener('pointercancel', e => { pointers.delete(e.pointerId); stopLaser(); });
canvas.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hasMouse = false; });
addEventListener('blur', stopLaser);
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '8' && game.mode === 'play') { sfx.init(); setTool(ORDER[+k - 1]); }
  else if (k === '9' && game.mode === 'play' && save.tickets.orbital > 0) setTool('orbital');
  else if (k === 'm') toggleSound();
});
const hintEl = $('hint');
let hintHidden = false;
function hideHint() { if (!hintHidden) { hintHidden = true; setTimeout(() => { hintEl.style.opacity = '0'; }, 8000); } }
function updatePointScale() {
  sparks.mat.uniforms.uScale.value = renderer.getPixelRatio() * innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
}
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  updatePointScale();
});
updatePointScale();

/* =========================================================================
   HUD
   ========================================================================= */
const milestones = [{ at: 80, text: '达标！倒计时开始' }, { at: 90, text: '优秀 · 奖励 ×1.8' }, { at: 100, text: '完美拆除 · 奖励 ×3' }];
function milestonesReset() {
  milestones.forEach(m => { m.hit = false; });
  document.querySelectorAll('.tick').forEach(t => t.classList.remove('hit'));
  shownPct = -1;
}
let shownPct = -1, comboShown = 0, shownMoney = game.money, poorT = 0, saveT = 0, clankT = 0, lastSteel = 0;
function updateHud(dt) {
  shownMoney += (game.money - shownMoney) * Math.min(1, dt * 10);
  if (Math.abs(game.money - shownMoney) < 0.5) shownMoney = game.money;
  moneyVal.textContent = fmt(shownMoney);
  saveT -= dt; if (saveT <= 0) { saveT = 2; saveGame(); }
  noMoneyCd -= dt; clankT -= dt;
  if (steelHit > lastSteel && clankT <= 0) { clankT = 0.15; sfx.clank(); if (game.mode === 'play' && Math.random() < 0.15) toast('钢筋太硬！用激光、铁球或黑洞'); }
  lastSteel = steelHit;
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) toastEl.classList.remove('show'); }
  if (mileT > 0) { mileT -= dt; if (mileT <= 0) mileEl.classList.remove('show'); }
  poorT -= dt;
  if (poorT <= 0) { poorT = 0.25; toolBtns.forEach(b => b.classList.toggle('poor', game.feverT <= 0 && !(save.tickets[b.dataset.tool] > 0) && game.money < toolPrice(b.dataset.tool))); }
  if (game.mode !== 'play' && game.mode !== 'settle') return;

  const raw = targetTotal ? (1 - targetAlive / targetTotal) * 100 : 0;
  const pct = raw >= 99.5 ? 100 : Math.floor(raw);
  if (pct !== shownPct) {
    shownPct = pct; pctEl.textContent = pct + '%'; barEl.style.width = pct + '%';
    for (const m of milestones) if (!m.hit && raw >= Math.min(m.at, 99.5)) {
      m.hit = true;
      document.querySelector(`.tick[data-at="${m.at}"]`)?.classList.add('hit');
      banner(m.at === 80 && game.contract && game.contract.mod && game.contract.mod.id === 'blitz' ? '达标！奖励 ×2 已锁定' : m.text);
      sfx.chime();
    }
  }
  earnEl.textContent = fmt(game.earned + game.vaultCash);
  feverEl.style.width = (game.feverT > 0 ? game.feverT / 6 * 100 : game.fever) + '%';
  // contract condition line
  const l = game.contract, mod = l && l.mod ? l.mod.id : null;
  modLineEl.hidden = !mod;
  if (mod === 'protect') {
    const dmg = protTotal ? (1 - protAlive / protTotal) * 100 : 0;
    modLineEl.innerHTML = `精准爆破 · 保护对象损坏 <b class="${dmg > 5 ? 'neg' : 'pos'}">${dmg.toFixed(1)}%</b> / 5%`;
  } else if (mod === 'budget') modLineEl.innerHTML = `极限预算 · 已花 <b class="${game.spent > 150 ? 'neg' : 'pos'}">${fmt(game.spent)}</b> / $150`;
  else if (mod === 'quiet') modLineEl.innerHTML = '静音环保 · 单价 +50% · 禁用爆破类';
  else if (mod === 'blitz') modLineEl.innerHTML = '闪电强拆 · 拆到 80% 奖励 ×2';
  if (game.mode === 'play') {
    if (game.feverT > 0) { game.feverT -= dt; if (game.feverT <= 0) document.body.classList.remove('fever'); }
    else if (game.fever >= 100) triggerFever();
    if (combo > save.stats.bestCombo) save.stats.bestCombo = combo;
    if (raw >= 80 && game.countdown < 0) { game.countdown = countdownLen(); cdEl.hidden = false; }
    if (game.countdown >= 0) {
      cdEl.hidden = false;
      hintEl.style.opacity = '0';
      const before = Math.ceil(game.countdown);
      game.countdown = Math.max(0, game.countdown - dt);
      const now = Math.ceil(game.countdown);
      cdNum.textContent = now;
      cdEl.classList.toggle('urgent', game.countdown <= 5);
      if (now !== before && now <= 5) sfx.tick();
      if (game.countdown <= 0 && game.grace < 0) { game.grace = 2; stopLaser(); cdEl.querySelector('span').textContent = '收尾中'; }
    }
    if (game.grace >= 0) {
      game.grace -= dt;
      const busy = meteors.length || rockets.length || bombs.length || pendingBlasts.length || balls.length || holes.length;
      if (!busy || game.grace <= 0) finishContract('time');
    }
    if (raw >= 99.5) { game.ending += dt; if (game.ending > 1.5) finishContract('full'); }
  }
  comboT -= dt;
  if (comboT <= 0) { combo = 0; comboMoney = 0; comboEl.classList.remove('show'); comboShown = 0; }
  else if (combo >= 25 && combo !== comboShown) {
    comboShown = combo;
    comboN.textContent = combo; comboM.textContent = '+' + fmt(comboMoney);
    comboEl.classList.add('show');
    comboN.animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 180, easing: 'ease-out' });
  }
}

/* =========================================================================
   Clouds, shake, main loop
   ========================================================================= */
let trauma = 0;
function shake(a) { trauma = Math.min(1.3, trauma + a); }
const shakeOff = new THREE.Vector3();
const clouds = [];
{
  const cMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, emissive: '#fff6ee', emissiveIntensity: 0.35 });
  const cGeo = new RoundedBoxGeometry(1, 1, 1, 1, 0.12);
  const m4 = new THREE.Matrix4();
  const make = (r0, r1, yLo, yHi, size) => {
    const cells = [];
    const L = 4 + Math.floor(Math.random() * 5), D = 2 + Math.floor(Math.random() * 3);
    for (let a = -L; a <= L; a++) for (let b = -D; b <= D; b++) for (let c = 0; c < 3; c++) {
      const e = (a / L) ** 2 + (b / D) ** 2 + (c / 2.2) ** 2;
      if (e < 1 - Math.random() * 0.35) cells.push([a, c, b]);
    }
    const im = new THREE.InstancedMesh(cGeo, cMat, cells.length);
    cells.forEach(([a, c, b], n) => { m4.makeTranslation(a, c, b); im.setMatrixAt(n, m4); });
    im.scale.setScalar(size);
    const g = new THREE.Group(); g.add(im);
    g.userData = { a: rand(0, Math.PI * 2), r: rand(r0, r1), y: rand(yLo, yHi), sp: rand(0.006, 0.016) * (Math.random() < 0.5 ? 1 : -1) };
    scene.add(g); clouds.push(g);
  };
  for (let n = 0; n < 7; n++) make(24, 44, -24, -9, rand(0.7, 1.0));   // drifting under the island
  for (let n = 0; n < 5; n++) make(76, 100, 12, 30, rand(1.1, 1.5));   // high and far, never near the camera
  for (let n = 0; n < 8; n++) make(60, 95, -20, 30, rand(1.2, 1.8));   // far away
}

let time = 0;
function step(dt) {
  time += dt;
  hover = hasMouse && game.mode === 'play' ? pickHit() : null;
  if (hover && (tool !== 'laser' || !laserOn)) {
    marker.visible = true;
    const ground = tool === 'tornado' || tool === 'orbital';
    if (ground) { marker.position.set(hover.point.x, 0.05, hover.point.z); marker.quaternion.setFromUnitVectors(_v.set(0, 0, 1), UP); }
    else { marker.position.copy(hover.point).addScaledVector(hover.normal, 0.03); marker.quaternion.setFromUnitVectors(_v.set(0, 0, 1), hover.normal); }
    aimColumn.visible = tool === 'orbital';
    if (aimColumn.visible) aimColumn.position.set(hover.point.x, 0, hover.point.z);
    marker.scale.setScalar(toolR(tool) * (tool === 'bomb' && lvl('bomb') >= 2 ? 1.6 : 1) * (1 + 0.04 * Math.sin(time * 6)));
  } else { marker.visible = false; aimColumn.visible = false; }

  updateHammers(dt); updateBombs(dt); updatePendingBlasts(dt); updateBalls(dt); updateRockets(dt);
  updateLaser(dt, hover, time); updateMeteors(dt, time); updateTornados(dt, time); updateHoles(dt, time);
  updateFire(dt); updateMagnet(dt); updateSonar(dt);

  collapseCd -= dt;
  if (collapseDirty && collapseCd <= 0) { collapseDirty = false; collapseCd = 0.07; collapseCheck(); }
  if (glassBroken > lastGlass) sfx.glass(glassBroken - lastGlass);
  lastGlass = glassBroken;

  updateDebris(dt);
  sparks.update(dt, time); puffs.update(dt);
  for (let n = fx.length - 1; n >= 0; n--) if (!fx[n](dt)) fx.splice(n, 1);
  flashLevel *= Math.exp(-dt * 9);
  flashLight.intensity = flashLevel;

  for (const [b, a] of staticAnims) {
    a.t += dt;
    if (a.t < 0) continue;
    const k = Math.min(1, a.t / 0.38);
    setStatic(b, Math.max(0, easeOutBack(k)));
    if (k >= 1) staticAnims.delete(b);
  }
  for (const [b, t] of flashes) {
    const nt = t - dt;
    if (nt <= 0 || !alive[b]) { flashes.delete(b); setStaticColor(b, BC[b]); continue; }
    flashes.set(b, nt);
    setStaticColor(b, _c2.copy(BC[b]).lerp(WHITE, Math.min(1, nt / 0.16) * 0.85));
  }
  for (const d of decals) { d.userData.t += dt; const s = d.userData.r * 2.3 * (d.userData.t < 0.25 ? Math.max(0.01, easeOutBack(d.userData.t / 0.25)) : 1); d.scale.set(s, 1, s); }
  staticMeshes.forEach((m, g) => {
    if (staticDirty[g]) { m.instanceMatrix.needsUpdate = true; staticDirty[g] = false; }
    if (colorDirty[g]) { m.instanceColor.needsUpdate = true; colorDirty[g] = false; }
  });
  const storm = save.news && save.news.type === 'typhoon' && game.mode === 'play';
  sun.intensity += ((storm ? 1.9 : 3.0) - sun.intensity) * Math.min(1, dt * 2);
  stormK += ((storm ? 1 : 0) - stormK) * Math.min(1, dt * 1.5);
  for (const k of ['top', 'mid', 'hor', 'bot']) skyMat.uniforms[k].value.lerpColors(SKY_CLEAR[k], SKY_STORM[k], stormK);
  for (const c of clouds) {
    const u = c.userData; u.a += u.sp * dt * (storm ? 9 : 1);
    c.position.set(Math.cos(u.a) * u.r, u.y + Math.sin(time * 0.4 + u.r) * 0.4, Math.sin(u.a) * u.r);
    c.rotation.y = -u.a;
  }
  for (const f of floaters) f.position.y = f.userData.y0 + Math.sin(time * 0.8 + f.userData.bob) * 0.35;
  if (protectBox) {
    const u = protectBox.userData;
    u.ring.material.opacity = 0.55 + 0.4 * Math.sin(time * 4);
    u.sign.position.y = u.y0 + Math.sin(time * 2) * 0.15;
    u.sign.visible = protAlive > 0;
  }
  updateHud(dt);
}
const clock = new THREE.Timer();
function frame() {
  clock.update();
  const dt = Math.min(clock.getDelta(), 1 / 30);
  step(dt);
  if (game.mode === 'market') controls.autoRotate = true; else controls.autoRotate = false;
  controls.autoRotateSpeed = 0.6;
  controls.update();
  trauma = Math.max(0, trauma - dt * 1.7);
  const sh = trauma * trauma * 0.55;
  shakeOff.set(rand(-1, 1) * sh, rand(-1, 1) * sh, rand(-1, 1) * sh);
  camera.position.add(shakeOff);
  composer.render();
  camera.position.sub(shakeOff);
  requestAnimationFrame(frame);
}
// test hooks
window.__sim = n => { for (let k = 0; k < n; k++) step(1 / 60); };
window.__game = game;
window.__save = save;
window.__start = (o = {}) => {
  const l = o.wonder != null ? makeWonderListing(o.wonder) : makeListing(o);
  if (o.mod) { l.mod = { id: o.mod }; if (o.mod === 'protect' && l.cluster) l.protectPart = 0; }
  startContract(l);
  return [l.name, l.count, l.vaults, pipes.length, protTotal, BH.filter(h => h === 1).length, BH.filter(h => h === 2).length];
};
window.__use = (t, x, y, z) => { USE[t]({ point: new THREE.Vector3(x, y, z), normal: new THREE.Vector3(0, 1, 0) }); };

// start: show the island with a preview building behind the market
{
  buildWorld(generate(Math.floor(Math.random() * STYLES.length), (Math.random() * 1e9) | 0));
  targetTotal = targetAlive = 0;
}
updateDock();
if (save.pending) {
  // last contract was interrupted (page reloaded): give back the purchase money not yet earned back
  const back = Math.max(0, Math.round(save.pending.price - (save.pending.earned || 0)));
  game.money += back;
  setTimeout(() => toast(`上次「${save.pending ? save.pending.name : ''}」中途离开，已退还未回本的买楼款 ${fmt(back)}`), 400);
  setTimeout(() => { save.pending = null; saveGame(); }, 500);
}
refreshMarket(!save.news);
document.body.classList.add('mode-market');
showTab('market');
const loadEl = $('load');
loadEl.style.opacity = '0';
setTimeout(() => loadEl.remove(), 600);
frame();
