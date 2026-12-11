import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createAudio } from './audio.js';

/* =========================================================================
   Constants & voxel grid
   ========================================================================= */
const S = 0.5;                 // block size (world units)
const GW = 128, GH = 96, OFF = 64;
const ISLAND_R = 14;
const GRAV = 24;
const MAXD = 6000;             // max flying / resting debris pieces
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];

const grid = new Int32Array(GW * GW * GH);            // block index + 1, 0 = empty
const gidx = (i, j, k) => (i + OFF) + (k + OFF) * GW + j * GW * GW;
const inGrid = (i, j, k) => i >= -OFF && i < OFF && k >= -OFF && k < OFF && j >= 0 && j < GH;
const cellI = x => Math.floor(x / S + 0.5);
const cellJ = y => Math.floor(y / S);
function solidAt(x, y, z) {
  const i = cellI(x), j = cellJ(y), k = cellI(z);
  return inGrid(i, j, k) && grid[gidx(i, j, k)] > 0;
}

/* =========================================================================
   Renderer / scene / camera
   ========================================================================= */
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#ffe6ef', 80, 190);

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 1000);
camera.position.set(-30, 25, 42);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 5.5, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enablePan = false;
controls.minDistance = 14;
controls.maxDistance = 80;
controls.maxPolarAngle = 1.48;
controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
// portrait screens: start further back so the whole island fits
{
  const a = innerWidth / innerHeight;
  if (a < 1.1) {
    controls.maxDistance = 120;
    camera.position.sub(controls.target).multiplyScalar(Math.min(1.9, 0.95 / a)).add(controls.target);
  }
}
controls.update();

// Sky dome
{
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color('#5fb0ff') }, mid: { value: new THREE.Color('#b8e0ff') },
      hor: { value: new THREE.Color('#ffe4ee') }, bot: { value: new THREE.Color('#d6c8ff') },
    },
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top, mid, hor, bot; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c;
        if (h > 0.22) c = mix(mid, top, smoothstep(0.22, 0.85, h));
        else if (h > 0.0) c = mix(hor, mid, smoothstep(0.0, 0.22, h));
        else c = mix(hor, bot, smoothstep(0.0, -0.45, h));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), mat));
}

// Lights
scene.add(new THREE.HemisphereLight('#e4f1ff', '#ffd9c4', 1.8));
const sun = new THREE.DirectionalLight('#fff0dc', 2.4);
sun.position.set(16, 30, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 80 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
sun.shadow.radius = 3;
scene.add(sun);
const flashLight = new THREE.PointLight('#ffb36b', 0, 40, 1.4);
scene.add(flashLight);
let flashLevel = 0;

const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0, ...o });

/* =========================================================================
   Island & decoration (not destructible)
   ========================================================================= */
const floaters = [];
{
  const g = new THREE.Group();
  const add = (geo, mat, y, shadow = true) => {
    const m = new THREE.Mesh(geo, mat); m.position.y = y; m.receiveShadow = shadow; m.castShadow = false; g.add(m); return m;
  };
  add(new THREE.CylinderGeometry(ISLAND_R, ISLAND_R, 0.7, 72), std('#93dc6e'), -0.35);
  add(new THREE.CylinderGeometry(ISLAND_R + 0.08, ISLAND_R - 0.4, 0.55, 72), std('#7cc85a'), -0.97, false);
  add(new THREE.CylinderGeometry(ISLAND_R - 0.4, ISLAND_R - 2, 2.2, 56), std('#f0b585', { flatShading: true }), -2.34, false);
  add(new THREE.CylinderGeometry(ISLAND_R - 2, ISLAND_R - 5, 2.6, 44), std('#d99870', { flatShading: true }), -4.74, false);
  add(new THREE.CylinderGeometry(ISLAND_R - 5, 1.2, 9, 14), std('#b9877a', { flatShading: true }), -10.5, false);

  // plaza & paths
  const stone = std('#f6ead8');
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(3.2, 40), stone);
  plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.012; plaza.receiveShadow = true; g.add(plaza);
  for (const [w, d, x, z, r] of [[22, 1.6, 0, 0, 0], [1.6, 24, 0, 0, 0]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), stone);
    p.rotation.x = -Math.PI / 2; p.rotation.z = r; p.position.set(x, 0.01, z); p.receiveShadow = true; g.add(p);
  }
  // flowers
  const fGeo = new THREE.SphereGeometry(0.12, 8, 6);
  const fMat = std('#ffffff');
  const flowers = new THREE.InstancedMesh(fGeo, fMat, 140);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  for (let n = 0; n < 140; n++) {
    let x, z;
    do { const a = rand(0, Math.PI * 2), r = Math.sqrt(rand(0.02, 1)) * (ISLAND_R - 0.8); x = Math.cos(a) * r; z = Math.sin(a) * r; }
    while (Math.abs(x) < 1.1 || Math.abs(z) < 1.1 || Math.hypot(x, z) < 3.6);
    m4.makeTranslation(x, 0.1, z);
    flowers.setMatrixAt(n, m4);
    flowers.setColorAt(n, col.set(pick(['#ffffff', '#ffd35c', '#ff9cc0', '#c7b2ff', '#ffffff'])));
  }
  flowers.receiveShadow = true;
  g.add(flowers);
  // little floating rocks
  for (const [x, y, z, s] of [[-19, -4, 6, 1.4], [18, -6, -9, 1.1], [7, -9, 19, 0.9], [-10, -12, -17, 1.2]]) {
    const r = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), std('#d99870', { flatShading: true }));
    r.position.set(x, y, z); r.scale.y = 0.7; g.add(r);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.95, s * 0.8, 0.3, 7), std('#93dc6e', { flatShading: true }));
    top.position.set(x, y + s * 0.55, z); g.add(top);
    r.userData.bob = top.userData.bob = rand(0, 6);
    floaters.push(r, top);
  }
  scene.add(g);
}

/* =========================================================================
   Building the town (destructible blocks)
   ========================================================================= */
const BI = [], BJ = [], BK = [], BC = [];   // block cell coords + color
function put(i, j, k, hex) {
  if (!inGrid(i, j, k)) return;
  const id = gidx(i, j, k);
  if (grid[id]) return;
  const c = new THREE.Color(hex);
  const jit = rand(-0.035, 0.035);
  c.offsetHSL(0, 0, jit);
  BI.push(i); BJ.push(j); BK.push(k); BC.push(c);
  grid[id] = BI.length;
}

const GLASS = '#8cc0ff', LIT = '#ffe7a3';
const glass = () => (Math.random() < 0.16 ? LIT : GLASS);

function tower(x0, z0, w, d, h, o) {
  const fe = o.floorEvery || 4;
  for (let j = 0; j < h; j++) for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) {
    const edgeA = a === 0 || a === w - 1, edgeB = b === 0 || b === d - 1;
    const edge = edgeA || edgeB;
    const floor = j % fe === 0 || j === h - 1;
    if (!edge && !floor) continue;
    let c = edge ? o.wall : o.inner || '#f3ece4';
    if (edge) {
      const corner = edgeA && edgeB;
      const along = edgeA ? b : a;
      const len = edgeA ? d : w;
      if (!corner && j >= (o.winStart ?? 1) && j < h - (o.top ?? 2) && j % (o.winRow || 3) !== 0 &&
        along % (o.winCol || 3) !== 0 && along !== len - 1) c = glass();
      if (o.trim && j >= h - (o.top ?? 2)) c = o.trim;
      if (o.base && j === 0) c = o.base;
    }
    put(x0 + a, j, z0 + b, c);
  }
}

function roofSteps(x0, z0, w, d, y0, col, col2) {
  for (let l = 0; ; l++) {
    const xa = x0 - 1 + l, xb = x0 + w - l, za = z0 - 1 + l, zb = z0 + d - l;
    if (xa > xb || za > zb) break;
    for (let i = xa; i <= xb; i++) for (let k = za; k <= zb; k++) put(i, y0 + l, k, l % 2 ? col2 : col);
  }
}

function lighthouse(cx, cz, r, h) {
  for (let j = 0; j < h; j++) for (let a = -r - 1; a <= r + 1; a++) for (let b = -r - 1; b <= r + 1; b++) {
    const dd = Math.hypot(a, b);
    const ring = dd <= r + 0.5 && dd > r - 0.9;
    if (!(ring || (j % 5 === 0 && dd <= r + 0.5))) continue;
    let c = Math.floor(j / 4) % 2 ? '#ff8590' : '#fffaf2';
    if (ring && j % 8 === 6 && Math.abs(Math.atan2(b, a) - 0.8) < 0.25) c = GLASS;
    if (!ring) c = '#f3ece4';
    put(cx + a, j, cz + b, c);
  }
  for (let a = -r - 2; a <= r + 2; a++) for (let b = -r - 2; b <= r + 2; b++) {
    const dd = Math.hypot(a, b);
    if (dd <= r + 1.6) put(cx + a, h, cz + b, '#fffaf2');
    for (let y = 1; y <= 4; y++) if (dd <= r - 1 && dd > r - 2.3) put(cx + a, h + y, cz + b, y === 1 || y === 4 ? '#fffaf2' : '#ffe27a');
    for (let y = 0; y < 4; y++) if (dd <= r - 1 - y * 1.1) put(cx + a, h + 5 + y, cz + b, '#ff6b7a');
  }
}

function tree(x, z, hgt, rad) {
  for (let j = 0; j < hgt; j++) put(x, j, z, '#a8754d');
  const cy = Math.round(hgt + rad - 1);
  const greens = ['#6fd37a', '#8be27a', '#5cc77a'];
  const r = Math.ceil(rad);
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
    if (Math.hypot(a, b * 0.9, c) <= rad + 0.2) put(x + a, cy + b, z + c, pick(greens));
  }
}

// --- the town ---
tower(-3, -13, 8, 8, 40, { wall: '#ffa3bb', trim: '#f57f9f', base: '#f57f9f', top: 2 });
for (let j = 40; j < 46; j++) put(0, j, -10, '#fffaf2');
put(0, 46, -10, '#ff5f6d');
tower(-17, -12, 6, 6, 28, { wall: '#b7a4ff', trim: '#9c86f5', base: '#9c86f5', winCol: 2 });
roofSteps(-17, -12, 6, 6, 28, '#9c86f5', '#b7a4ff');
tower(8, -9, 12, 7, 22, { wall: '#7ad9b5', trim: '#fffaf2', base: '#58c49d', top: 1 });
for (let i = 7; i <= 20; i++) for (let k = -10; k <= -2; k++) put(i, 22, k, '#fffaf2');
// cottage
tower(-15, 2, 8, 8, 7, { wall: '#fff1d6', base: '#f2d3a8', winStart: 2, top: 1, winRow: 4, winCol: 4 });
roofSteps(-15, 2, 8, 8, 7, '#ff7a6b', '#ff927f');
for (let j = 9; j < 13; j++) put(-10, j, 4, '#c9a08a');
// shop with striped awning
tower(-5, 10, 9, 8, 9, { wall: '#ffd36e', base: '#f5b94a', trim: '#ff8fab', winStart: 1, top: 1, winRow: 4, winCol: 4 });
for (let i = -6; i <= 4; i++) { put(i, 5, 9, i % 2 ? '#ff7a8a' : '#ffffff'); put(i, 6, 9, i % 2 ? '#ff7a8a' : '#ffffff'); }
lighthouse(11, 8, 4, 24);
tree(-8, -3, 4, 2.2); tree(4, 3, 3, 1.8); tree(17, -15, 4, 2.2); tree(-19, 9, 4, 2.0);
tree(13, 19, 3, 2.0); tree(-11, 18, 3, 1.8); tree(-22, -2, 3, 1.6); tree(22, 2, 3, 1.7);

const NB = BI.length;
const alive = new Uint8Array(NB).fill(1);
let aliveCount = NB;

/* =========================================================================
   Block meshes
   ========================================================================= */
const blockGeo = new RoundedBoxGeometry(S, S, S, 1, S * 0.14);
const blockMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0 });

const staticMesh = new THREE.InstancedMesh(blockGeo, blockMat, NB);
staticMesh.castShadow = staticMesh.receiveShadow = true;
staticMesh.frustumCulled = false;
const SM = staticMesh.instanceMatrix.array;
function setStatic(b, s) {
  const o = b * 16;
  SM[o] = s; SM[o + 1] = 0; SM[o + 2] = 0; SM[o + 3] = 0;
  SM[o + 4] = 0; SM[o + 5] = s; SM[o + 6] = 0; SM[o + 7] = 0;
  SM[o + 8] = 0; SM[o + 9] = 0; SM[o + 10] = s; SM[o + 11] = 0;
  SM[o + 12] = BI[b] * S; SM[o + 13] = BJ[b] * S + S / 2; SM[o + 14] = BK[b] * S; SM[o + 15] = 1;
}
for (let b = 0; b < NB; b++) { setStatic(b, 1); staticMesh.setColorAt(b, BC[b]); }
scene.add(staticMesh);
let staticDirty = false;
const staticAnims = new Map(); // b -> {t, delay}

// Debris (structure of arrays)
const debrisMesh = new THREE.InstancedMesh(blockGeo, blockMat, MAXD);
debrisMesh.castShadow = debrisMesh.receiveShadow = true;
debrisMesh.frustumCulled = false;
debrisMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAXD * 3), 3);
debrisMesh.count = 0;
scene.add(debrisMesh);
const DM = debrisMesh.instanceMatrix.array, DC = debrisMesh.instanceColor.array;
const P = new Float32Array(MAXD * 3), V = new Float32Array(MAXD * 3), Q = new Float32Array(MAXD * 4), W = new Float32Array(MAXD * 3);
const SC = new Float32Array(MAXD), T = new Float32Array(MAXD), LIFE = new Float32Array(MAXD), FADE = new Float32Array(MAXD);
const ST = new Uint8Array(MAXD);           // 0 flying, 1 resting, 2 fading
const SUP = new Int32Array(MAXD);          // supporting grid cell id or -1
const RC = new Int32Array(MAXD), RA = new Float32Array(MAXD); // heightmap column & amount added
let nD = 0;
const hm = new Float32Array(GW * GW);      // debris pile heightmap
const hcol = (x, z) => {
  const i = cellI(x) + OFF, k = cellI(z) + OFF;
  return (i < 0 || i >= GW || k < 0 || k >= GW) ? -1 : i + k * GW;
};

function spawnDebris(x, y, z, vx, vy, vz, r, g, b, sc, aligned) {
  if (nD >= MAXD && !evictDebris()) return -1;
  const i = nD++;
  P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
  V[i * 3] = vx; V[i * 3 + 1] = vy; V[i * 3 + 2] = vz;
  if (aligned) { Q[i * 4] = 0; Q[i * 4 + 1] = 0; Q[i * 4 + 2] = 0; Q[i * 4 + 3] = 1; }
  else { const q = _q.random(); Q[i * 4] = q.x; Q[i * 4 + 1] = q.y; Q[i * 4 + 2] = q.z; Q[i * 4 + 3] = q.w; }
  const ws = 2 + Math.hypot(vx, vy, vz) * 0.9;
  W[i * 3] = rand(-ws, ws); W[i * 3 + 1] = rand(-ws, ws); W[i * 3 + 2] = rand(-ws, ws);
  SC[i] = sc; T[i] = 0; LIFE[i] = rand(5, 9); FADE[i] = 1; ST[i] = 0; SUP[i] = -1; RC[i] = -1; RA[i] = 0;
  DC[i * 3] = r; DC[i * 3 + 1] = g; DC[i * 3 + 2] = b;
  debrisMesh.instanceColor.needsUpdate = true;
  return i;
}
function copyDebris(from, to) {
  P.copyWithin(to * 3, from * 3, from * 3 + 3); V.copyWithin(to * 3, from * 3, from * 3 + 3);
  W.copyWithin(to * 3, from * 3, from * 3 + 3); Q.copyWithin(to * 4, from * 4, from * 4 + 4);
  DC.copyWithin(to * 3, from * 3, from * 3 + 3);
  SC[to] = SC[from]; T[to] = T[from]; LIFE[to] = LIFE[from]; FADE[to] = FADE[from]; ST[to] = ST[from];
  SUP[to] = SUP[from]; RC[to] = RC[from]; RA[to] = RA[from];
}
function removeDebris(i) {
  if (RA[i] > 0 && RC[i] >= 0) hm[RC[i]] = Math.max(0, hm[RC[i]] - RA[i]);
  const last = --nD;
  if (i !== last) copyDebris(last, i);
  debrisMesh.instanceColor.needsUpdate = true;
}
function evictDebris() {
  for (let i = 0; i < nD; i++) if (ST[i] !== 0) { removeDebris(i); return true; }
  removeDebris(0);
  return true;
}
function wake(i) {
  if (ST[i] === 0) return;
  if (RA[i] > 0 && RC[i] >= 0) hm[RC[i]] = Math.max(0, hm[RC[i]] - RA[i]);
  RA[i] = 0; RC[i] = -1; SUP[i] = -1; ST[i] = 0; T[i] = 0; FADE[i] = 1;
}

/* =========================================================================
   Particles (dust, sparks)
   ========================================================================= */
class Particles {
  constructor(max, additive) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    this.grow = new Float32Array(max); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.a0 = new Float32Array(max); this.drag = new Float32Array(max); this.grav = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 400 } },
      vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha; uniform float uScale;
        varying vec3 vC; varying float vA;
        void main(){ vC = aColor; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: additive
        ? `varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord-0.5);
            float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC * a * vA * 1.4, 1.0); }`
        : `varying vec3 vC; varying float vA; void main(){ vec2 p = gl_PointCoord-0.5; float d = length(p);
            float a = smoothstep(0.5, 0.32, d); if (a < 0.01) discard;
            vec3 c = vC * (0.86 + 0.32 * (0.5 - gl_PointCoord.y));
            gl_FragColor = vec4(c, a * vA);
            #include <colorspace_fragment>
          }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, color, size, life, o = {}) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
    this.size[i] = size; this.grow[i] = o.grow ?? 0; this.life[i] = this.maxLife[i] = life;
    this.a0[i] = o.alpha ?? 1; this.alpha[i] = 0; this.drag[i] = o.drag ?? 1; this.grav[i] = o.grav ?? 0;
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const l = --this.n;
        if (i !== l) {
          for (const arr of [this.pos, this.vel, this.col]) arr.copyWithin(i * 3, l * 3, l * 3 + 3);
          for (const arr of [this.size, this.grow, this.life, this.maxLife, this.a0, this.drag, this.grav]) arr[i] = arr[l];
        }
        continue;
      }
      const k = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i * 3] *= k; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - this.grav[i] * dt; this.vel[i * 3 + 2] *= k;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.05 && this.grav[i] > 0 && Math.hypot(this.pos[i * 3], this.pos[i * 3 + 2]) < ISLAND_R) {
        this.pos[i * 3 + 1] = 0.05; this.vel[i * 3 + 1] *= -0.4;
      }
      this.size[i] += this.grow[i] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = this.a0[i] * Math.min(1, (1 - t) * 10) * Math.min(1, t * 2.2);
      i++;
    }
    this.geo.setDrawRange(0, this.n);
    for (const a of ['position', 'aColor', 'aSize', 'aAlpha']) this.geo.attributes[a].needsUpdate = true;
  }
}
const dust = new Particles(2500, false);
const sparks = new Particles(2500, true);
const _c = new THREE.Color();
const DUST_COLS = ['#fff6ee', '#f4ecff', '#ffeef0', '#efe6dc'].map(c => new THREE.Color(c));
const SPARK_COLS = ['#fff3b0', '#ffc35c', '#ff8a5b', '#ff6f91'].map(c => new THREE.Color(c));
function puff(x, y, z, n, spread, size = 1) {
  for (let k = 0; k < n; k++) {
    const a = rand(0, Math.PI * 2), s = rand(0.3, 1) * spread;
    dust.emit(x + rand(-0.3, 0.3), y + rand(0, 0.3), z + rand(-0.3, 0.3), Math.cos(a) * s, rand(0.3, 1.6), Math.sin(a) * s,
      pick(DUST_COLS), rand(0.7, 1.4) * size, rand(0.9, 1.8), { grow: 1.3 * size, drag: 2.2, grav: -0.5, alpha: 0.85 });
  }
}

/* =========================================================================
   Effects (fireballs, rings, etc.)
   ========================================================================= */
const fx = [];
const sphereGeo = new THREE.SphereGeometry(1, 24, 16);
const ringGeo = new THREE.RingGeometry(0.82, 1, 64);
function explosionFx(p, r, big) {
  const fb = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: '#fff4c8', transparent: true, depthWrite: false, fog: false }));
  const fb2 = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: '#ff9a52', transparent: true, depthWrite: false, opacity: 0.7, fog: false }));
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  fb.position.copy(p); fb2.position.copy(p);
  ring.position.set(p.x, Math.max(0.06, p.y - r * 0.3), p.z); ring.rotation.x = -Math.PI / 2;
  scene.add(fb, fb2, ring);
  const dur = big ? 0.75 : 0.5;
  let t = 0;
  fx.push(dt => {
    t += dt;
    const k = Math.min(1, t / dur);
    const e = 1 - Math.pow(1 - Math.min(1, t / 0.16), 3);
    fb.scale.setScalar(r * (0.25 + 0.6 * e));
    fb2.scale.setScalar(r * (0.35 + 0.85 * e + k * 0.2));
    fb.material.opacity = Math.max(0, 1 - k * 1.6);
    fb2.material.opacity = 0.75 * Math.max(0, 1 - k * 1.2);
    fb.material.color.lerpColors(_c.set('#fff4c8'), _c2.set('#ffb36b'), k);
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
  const nd = Math.round(r * (big ? 16 : 11));
  for (let k = 0; k < nd; k++) {
    _v.randomDirection(); _v.y = Math.abs(_v.y) * 0.6;
    dust.emit(p.x + _v.x * r * 0.5, p.y + _v.y * r * 0.4, p.z + _v.z * r * 0.5, _v.x * r * 1.6, _v.y * r * 1.2 + 0.8, _v.z * r * 1.6,
      pick(DUST_COLS), rand(1.2, 2.4) * (0.4 + r * 0.25), rand(1.4, 2.6), { grow: r * 0.55, drag: 2.0, grav: -0.6, alpha: 0.9 });
  }
}
const _c2 = new THREE.Color();

/* =========================================================================
   Destruction core
   ========================================================================= */
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion();
const lastImpact = new THREE.Vector3();
let collapseDirty = false, collapseCd = 0;
let combo = 0, comboT = 0, totalSmashed = 0;
const HOT = new THREE.Color('#ffb070');

function destroyBlock(b, vx, vy, vz, hot, shard = 0) {
  alive[b] = 0; aliveCount--; totalSmashed++; combo++; comboT = 1.1;
  grid[gidx(BI[b], BJ[b], BK[b])] = 0;
  setStatic(b, 0); staticDirty = true;
  staticAnims.delete(b);
  const x = BI[b] * S, y = BJ[b] * S + S / 2, z = BK[b] * S;
  _c.copy(BC[b]); if (hot) _c.lerp(HOT, 0.55);
  spawnDebris(x, y, z, vx, vy, vz, _c.r, _c.g, _c.b, rand(0.88, 0.98), true);
  for (let s = 0; s < shard; s++) {
    if (Math.random() < 0.5) spawnDebris(x + rand(-0.15, 0.15), y + rand(-0.15, 0.15), z + rand(-0.15, 0.15),
      vx * 1.3 + rand(-2, 2), vy * 1.2 + rand(0, 3), vz * 1.3 + rand(-2, 2), _c.r, _c.g, _c.b, rand(0.35, 0.55), false);
  }
}

// Remove blocks in a sphere and fling them outward. Returns count.
function blast(c, radius, power, o = {}) {
  const ci = cellI(c.x), cj = cellJ(c.y), ck = cellI(c.z);
  const R = Math.ceil(radius / S) + 1;
  let count = 0;
  for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) for (let dk = -R; dk <= R; dk++) {
    const i = ci + di, j = cj + dj, k = ck + dk;
    if (!inGrid(i, j, k)) continue;
    const id = grid[gidx(i, j, k)];
    if (!id) continue;
    const dx = i * S - c.x, dy = j * S + S / 2 - c.y, dz = k * S - c.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > radius * (o.ragged === false ? 1 : rand(0.8, 1.12))) continue;
    const f = Math.max(0, 1 - d / radius);
    let nx, ny, nz;
    if (d < 0.01) { _v.randomDirection(); nx = _v.x; ny = Math.abs(_v.y); nz = _v.z; } else { nx = dx / d; ny = dy / d; nz = dz / d; }
    const sp = power * (0.35 + 0.65 * f) * rand(0.7, 1.25);
    const b = o.bias || _v2.set(0, 0, 0);
    destroyBlock(id - 1, nx * sp + b.x, ny * sp + b.y + power * 0.3 * rand(0, 1) * f, nz * sp + b.z, o.hot, o.shards ?? 1);
    count++;
  }
  // push existing debris
  const R2 = radius * 1.9;
  for (let i = 0; i < nD; i++) {
    const dx = P[i * 3] - c.x, dy = P[i * 3 + 1] - c.y, dz = P[i * 3 + 2] - c.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > R2 || d < 0.001) continue;
    const f = 1 - d / R2;
    wake(i);
    V[i * 3] += dx / d * power * 0.8 * f; V[i * 3 + 1] += (Math.max(0, dy / d) + 0.5) * power * 0.6 * f; V[i * 3 + 2] += dz / d * power * 0.8 * f;
  }
  // chain reaction with armed bombs
  for (const bm of bombs) if (bm.state !== 'boom' && bm.pos.distanceTo(c) < radius * 1.25) bm.fuse = Math.min(bm.fuse, bm.t + 0.08);
  lastImpact.copy(c);
  collapseDirty = true;
  return count;
}

// Any block no longer connected to the ground falls.
const visit = new Uint32Array(NB); let stamp = 0;
const queue = new Int32Array(NB);
const NBR = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
function collapseCheck() {
  stamp++;
  let qh = 0, qt = 0;
  for (let b = 0; b < NB; b++) if (alive[b] && BJ[b] === 0) { visit[b] = stamp; queue[qt++] = b; }
  while (qh < qt) {
    const b = queue[qh++];
    for (const [a, c, e] of NBR) {
      const i = BI[b] + a, j = BJ[b] + c, k = BK[b] + e;
      if (!inGrid(i, j, k)) continue;
      const id = grid[gidx(i, j, k)];
      if (id && visit[id - 1] !== stamp) { visit[id - 1] = stamp; queue[qt++] = id - 1; }
    }
  }
  const fall = [];
  let minJ = 1e9;
  for (let b = 0; b < NB; b++) if (alive[b] && visit[b] !== stamp) { fall.push(b); if (BJ[b] < minJ) minJ = BJ[b]; }
  if (!fall.length) return;
  // topple away from the last impact, more at the top
  let cx = 0, cz = 0;
  for (const b of fall) { cx += BI[b] * S; cz += BK[b] * S; }
  cx /= fall.length; cz /= fall.length;
  let dx = cx - lastImpact.x, dz = cz - lastImpact.z;
  const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
  const lean = rand(0.25, 0.45);
  for (const b of fall) {
    const h = (BJ[b] - minJ) * S;
    destroyBlock(b, dx * h * lean + rand(-0.3, 0.3), rand(-0.6, 0.2), dz * h * lean + rand(-0.3, 0.3), false, 0);
  }
  // keep falling pieces aligned and slow-spinning so they read as a chunk
  for (let i = Math.max(0, nD - fall.length); i < nD; i++) { W[i * 3] *= 0.25; W[i * 3 + 1] *= 0.25; W[i * 3 + 2] *= 0.25; }
  sfx.crumble(fall.length);
  shake(Math.min(0.5, 0.08 + fall.length / 900));
}

/* =========================================================================
   Debris physics
   ========================================================================= */
let landDust = 0;
function updateDebris(dt) {
  landDust = 14;
  for (let i = 0; i < nD; i++) {
    const s = ST[i], h = SC[i] * S * 0.5;
    if (s === 1) {
      // resting: wake if support vanished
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
    // horizontal with static-block collision
    let nx = x + vx * dt;
    if (solidAt(nx, y, z)) { vx *= -0.3; nx = x; }
    let nz = z + vz * dt;
    if (solidAt(nx, y, nz)) { vz *= -0.3; nz = z; }
    x = nx; z = nz;
    let ny = y + vy * dt;
    const onIsland = x * x + z * z < ISLAND_R * ISLAND_R;
    const col = hcol(x, z);
    let floor = onIsland && col >= 0 ? hm[col] : -1e9;
    let sup = -1;
    if (vy <= 0 && solidAt(x, ny - h, z)) {
      const j = cellJ(ny - h);
      const top = (j + 1) * S;
      if (top > floor && top <= y - h + 0.3) { floor = top; sup = gidx(cellI(x), j, cellI(z)); }
    }
    let grounded = false;
    if (ny - h < floor) {
      ny = floor + h;
      if (vy < -3.2) {
        if (vy < -7 && landDust > 0 && Math.random() < 0.35) { landDust--; puff(x, floor, z, 2, 1.4, 0.8); }
        vy = -vy * rand(0.18, 0.34);
        vx *= 0.62; vz *= 0.62;
        W[o] = W[o] * 0.5 + rand(-3, 3); W[o + 1] *= 0.5; W[o + 2] = W[o + 2] * 0.5 + rand(-3, 3);
      } else {
        vy = 0;
        const fr = Math.max(0, 1 - 7 * dt);
        vx *= fr; vz *= fr;
        W[o] *= fr; W[o + 1] *= fr; W[o + 2] *= fr;
        grounded = true;
      }
    }
    P[o] = x; P[o + 1] = ny; P[o + 2] = z;
    V[o] = vx; V[o + 1] = vy; V[o + 2] = vz;
    // rotate
    const wx = W[o], wy = W[o + 1], wz = W[o + 2];
    const wl = Math.hypot(wx, wy, wz);
    if (wl > 1e-3) {
      const a = wl * dt * 0.5, sn = Math.sin(a) / wl;
      const dx = wx * sn, dy = wy * sn, dz = wz * sn, dw = Math.cos(a);
      const q = i * 4, qx = Q[q], qy = Q[q + 1], qz = Q[q + 2], qw = Q[q + 3];
      let rx = dw * qx + dx * qw + dy * qz - dz * qy;
      let ry = dw * qy - dx * qz + dy * qw + dz * qx;
      let rz = dw * qz + dx * qy - dy * qx + dz * qw;
      let rw = dw * qw - dx * qx - dy * qy - dz * qz;
      const ql = 1 / Math.hypot(rx, ry, rz, rw);
      Q[q] = rx * ql; Q[q + 1] = ry * ql; Q[q + 2] = rz * ql; Q[q + 3] = rw * ql;
    }
    if (grounded && vx * vx + vz * vz < 0.2) {
      T[i] += dt;
      if (T[i] > 0.18) {
        ST[i] = 1; V[o] = V[o + 1] = V[o + 2] = 0; W[o] = W[o + 1] = W[o + 2] = 0;
        if (sup >= 0) SUP[i] = sup;
        else if (col >= 0) { const add = SC[i] * S * 0.5; hm[col] += add; RC[i] = col; RA[i] = add; }
      }
    } else T[i] = 0;
    if (ny < -45) { removeDebris(i); i--; }
  }
  // write matrices
  for (let i = 0; i < nD; i++) {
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
  debrisMesh.count = nD;
  debrisMesh.instanceMatrix.needsUpdate = true;
}

/* =========================================================================
   Raycast (voxel DDA + island ground)
   ========================================================================= */
function raycast(ray) {
  const o = ray.origin, d = ray.direction;
  let best = null;
  // ground
  if (d.y < 0) {
    const t = -o.y / d.y;
    const x = o.x + d.x * t, z = o.z + d.z * t;
    if (x * x + z * z < ISLAND_R * ISLAND_R) best = { dist: t, point: new THREE.Vector3(x, 0, z), normal: new THREE.Vector3(0, 1, 0), ground: true };
  }
  // grid space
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
   Tools
   ========================================================================= */
const TOOLS = {
  hammer: { color: '#ff8a5b', radius: 1.15 },
  bomb: { color: '#6c7bff', radius: 2.7 },
  laser: { color: '#ff4fd8', radius: 0.6 },
  meteor: { color: '#ffa51f', radius: 4.3 },
};
let tool = 'hammer';
const sfx = createAudio();

// target marker
const marker = new THREE.Group();
const markerRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
const markerFill = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
marker.add(markerFill, markerRing);
marker.renderOrder = 5;
scene.add(marker);

// --- hammer ---
const hammers = [];
const woodMat = std('#c98a55'), steelMat = std('#7d86ad', { roughness: 0.45, metalness: 0.25 }), bandMat = std('#ff6f6f');
const handleGeo = new THREE.CylinderGeometry(0.11, 0.14, 1, 12).rotateX(Math.PI / 2).translate(0, 0, 0.5);
const headGeo = new RoundedBoxGeometry(0.95, 1.7, 0.95, 2, 0.16);
const bandGeo = new RoundedBoxGeometry(1.02, 0.22, 1.02, 1, 0.08);
function useHammer(hit) {
  const toward = _v.copy(camera.position).sub(hit.point); toward.y = 0; toward.normalize();
  const target = hit.point.clone().addScaledVector(hit.normal, 0.5);
  const grip = target.clone().addScaledVector(toward, 3.4); grip.y += 0.5;
  const rig = new THREE.Group(); rig.position.copy(grip); rig.lookAt(target);
  const swing = new THREE.Group(); rig.add(swing);
  const L = grip.distanceTo(target);
  const handle = new THREE.Mesh(handleGeo, woodMat); handle.scale.z = L + 0.1; handle.castShadow = true;
  const head = new THREE.Group(); head.position.z = L;
  const hm1 = new THREE.Mesh(headGeo, steelMat); hm1.castShadow = true;
  const b1 = new THREE.Mesh(bandGeo, bandMat); b1.position.y = 0.48;
  const b2 = new THREE.Mesh(bandGeo, bandMat); b2.position.y = -0.48;
  head.add(hm1, b1, b2); swing.add(handle, head);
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
      const n2 = h.hit.normal;
      const c = h.hit.point.clone().addScaledVector(n2, -0.25);
      const cnt = blast(c, TOOLS.hammer.radius, 7, { bias: _v2.copy(n2).multiplyScalar(-2.5).setY(1.5), shards: 2 });
      puff(h.hit.point.x, h.hit.point.y, h.hit.point.z, 6 + Math.min(10, cnt), 2.2, 1);
      for (let k = 0; k < 10; k++) { _v.randomDirection(); sparks.emit(h.hit.point.x, h.hit.point.y, h.hit.point.z, _v.x * 5, Math.abs(_v.y) * 5 + 2, _v.z * 5, pick(SPARK_COLS), rand(0.2, 0.35), rand(0.3, 0.6), { drag: 2, grav: 12 }); }
      shake(0.32);
      sfx.thud();
      if (cnt) sfx.crumble(cnt);
    }
    if (t > 0.62) { scene.remove(h.rig); hammers.splice(n, 1); }
  }
}

// --- bomb ---
const bombs = [];
const bombGeo = new THREE.SphereGeometry(0.46, 28, 18);
const capGeo = new THREE.CylinderGeometry(0.16, 0.18, 0.2, 12);
const fuseGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.32, 6);
const capMat = std('#c6cbe6', { roughness: 0.4, metalness: 0.3 }), fuseMat = std('#b98a5a');
const glowMat = new THREE.MeshBasicMaterial({ color: '#ffd45c', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
function floorBelow(x, y, z) {
  const i = cellI(x), k = cellI(z);
  for (let j = Math.min(GH - 1, cellJ(y)); j >= 0; j--) if (inGrid(i, j, k) && grid[gidx(i, j, k)]) return (j + 1) * S;
  return x * x + z * z < ISLAND_R * ISLAND_R ? 0 : -60;
}
function useBomb(hit) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(bombGeo, std('#3d4266', { roughness: 0.3, metalness: 0.1, emissive: '#ff2e55', emissiveIntensity: 0 }));
  body.castShadow = true;
  const cap = new THREE.Mesh(capGeo, capMat); cap.position.y = 0.45;
  const fuse = new THREE.Mesh(fuseGeo, fuseMat); fuse.position.set(0.05, 0.64, 0); fuse.rotation.z = -0.3;
  const glow = new THREE.Mesh(sphereGeo, glowMat); glow.position.set(0.1, 0.82, 0); glow.scale.setScalar(0.12);
  g.add(body, cap, fuse, glow);
  const p = hit.point.clone().addScaledVector(hit.normal, 0.46);
  const wall = hit.normal.y < 0.5 && hit.block !== undefined;
  scene.add(g);
  if (wall) {
    // sticks to the wall where it was thrown
    g.position.copy(p);
    g.scale.setScalar(0.01);
    const cell = gidx(BI[hit.block], BJ[hit.block], BK[hit.block]);
    bombs.push({ g, body, glow, pos: g.position, vy: 0, restY: p.y, state: 'armed', t: 0, fuse: 1.15, landed: 0, cell });
    sfx.tick();
  } else {
    g.position.set(p.x, p.y + 9, p.z);
    bombs.push({ g, body, glow, pos: g.position, vy: -4, restY: p.y, state: 'drop', t: 0, fuse: 1.05, landed: 0, cell: -1 });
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
      b.body.material.emissiveIntensity = pulse * (0.3 + k * 1.2);
      const s = (1 + pulse * 0.08 + k * 0.12) * Math.min(1, (b.t - b.landed) / 0.12 + 0.01);
      b.g.scale.set(s, 1 / Math.sqrt(s) * (1 + k * 0.05), s);
      b.g.rotation.z *= 0.9;
      if (Math.random() < 0.6) sparks.emit(b.pos.x + 0.1, b.pos.y + 0.85, b.pos.z, rand(-1, 1), rand(1, 3), rand(-1, 1), pick(SPARK_COLS), rand(0.12, 0.25), rand(0.2, 0.4), { grav: 6 });
      if (Math.floor(b.t * 6) !== Math.floor((b.t - dt) * 6)) sfx.tick();
      if (b.t >= b.fuse) b.state = 'boom';
    }
    b.glow.scale.setScalar(0.1 + Math.random() * 0.08);
    if (b.state === 'boom') {
      scene.remove(b.g); bombs.splice(n, 1);
      const c = b.pos.clone();
      blast(c, TOOLS.bomb.radius, 10, { shards: 1 });
      explosionFx(c, TOOLS.bomb.radius, false);
      shake(0.65); sfx.boom(1);
    }
  }
}

// --- laser UFO ---
const ufo = new THREE.Group();
{
  const disc = new THREE.Mesh(new THREE.SphereGeometry(1.7, 40, 16), std('#dfe3f7', { roughness: 0.35, metalness: 0.35 }));
  disc.scale.y = 0.3; disc.castShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.1, 10, 48), std('#b7a4ff', { roughness: 0.4 }));
  rim.rotation.x = Math.PI / 2;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.85, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#8ff0ff', roughness: 0.1, metalness: 0, transparent: true, opacity: 0.85, emissive: '#3fb6d6', emissiveIntensity: 0.35 }));
  dome.position.y = 0.25;
  const pilot = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), std('#8be27a'));
  pilot.position.y = 0.45;
  const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.22, 0.3, 16), new THREE.MeshBasicMaterial({ color: '#ff8fe8' }));
  emitter.position.y = -0.5;
  ufo.add(disc, rim, dome, pilot, emitter);
  ufo.userData.lights = [];
  for (let n = 0; n < 10; n++) {
    const a = n / 10 * Math.PI * 2;
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ color: n % 2 ? '#ffcf4a' : '#ff6f91' }));
    l.position.set(Math.cos(a) * 1.45, -0.12, Math.sin(a) * 1.45);
    ufo.add(l); ufo.userData.lights.push(l);
  }
  ufo.visible = false;
  ufo.position.set(0, 16, 0);
  scene.add(ufo);
}
const beam = new THREE.Group();
const beamCore = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 10, 1, true).translate(0, 0.5, 0),
  new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
const beamGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1, 16, 1, true).translate(0, 0.5, 0),
  new THREE.MeshBasicMaterial({ color: '#ff4fd8', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
const beamHit = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: '#ff9cf0', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
beam.add(beamCore, beamGlow);
beam.visible = beamHit.visible = false;
scene.add(beam, beamHit);
let laserOn = false, laserAcc = 0;
const ufoTarget = new THREE.Vector3(0, 16, 0);
const UP = new THREE.Vector3(0, 1, 0);
function updateLaser(dt, hit, time) {
  ufo.visible = tool === 'laser';
  if (!ufo.visible) { beam.visible = beamHit.visible = false; return; }
  if (hit) {
    const toward = _v.copy(camera.position).sub(hit.point); toward.y = 0; toward.normalize();
    ufoTarget.set(hit.point.x + toward.x * 3, Math.max(hit.point.y + 7, 13), hit.point.z + toward.z * 3);
  }
  const prev = _v2.copy(ufo.position);
  ufo.position.lerp(ufoTarget, 1 - Math.exp(-5 * dt));
  ufo.position.y += Math.sin(time * 2.2) * 0.004;
  const vx = (ufo.position.x - prev.x) / Math.max(dt, 1e-3), vz = (ufo.position.z - prev.z) / Math.max(dt, 1e-3);
  ufo.rotation.z += ((-vx * 0.04) - ufo.rotation.z) * 0.15;
  ufo.rotation.x += ((vz * 0.04) - ufo.rotation.x) * 0.15;
  ufo.userData.lights.forEach((l, n) => l.scale.setScalar(0.7 + 0.5 * Math.max(0, Math.sin(time * 8 + n * 0.9))));
  const firing = laserOn && hit;
  beam.visible = beamHit.visible = !!firing;
  if (!firing) return;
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
  while (laserAcc > 0.035) {
    laserAcc -= 0.035;
    const c = hit.point.clone().addScaledVector(hit.normal, -0.18);
    blast(c, TOOLS.laser.radius, 3.5, { hot: true, bias: _v.copy(hit.normal).multiplyScalar(3).setY(2.5), shards: 0, ragged: false });
  }
  for (let k = 0; k < 4; k++) {
    sparks.emit(hit.point.x, hit.point.y, hit.point.z, hit.normal.x * 4 + rand(-3, 3), hit.normal.y * 4 + rand(1, 5), hit.normal.z * 4 + rand(-3, 3),
      pick(SPARK_COLS), rand(0.15, 0.3), rand(0.25, 0.5), { drag: 1.5, grav: 14 });
  }
  if (Math.random() < 0.3) puff(hit.point.x, hit.point.y, hit.point.z, 1, 1, 0.6);
  shake(0.03);
}

// --- meteor ---
const meteors = [];
const rockGeo = new THREE.IcosahedronGeometry(1.1, 1);
{
  const p = rockGeo.attributes.position;
  for (let n = 0; n < p.count; n++) { _v.fromBufferAttribute(p, n); _v.multiplyScalar(1 + Math.sin(_v.x * 5.1 + _v.y * 3.7) * 0.12); p.setXYZ(n, _v.x, _v.y, _v.z); }
  rockGeo.computeVertexNormals();
}
function useMeteor(hit) {
  const right = _v.set(1, 0, 0).applyQuaternion(camera.quaternion); right.y = 0; right.normalize();
  const end = hit.point.clone();
  const start = end.clone().addScaledVector(right, rand(-1, 1) > 0 ? 22 : -22).add(_v2.set(rand(-6, 6), 38, rand(-6, 6)));
  const rock = new THREE.Mesh(rockGeo, std('#8b5e4a', { flatShading: true, emissive: '#ff5a1f', emissiveIntensity: 0.55 }));
  rock.castShadow = true;
  const glow = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: '#ff9a3d', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.scale.setScalar(1.9);
  rock.add(glow);
  rock.position.copy(start);
  const warn = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ff7a3d', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
  warn.position.copy(hit.point).addScaledVector(hit.normal, 0.05);
  warn.quaternion.setFromUnitVectors(_v.set(0, 0, 1), hit.normal);
  scene.add(rock, warn);
  meteors.push({ rock, warn, start, end, t: 0, dur: 1.15 });
  sfx.whoosh(1.15);
}
function updateMeteors(dt, time) {
  for (let n = meteors.length - 1; n >= 0; n--) {
    const m = meteors[n];
    m.t += dt;
    const k = Math.min(1, m.t / m.dur);
    m.rock.position.lerpVectors(m.start, m.end, k * k);
    m.rock.rotation.x += dt * 5; m.rock.rotation.y += dt * 3;
    m.warn.scale.setScalar(TOOLS.meteor.radius * (1.1 - 0.25 * k) * (1 + 0.05 * Math.sin(time * 20)));
    m.warn.material.opacity = 0.4 + 0.5 * Math.abs(Math.sin(time * 12));
    const p = m.rock.position;
    for (let s = 0; s < 6; s++) {
      sparks.emit(p.x + rand(-0.6, 0.6), p.y + rand(-0.6, 0.6), p.z + rand(-0.6, 0.6), rand(-1, 1), rand(-1, 1), rand(-1, 1),
        pick(SPARK_COLS), rand(0.6, 1.3), rand(0.2, 0.45), { drag: 2 });
    }
    if (Math.random() < 0.7) dust.emit(p.x, p.y, p.z, rand(-0.5, 0.5), rand(-0.5, 0.5), rand(-0.5, 0.5), _c.set('#e9e2f0'), rand(0.9, 1.6), rand(0.8, 1.4), { grow: 1.5, drag: 1, alpha: 0.6 });
    if (k >= 1) {
      scene.remove(m.rock, m.warn); m.rock.material.dispose(); m.warn.material.dispose();
      meteors.splice(n, 1);
      blast(m.end, TOOLS.meteor.radius, 12, { bias: _v2.set(0, 2, 0), shards: 1 });
      explosionFx(m.end, TOOLS.meteor.radius, true);
      puff(m.end.x, m.end.y, m.end.z, 24, 7, 1.8);
      shake(1.2); sfx.boom(2);
    }
  }
}

/* =========================================================================
   Rebuild
   ========================================================================= */
let rebuilding = 0;
function rebuild() {
  sfx.init();
  for (let i = 0; i < nD; i++) { if (ST[i] !== 2) { wake(i); ST[i] = 2; FADE[i] = rand(0.5, 1); } }
  for (const b of bombs) scene.remove(b.g); bombs.length = 0;
  for (const m of meteors) scene.remove(m.rock, m.warn); meteors.length = 0;
  let maxD = 0;
  for (let b = 0; b < NB; b++) {
    if (alive[b]) continue;
    alive[b] = 1; aliveCount++;
    grid[gidx(BI[b], BJ[b], BK[b])] = b + 1;
    const delay = 0.15 + BJ[b] * 0.022 + rand(0, 0.25);
    maxD = Math.max(maxD, delay);
    staticAnims.set(b, { t: -delay });
    setStatic(b, 0);
  }
  staticDirty = true;
  rebuilding = maxD + 0.4;
  totalSmashed = 0;
}
const easeOutBack = k => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };
let popAcc = 0, popN = 0;
function updateStaticAnims(dt) {
  if (rebuilding > 0) {
    rebuilding -= dt; popAcc += dt;
    if (popAcc > 0.09) { popAcc = 0; sfx.pop(popN++ % 14); }
    if (rebuilding <= 0) popN = 0;
  }
  if (!staticAnims.size) return;
  for (const [b, a] of staticAnims) {
    a.t += dt;
    if (a.t < 0) continue;
    const k = Math.min(1, a.t / 0.38);
    setStatic(b, Math.max(0, easeOutBack(k)));
    if (k >= 1) staticAnims.delete(b);
  }
  staticDirty = true;
}

/* =========================================================================
   Camera shake, clouds
   ========================================================================= */
let trauma = 0;
function shake(a) { trauma = Math.min(1.3, trauma + a); }
const shakeOff = new THREE.Vector3();

const clouds = [];
{
  const cMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, emissive: '#ffffff', emissiveIntensity: 0.25 });
  const cGeo = new RoundedBoxGeometry(1, 1, 1, 3, 0.35);
  for (let n = 0; n < 9; n++) {
    const g = new THREE.Group();
    const parts = 3 + (n % 3);
    for (let p = 0; p < parts; p++) {
      const m = new THREE.Mesh(cGeo, cMat);
      const s = rand(1.6, 3.2);
      m.scale.set(s * rand(1, 1.6), s * 0.75, s);
      m.position.set((p - parts / 2) * 1.7 + rand(-0.4, 0.4), rand(-0.3, 0.6), rand(-0.8, 0.8));
      g.add(m);
    }
    g.userData = { a: n / 9 * Math.PI * 2 + rand(0, 0.4), r: rand(50, 75), y: n % 3 === 0 ? rand(-14, -6) : rand(10, 26), sp: rand(0.008, 0.02) };
    scene.add(g); clouds.push(g);
  }
}

/* =========================================================================
   Input
   ========================================================================= */
const mouse = new THREE.Vector2(), raycaster = new THREE.Raycaster();
let hasMouse = false, pointers = new Set(), hover = null;
function setMouse(e) {
  const r = canvas.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  hasMouse = true;
}
function pickHit() {
  raycaster.setFromCamera(mouse, camera);
  return raycast(raycaster.ray);
}
canvas.addEventListener('pointerdown', e => {
  pointers.add(e.pointerId);
  sfx.init();
  if (e.button !== 0 || pointers.size > 1) { stopLaser(); return; }
  setMouse(e);
  hideHint();
  const hit = pickHit();
  if (tool === 'laser') { laserOn = true; sfx.laserOn(); return; }
  if (!hit) return;
  if (tool === 'hammer') useHammer(hit);
  else if (tool === 'bomb') useBomb(hit);
  else if (tool === 'meteor') useMeteor(hit);
});
canvas.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || pointers.size <= 1) setMouse(e); });
function stopLaser() { if (laserOn) { laserOn = false; sfx.laserOff(); } }
addEventListener('pointerup', e => { pointers.delete(e.pointerId); if (e.button === 0 || e.pointerType !== 'mouse') stopLaser(); });
addEventListener('pointercancel', e => { pointers.delete(e.pointerId); stopLaser(); });
canvas.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hasMouse = false; });
addEventListener('blur', stopLaser);

const toolBtns = [...document.querySelectorAll('.tool')];
function setTool(t) {
  tool = t; stopLaser();
  toolBtns.forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  markerRing.material.color.set(TOOLS[t].color);
  markerFill.material.color.set(TOOLS[t].color);
  if (t === 'laser' && hover) ufo.position.set(hover.point.x, 20, hover.point.z);
}
toolBtns.forEach(b => b.addEventListener('click', () => { sfx.init(); sfx.click(); setTool(b.dataset.tool); }));
setTool('hammer');
document.getElementById('rebuild').addEventListener('click', rebuild);
const sndBtn = document.getElementById('snd');
function toggleSound() { sfx.init(); sfx.setEnabled(!sfx.enabled); sndBtn.classList.toggle('muted', !sfx.enabled); }
sndBtn.addEventListener('click', toggleSound);
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  const map = { 1: 'hammer', 2: 'bomb', 3: 'laser', 4: 'meteor' };
  if (map[k]) { sfx.init(); setTool(map[k]); }
  else if (k === 'r') rebuild();
  else if (k === 'm') toggleSound();
});
const hintEl = document.getElementById('hint');
let hintHidden = false;
function hideHint() { if (!hintHidden) { hintHidden = true; setTimeout(() => { hintEl.style.opacity = '0'; }, 6000); } }

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  updatePointScale();
});
function updatePointScale() {
  const s = renderer.getPixelRatio() * innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  dust.mat.uniforms.uScale.value = sparks.mat.uniforms.uScale.value = s;
}
updatePointScale();

/* =========================================================================
   HUD
   ========================================================================= */
const pctEl = document.getElementById('pct'), barEl = document.getElementById('bar'), cntEl = document.getElementById('cnt');
const comboEl = document.getElementById('combo'), comboN = document.getElementById('comboN');
let shownPct = -1, shownCnt = -1, comboShown = 0;
function updateHud(dt) {
  const pct = Math.round((1 - aliveCount / NB) * 100);
  if (pct !== shownPct) { shownPct = pct; pctEl.textContent = pct + '%'; barEl.style.width = pct + '%'; }
  if (totalSmashed !== shownCnt) { shownCnt = totalSmashed; cntEl.textContent = totalSmashed.toLocaleString(); }
  comboT -= dt;
  if (comboT <= 0) { combo = 0; comboEl.classList.remove('show'); comboShown = 0; }
  else if (combo >= 25 && combo !== comboShown) {
    comboShown = combo;
    comboN.textContent = combo;
    comboEl.classList.add('show');
    comboN.animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 180, easing: 'ease-out' });
  }
}

/* =========================================================================
   Main loop
   ========================================================================= */
const clock = new THREE.Timer();
let time = 0;
function step(dt) {
  time += dt;

  hover = hasMouse ? pickHit() : null;
  if (hover && (tool !== 'laser' || !laserOn)) {
    marker.visible = true;
    marker.position.copy(hover.point).addScaledVector(hover.normal, 0.03);
    marker.quaternion.setFromUnitVectors(_v.set(0, 0, 1), hover.normal);
    marker.scale.setScalar(TOOLS[tool].radius * (1 + 0.04 * Math.sin(time * 6)));
  } else marker.visible = false;

  updateHammers(dt);
  updateBombs(dt);
  updateLaser(dt, hover, time);
  updateMeteors(dt, time);

  collapseCd -= dt;
  if (collapseDirty && collapseCd <= 0) { collapseDirty = false; collapseCd = 0.07; collapseCheck(); }

  updateDebris(dt);
  dust.update(dt); sparks.update(dt);
  for (let n = fx.length - 1; n >= 0; n--) if (!fx[n](dt)) fx.splice(n, 1);
  flashLevel *= Math.exp(-dt * 9);
  flashLight.intensity = flashLevel;

  updateStaticAnims(dt);
  if (staticDirty) { staticMesh.instanceMatrix.needsUpdate = true; staticDirty = false; }

  for (const c of clouds) {
    const u = c.userData; u.a += u.sp * dt;
    c.position.set(Math.cos(u.a) * u.r, u.y + Math.sin(time * 0.4 + u.r) * 0.4, Math.sin(u.a) * u.r);
    c.rotation.y = -u.a;
  }
  for (const f of floaters) f.position.y += Math.sin(time * 0.8 + f.userData.bob) * 0.003;

  updateHud(dt);
}
function frame() {
  clock.update();
  const dt = Math.min(clock.getDelta(), 1 / 30);
  step(dt);
  controls.update();
  trauma = Math.max(0, trauma - dt * 1.7);
  const sh = trauma * trauma * 0.55;
  shakeOff.set(rand(-1, 1) * sh, rand(-1, 1) * sh, rand(-1, 1) * sh);
  camera.position.add(shakeOff);
  renderer.render(scene, camera);
  camera.position.sub(shakeOff);
  requestAnimationFrame(frame);
}
// test hook: advance the simulation without waiting for real frames
window.__sim = n => { for (let k = 0; k < n; k++) step(1 / 60); };
const loadEl = document.getElementById('load');
loadEl.style.opacity = '0';
setTimeout(() => loadEl.remove(), 600);
frame();
