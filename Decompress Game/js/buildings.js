// Procedural buildings with national styles. Every generator is seeded, so the
// market thumbnail and the demolition site show exactly the same building.
// A block is [i, j, k, spec]; spec is a colour string (matte) or {c, m, k}:
// m = 1 glass, m = 2 glowing (k = glow strength).

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const glass = c => ({ c, m: 1 });
const glow = (c, k = 2.4) => ({ c, m: 2, k });
// special materials: steel resists light tools, wood burns
const steel = c => ({ c, m: 0, h: 'steel' });
const wood = c => ({ c, m: 0, h: 'wood' });

class Builder {
  constructor(r) { this.r = r; this.map = new Map(); }
  ri(a, b) { return a + Math.floor(this.r() * (b - a + 1)); }
  pick(a) { return a[Math.floor(this.r() * a.length)]; }
  put(i, j, k, spec) {
    if (j < 0 || Math.abs(i) > 30 || Math.abs(k) > 30 || j > 90) return;
    const key = i + ',' + j + ',' + k;
    if (!this.map.has(key)) this.map.set(key, [i, j, k, spec]);
  }
  set(i, j, k, spec) { this.map.set(i + ',' + j + ',' + k, [i, j, k, spec]); }
  // hollow box: fn(a, b, j, info) -> spec | null; floors every `fe` levels
  shell(x0, y0, z0, w, h, d, fe, fn) {
    for (let j = 0; j < h; j++) for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) {
      const eA = a === 0 || a === w - 1, eB = b === 0 || b === d - 1;
      const edge = eA || eB, floor = j % fe === 0 || j === h - 1;
      if (!edge && !floor) continue;
      const along = eA ? b : a, len = eA ? d : w;
      const s = fn(a, b, j, { edge, corner: eA && eB, along, len, top: j === h - 1, face: eB ? (b === 0 ? 'front' : 'back') : (a === 0 ? 'left' : 'right') });
      if (s) this.put(x0 + a, y0 + j, z0 + b, s);
    }
  }
  // stepped pyramid roof, rings only (each ring rests on the one below)
  steps(cx, y0, cz, hw, hd, col, col2) {
    for (let l = 0; hw - l >= 0 && hd - l >= 0; l++) {
      for (let a = -(hw - l); a <= hw - l; a++) for (let b = -(hd - l); b <= hd - l; b++) {
        const ring = Math.abs(a) >= hw - l - 1 || Math.abs(b) >= hd - l - 1;
        if (ring || hw - l <= 2 || hd - l <= 2) this.put(cx + a, y0 + l, cz + b, l % 2 && col2 ? col2 : col);
      }
    }
  }
  cylinder(cx, y0, cz, r, h, fn, fe = 5) {
    const R = Math.ceil(r) + 1;
    for (let j = 0; j < h; j++) for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
      const d = Math.hypot(a, b);
      if (d > r + 0.5) continue;
      const ring = d > r - 0.9;
      if (!ring && j % fe !== 0 && j !== h - 1) continue;
      const s = fn(a, b, j, ring, Math.atan2(b, a));
      if (s) this.put(cx + a, y0 + j, cz + b, s);
    }
  }
  onion(cx, y0, cz, R, cols, tip = '#e8b64a') {
    const H = Math.round(R * 2.6), Rc = Math.ceil(R * 1.4) + 1;
    for (let y = 0; y <= H; y++) {
      const t = y / H;
      const rad = t < 0.4 ? R * (0.75 + 0.55 * Math.sin(t / 0.4 * Math.PI / 2)) : R * 1.3 * Math.pow(1 - (t - 0.4) / 0.6, 1.25);
      for (let a = -Rc; a <= Rc; a++) for (let b = -Rc; b <= Rc; b++) {
        if (Math.hypot(a, b) > rad + 0.35) continue;
        const ang = Math.atan2(b, a);
        const idx = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 8 + y * 0.45) % cols.length;
        this.put(cx + a, y0 + y, cz + b, cols[(idx + cols.length) % cols.length]);
      }
    }
    for (let y = 1; y <= 2; y++) this.put(cx, y0 + H + y, cz, tip);
  }
  dome(cx, y0, cz, R, col, thick = 2.2) {
    const Rc = Math.ceil(R) + 1;
    for (let y = 0; y <= R; y++) {
      const rad = Math.sqrt(Math.max(0, R * R - y * y));
      for (let a = -Rc; a <= Rc; a++) for (let b = -Rc; b <= Rc; b++) {
        const d = Math.hypot(a, b);
        if (d <= rad + 0.3 && (d > rad - thick || rad < 3)) this.put(cx + a, y0 + y, cz + b, col);
      }
    }
  }
}

/* ---------------- styles ---------------- */

function pagoda(B) {
  const roof = B.pick(['#2f6f6a', '#3c5a78', '#4c8f5e', '#5a4a7a', '#7a5a3a']), wall = B.pick(['#b8322e', '#c2412f', '#a83a2c', '#c25a2a']);
  const lat = '#f3d48a', gold = '#e8b64a', stone = '#d9d0c2';
  const tiers = B.ri(5, 8);
  let hs = B.ri(4, 5);
  const P = hs + 2;
  for (let j = 0; j < 2; j++) for (let a = -P; a <= P; a++) for (let b = -P; b <= P; b++) B.put(a, j, b, j ? '#cfc5b5' : stone);
  let y = 2;
  for (let t = 0; t < tiers; t++) {
    const h = 4;
    for (let j = 0; j < h; j++) for (let a = -hs; a <= hs; a++) for (let b = -hs; b <= hs; b++) {
      const edge = Math.abs(a) === hs || Math.abs(b) === hs;
      if (!edge && j) continue;
      let c = wood('#8a5a3a');
      if (edge) {
        const along = Math.abs(a) === hs ? b : a;
        const pillar = Math.abs(along) === hs || along % 2 === 0;
        c = pillar || j === 0 ? wood(wall) : (j === 2 && B.r() < 0.3 ? glow('#ffd58a', 1.4) : wood(lat));
      }
      B.put(a, y + j, b, c);
    }
    y += h;
    for (let a = -hs - 2; a <= hs + 2; a++) for (let b = -hs - 2; b <= hs + 2; b++) {
      const m = Math.max(Math.abs(a), Math.abs(b));
      if (m >= hs - 1) B.put(a, y, b, roof);
      if (m >= hs - 1 && m <= hs + 1) B.put(a, y + 1, b, roof);
    }
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.put(a * (hs + 2), y + 1, b * (hs + 2), gold);
    y += 2;
    hs = Math.max(2, hs - 1);
  }
  for (let a = -hs; a <= hs; a++) for (let b = -hs; b <= hs; b++) B.put(a, y, b, roof);
  for (let j = 1; j <= 5; j++) B.put(0, y + j, 0, gold);
  B.put(0, y + 6, 0, glow('#ffdf7a', 2));
}

function castle(B) {
  const stone = ['#9e9a92', '#8c887f', '#a8a49b'], white = '#f6f2ea', roof = B.pick(['#4a5160', '#3f5a6b', '#555a66', '#3f5f4f', '#5a4f4a']), gold = '#e8b64a';
  const B0 = B.ri(8, 9);
  for (let j = 0; j < 6; j++) {
    const h = B0 - Math.floor(j * 0.5);
    for (let a = -h; a <= h; a++) for (let b = -h; b <= h; b++)
      if (Math.max(Math.abs(a), Math.abs(b)) >= h - 1 || j === 5) B.put(a, j, b, B.pick(stone));
  }
  let y = 6, half = B0 - 3;
  const tiers = B.ri(3, 4);
  for (let t = 0; t < tiers; t++) {
    B.shell(-half, y, -half, half * 2 + 1, 4, half * 2 + 1, 4, (a, b, j, o) => {
      if (!o.edge) return wood('#cfc8bc');
      if (o.corner) return wood('#5a4636');
      if (j === 2 && o.along % 3 === 1) return B.r() < 0.25 ? glow('#ffcf7a', 1.3) : '#3b3f4a';
      return wood(white);
    });
    y += 4;
    for (let a = -half - 2; a <= half + 2; a++) for (let b = -half - 2; b <= half + 2; b++) {
      const m = Math.max(Math.abs(a), Math.abs(b));
      if (m >= half - 1) B.put(a, y, b, roof);
      if (m >= half - 1 && m <= half) B.put(a, y + 1, b, roof);
    }
    for (let q = 0; q < 3; q++) for (let a = -2 + q; a <= 2 - q; a++) B.put(a, y + 1 + q, -half - 1, q === 2 ? gold : roof);
    y += 2;
    half = Math.max(3, half - 1);
  }
  B.steps(0, y, 0, half + 1, Math.max(1, half - 1), roof);
  const top = y + Math.max(1, half - 1);
  B.put(-half + 1, top + 1, 0, gold); B.put(half - 1, top + 1, 0, gold);
}

function canal(B) {
  const bricks = ['#a5523c', '#7a3b2e', '#d8c4a0', '#3d5a4c', '#c9a35a', '#8b3a3a', '#e3d3b3'];
  const n = B.ri(3, 5);
  const widths = Array.from({ length: n }, () => B.ri(5, 7));
  const total = widths.reduce((s, w) => s + w, 0);
  let x = -Math.floor(total / 2);
  const d = 8, z0 = -4;
  for (let h = 0; h < n; h++) {
    const w = widths[h], H = B.ri(10, 16), col = B.pick(bricks);
    const trim = col === '#e3d3b3' || col === '#d8c4a0' ? '#5b4a44' : '#fbf7ef';
    B.shell(x, 0, z0, w, H, d, 4, (a, b, j, o) => {
      if (!o.edge) return '#cdbfa8';
      if (o.face === 'front' || o.face === 'back') {
        const mid = Math.floor(w / 2);
        if (o.face === 'front' && j < 3 && a === mid) return j === 2 ? trim : '#2f4f3f';
        if (j % 4 === 3 && a > 0 && a < w - 1) return trim;
        if ((j % 4 === 1 || j % 4 === 2) && a > 0 && a < w - 1 && a % 2 === 1) return B.r() < 0.15 ? glow('#ffd58a', 1.3) : glass('#9fcdf2');
      }
      return col;
    });
    // stepped gable, extruded through the depth
    for (let l = 0; ; l++) {
      const hw = Math.floor((w - 1) / 2) - Math.floor(l / 2);
      if (hw < 0) break;
      const c = Math.floor((w - 1) / 2);
      for (let a = c - hw; a <= c + hw + ((w - 1) % 2); a++) for (let b = 0; b < d; b++) {
        const face = b === 0 || b === d - 1;
        B.put(x + a, H + l, z0 + b, face ? (l % 2 === 1 && (a === c - hw || a === c + hw + ((w - 1) % 2)) ? trim : col) : '#5b4a44');
      }
    }
    B.put(x + Math.floor((w - 1) / 2), H + 1, z0 - 1, '#3b2f2a');
    x += w;
  }
}

function deco(B) {
  const lime = B.pick(['#eadfcc', '#e3d6c0', '#d9d3c9', '#dfe6ea', '#e9d2c4']), gold = B.pick(['#d9a648', '#c9b28a', '#5aa39a']), dark = B.pick(['#5b6b7a', '#4a5a6a', '#6b5b6a']);
  let half = B.ri(6, 7), y = 0;
  const secs = [B.ri(16, 22), B.ri(10, 14), B.ri(7, 9)];
  for (let j = 0; j < secs[0]; j++) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) B.put(a, j, b, steel('#8a93a6'));
  for (const H of secs) {
    B.shell(-half, y, -half, half * 2 + 1, H, half * 2 + 1, 4, (a, b, j, o) => {
      if (!o.edge) return '#cfc6b8';
      if (o.corner) return steel('#8a93a6');
      if (o.along === 1 || o.along === o.len - 2) return lime;
      if (j === H - 1) return gold;
      if (j % 4 === 0) return dark;
      return o.along % 2 === 1 ? (B.r() < 0.12 ? glow('#ffd58a', 1.2) : glass('#8fc4ee')) : lime;
    });
    y += H;
    half -= 2;
    if (half < 2) break;
  }
  for (let l = 0; l < 4; l++) {
    const h = half - l;
    if (h < 0) break;
    for (let a = -h; a <= h; a++) for (let b = -h; b <= h; b++)
      if (Math.max(Math.abs(a), Math.abs(b)) >= h - 1 || h <= 1) for (let q = 0; q < 2; q++) B.put(a, y + l * 2 + q, b, q ? gold : lime);
  }
  const top = y + 8;
  for (let j = 0; j < 9; j++) B.put(0, top + j, 0, '#cfd6e0');
  B.put(0, top + 9, 0, glow('#ff5a5a', 2.6));
}

function church(B) {
  const brick = B.pick(['#c0473f', '#b8433b', '#d0584a']), trim = '#f4efe6';
  const palettes = [['#2f9e6b', '#f4efe6'], ['#d8343a', '#f2c14e'], ['#2d6cc0', '#f4efe6'], ['#e8b64a'], ['#2f9e6b', '#f2c14e'], ['#7a4fb0', '#f4efe6']];
  const hw = 7, hd = 5, H = 9;
  B.shell(-hw, 0, -hd, hw * 2 + 1, H, hd * 2 + 1, 4, (a, b, j, o) => {
    if (!o.edge) return '#d9cfc2';
    if (o.corner || j === H - 1 || j === H - 2) return trim;
    if (j >= 3 && j <= 5 && o.along % 3 === 1) return j === 5 ? trim : glass('#9fcdf2');
    return brick;
  });
  const dh = B.ri(8, 12);
  B.cylinder(0, H, 0, 3, dh, (a, b, j, ring, ang) => ring ? (j % 4 === 2 && Math.round(ang * 4) % 2 === 0 ? glass('#9fcdf2') : trim) : '#d9cfc2', 4);
  for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (Math.hypot(a, b) <= 3.5) B.put(a, H + dh, b, trim);
  B.onion(0, H + dh + 1, 0, 4.2, B.pick(palettes));
  for (const [cx, cz] of [[-5, -3], [5, -3], [-5, 3], [5, 3]]) {
    const th = B.ri(4, 6);
    B.cylinder(cx, H, cz, 1.6, th, (a, b, j, ring) => ring ? (j === th - 1 ? trim : brick) : brick, 3);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.hypot(a, b) <= 2) B.put(cx + a, H + th, cz + b, trim);
    B.onion(cx, H + th + 1, cz, 2.1, B.pick(palettes));
  }
}

function palace(B) {
  const sand = B.pick(['#ead2a4', '#e6c896', '#f0dcb4']), tile = '#2a7bb8', arch = '#1f5f6a', gold = '#e3b04b';
  const domeCol = B.pick(['#3bb0a6', '#e3b04b', '#3d8fd1', '#2e9e6a', '#1f5fa8', '#c9524a']);
  const hw = B.ri(8, 10), hd = 6, H = 8;
  B.shell(-hw, 0, -hd, hw * 2 + 1, H, hd * 2 + 1, 4, (a, b, j, o) => {
    if (!o.edge) return '#dcc49a';
    if (j === 6) return tile;
    if (!o.corner && o.along % 4 >= 1 && o.along % 4 <= 2 && j < 5 && o.along < o.len - 1) return j === 4 ? sand : arch;
    return sand;
  });
  B.cylinder(0, H, 0, 4, 3, (a, b, j, ring) => ring ? (j === 1 ? tile : sand) : sand, 2);
  B.dome(0, H + 3, 0, 5.5, domeCol);
  for (let j = 1; j <= 3; j++) B.put(0, H + 3 + 6 + j, 0, gold);
  const count = B.r() < 0.5 ? 2 : 4;
  const spots = count === 2 ? [[-hw - 2, -hd - 2], [hw + 2, -hd - 2]] : [[-hw - 2, -hd - 2], [hw + 2, -hd - 2], [-hw - 2, hd + 2], [hw + 2, hd + 2]];
  for (const [cx, cz] of spots) {
    const mh = B.ri(20, 26);
    for (let j = 0; j < mh; j++) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      if (a === 0 && b === 0 && j % 5) continue;
      B.put(cx + a, j, cz + b, j % 6 === 5 ? tile : sand);
    }
    const bj = Math.floor(mh * 0.7);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) B.put(cx + a, bj, cz + b, sand);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) B.put(cx + a, mh, cz + b, sand);
    B.onion(cx, mh + 1, cz, 1.3, [domeCol]);
  }
}

function santorini(B) {
  const white = '#fbfaf5', blue = B.pick(['#2f6fd6', '#2a5fb8', '#3b7fe0', '#1f9ac0', '#5a6fd8']);
  const plots = [];
  for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) {
    if ((gx || gz) && B.r() < 0.2) continue;
    plots.push([gx * 5, gz * 5, B.ri(1, 3) + (gx === 0 && gz === 0 ? 1 : 0)]);
  }
  plots.sort((p, q) => p[2] - q[2]);
  for (const [px, pz, s] of plots) {
    const H = s * 4;
    B.shell(px - 2, 0, pz - 2, 5, H, 5, 4, (a, b, j, o) => {
      if (!o.edge) return '#efece4';
      if (o.along === 2 && j % 4 >= 1 && j % 4 <= 2 && !o.corner) return (j % 4 === 1 && j < 4) ? blue : (B.r() < 0.6 ? blue : white);
      return white;
    });
  }
  const tallest = plots[plots.length - 1];
  B.dome(tallest[0], tallest[2] * 4, tallest[1], 2.4, blue, 3);
  B.put(tallest[0], tallest[2] * 4 + 4, tallest[1], white);
  const second = plots[Math.max(0, plots.length - 2)];
  const by = second[2] * 4;
  for (let a = -1; a <= 1; a++) for (let j = 0; j < 5; j++) {
    if (a === 0 && j >= 1 && j <= 2) continue;
    B.put(second[0] + a, by + j, second[1], white);
  }
  B.put(second[0], by + 2, second[1], '#e8b64a');
  B.put(second[0], by + 5, second[1], blue);
}

function clock(B) {
  const sand = B.pick(['#cdb07a', '#c9a96f', '#d4b884', '#b9a68f', '#c79d7f']), line = '#a98b55', spire = B.pick(['#3f5a4e', '#4a5160', '#5a3f3f', '#3f4a6a']), gold = '#e8b64a';
  const half = 4, H = B.ri(30, 36), tx = -6;
  B.shell(tx - half, 0, -half, half * 2 + 1, H, half * 2 + 1, 4, (a, b, j, o) => {
    if (!o.edge) return '#b89b66';
    if (o.corner) return steel('#9a9280');
    if (j < H - 13 && o.along % 2 === 0 && !o.corner) return line;
    if (j < H - 13 && j % 6 === 3 && o.along === 4) return glass('#9fcdf2');
    return sand;
  });
  // clock faces
  const cy = H - 7;
  for (let u = -3; u <= 3; u++) for (let v = -3; v <= 3; v++) {
    const d = Math.hypot(u, v);
    if (d > 3.3) continue;
    let c = d > 2.4 ? '#3b3226' : glow('#fff6d8', 1.2);
    if ((u === 0 && v >= 0 && v <= 2) || (v === 0 && u >= 0 && u <= 2)) c = '#2b241c';
    B.set(tx + u, cy + v, -half - 1, c); B.set(tx - u, cy + v, half + 1, c);
    B.set(tx - half - 1, cy + v, u, c); B.set(tx + half + 1, cy + v, -u, c);
  }
  for (let j = 0; j < 4; j++) for (let a = -half; a <= half; a++) for (let b = -half; b <= half; b++) {
    const m = Math.max(Math.abs(a), Math.abs(b));
    if (m !== half) { if (j === 0) B.put(tx + a, H + j, b, sand); continue; }
    const along = Math.abs(a) === half ? b : a;
    if (j >= 1 && j <= 2 && Math.abs(along) <= 2 && Math.abs(along) >= 1) continue;
    B.put(tx + a, H + j, b, sand);
  }
  B.steps(tx, H + 4, 0, half, half, spire);
  for (let j = 0; j < 3; j++) B.put(tx, H + 4 + half + 1 + j, 0, gold);
  // gothic hall
  B.shell(tx + half + 1, 0, -4, 14, 10, 9, 4, (a, b, j, o) => {
    if (!o.edge) return '#b89b66';
    if (j >= 2 && j <= 6 && o.along % 3 === 1 && !o.corner) return j === 6 ? line : glass('#9fcdf2');
    return sand;
  });
  for (let l = 0; l < 5; l++) for (let a = 0; a < 14; a++) for (let b = l; b < 9 - l; b++) B.put(tx + half + 1 + a, 10 + l, -4 + b, l === 4 ? gold : '#6b6f78');
}

export const STYLES = [
  { id: 'cn', bg: '#ffe9d6', country: '中国', title: '飞檐宝塔', cities: ['北京', '西安', '苏州', '杭州'], color: '#c2412f', gen: pagoda, v: 3.2 },
  { id: 'jp', bg: '#fbe8dc', country: '日本', title: '天守阁', cities: ['姬路', '大阪', '名古屋', '熊本'], color: '#4a5160', gen: castle, v: 3.0 },
  { id: 'nl', bg: '#fde6d8', country: '荷兰', title: '运河排屋', cities: ['阿姆斯特丹', '代尔夫特', '乌得勒支'], color: '#e07a2f', gen: canal, v: 2.4 },
  { id: 'us', bg: '#dde9f4', country: '美国', title: '装饰艺术大楼', cities: ['纽约', '芝加哥', '迈阿密'], color: '#2d6cc0', gen: deco, v: 2.6 },
  { id: 'ru', bg: '#e2efe2', country: '俄罗斯', title: '洋葱顶教堂', cities: ['莫斯科', '圣彼得堡', '喀山'], color: '#2f9e6b', gen: church, v: 3.4 },
  { id: 'me', bg: '#f8e5bd', country: '中东', title: '穹顶宫殿', cities: ['伊斯法罕', '迪拜', '开罗'], color: '#c9962f', gen: palace, v: 2.8 },
  { id: 'gr', bg: '#d9ecfa', country: '希腊', title: '蓝顶白屋', cities: ['圣托里尼', '米科诺斯', '雅典'], color: '#2f6fd6', gen: santorini, v: 2.5 },
  { id: 'uk', bg: '#efe4d2', country: '英国', title: '哥特钟楼', cities: ['伦敦', '约克', '牛津'], color: '#8a6a3a', gen: clock, v: 2.9 },
];

// Keep only blocks that connect to the ground, so nothing floats at the start.
function grounded(list) {
  const map = new Map(list.map(b => [b[0] + ',' + b[1] + ',' + b[2], b]));
  const seen = new Set(), q = [];
  for (const b of list) if (b[1] === 0) { const k = b[0] + ',' + b[1] + ',' + b[2]; seen.add(k); q.push(b); }
  while (q.length) {
    const [i, j, k] = q.pop();
    for (const [a, c, e] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const key = (i + a) + ',' + (j + c) + ',' + (k + e);
      if (map.has(key) && !seen.has(key)) { seen.add(key); q.push(map.get(key)); }
    }
  }
  return list.filter(b => seen.has(b[0] + ',' + b[1] + ',' + b[2]));
}

export function generate(styleIndex, seed) {
  const style = STYLES[styleIndex];
  const r = rng(seed);
  const B = new Builder(r);
  style.gen(B);
  const blocks = grounded([...B.map.values()]);
  let maxH = 0, maxR = 0;
  for (const [i, j, k] of blocks) { maxH = Math.max(maxH, j); if (j === 0) maxR = Math.max(maxR, Math.hypot(i, k)); }
  const city = style.cities[Math.floor(r() * style.cities.length)];
  return { style, blocks, count: blocks.length, maxH, maxR, name: `${city} · ${style.title}` };
}

// A complex: 3–4 smaller buildings of different styles sharing one plot.
const PLACES = ['滨海', '老城', '中央', '河畔', '山丘', '港口', '花园', '广场'];
export function generateCluster(seed) {
  const r = rng(seed);
  const n = r() < 0.5 ? 3 : 4;
  const a0 = r() * Math.PI * 2;
  const spots = n === 3
    ? [0, 1, 2].map(k => [Math.cos(a0 + k * 2.094) * 16, Math.sin(a0 + k * 2.094) * 16])
    : [[-13, -13], [13, -13], [-13, 13], [13, 13]];
  const limit = n === 3 ? 10.5 : 11.5;
  const map = new Map(), parts = [], used = new Set();
  let vSum = 0;
  for (const [ox, oz] of spots) {
    let g = null;
    for (let t = 0; t < 60 && !g; t++) {
      let si = Math.floor(r() * STYLES.length);
      if (used.has(si) && t < 40) continue;
      const cand = generate(si, Math.floor(r() * 1e9));
      let R = 0;
      for (const [i, , k] of cand.blocks) R = Math.max(R, Math.hypot(i, k));
      if (R <= limit) { g = cand; used.add(si); }
    }
    if (!g) continue;
    const rot = Math.floor(r() * 4);
    for (const [i, j, k, spec] of g.blocks) {
      let x = i, z = k;
      for (let q = 0; q < rot; q++) [x, z] = [-z, x];
      x += Math.round(ox); z += Math.round(oz);
      const key = x + ',' + j + ',' + z;
      if (!map.has(key)) map.set(key, [x, j, z, spec, parts.length]);
    }
    parts.push({ country: g.style.country, color: g.style.color, title: g.style.title });
    vSum += g.style.v;
  }
  const blocks = [...map.values()];
  let maxH = 0, maxR = 0;
  for (const [i, j, k] of blocks) { maxH = Math.max(maxH, j); if (j === 0) maxR = Math.max(maxR, Math.hypot(i, k)); }
  const style = { country: `建筑群 · ${parts.length} 栋`, color: '#45394a', v: vSum / parts.length };
  const name = `${PLACES[Math.floor(r() * PLACES.length)]}建筑群`;
  return { style, blocks, count: blocks.length, maxH, maxR, name, cluster: true, parts };
}

/* ---------------- wonders (one boss per company rank) ---------------- */

function leaning(B) {
  const marble = '#f4efe4', grey = '#d9d3c6', arch = '#8f8a80';
  const r = 4, H = 48;
  for (let j = 0; j < H; j++) {
    const seg = Math.floor(j / 6), off = Math.floor(seg * 0.55), floor = j % 6 === 0;
    for (let a = -r - 3; a <= r + 3; a++) for (let b = -r - 3; b <= r + 3; b++) {
      const d = Math.hypot(a, b), ang = Math.round((Math.atan2(b, a) + Math.PI) * 8 / Math.PI);
      if (d <= r + 0.5 && d > r - 0.9) B.put(a + off, j, b, j >= 6 && j % 6 >= 2 && j % 6 <= 4 && ang % 2 ? arch : marble);
      else if (floor && d <= r + 0.5) B.put(a + off, j, b, grey);
      if (j >= 6 && floor && d <= r + 2.3 && d > r + 0.4) B.put(a + off, j, b, grey);
      if (j >= 6 && !floor && d <= r + 2.3 && d > r + 1.4 && ang % 2 === 0) B.put(a + off, j, b, marble);
    }
  }
  const top = Math.floor(Math.floor(H / 6) * 0.55);
  B.cylinder(top, H, 0, 2.5, 5, (a, b, j, ring) => ring ? (j === 2 ? glow('#ffe08a', 1.5) : marble) : grey, 4);
  B.dome(top, H + 5, 0, 2.6, grey, 3);
}
function pyramid(B) {
  const sand = ['#e6c98f', '#dcbc80', '#ecd29b'], ridge = steel('#c9a45a');
  const H = 18, base = 17;
  for (let l = 0; l < H; l++) {
    const h = base - l;
    for (let a = -h; a <= h; a++) for (let b = -h; b <= h; b++) {
      const m = Math.max(Math.abs(a), Math.abs(b));
      const shell = m >= h - 2, floor = (l === 2 || l === 7 || l === 12) && m < h - 2;
      const wall = l > 2 && l < 12 && (a === 0 || b === 0) && m < h - 2 && m > 2 && (l % 5 !== 4);
      if (!(shell || floor || wall || l === H - 1)) continue;
      B.put(a, l, b, Math.abs(a) === Math.abs(b) && shell ? ridge : B.pick(sand));
    }
  }
  for (let j = 0; j < 3; j++) for (let a = -1; a <= 1; a++) B.set(a, j, -base + 1, j === 2 ? '#8a6a3a' : '#6b4f2a');
  B.put(0, H, 0, glow('#ffd34d', 1.8));
}
function bridge(B) {
  const red = steel('#c8553d'), deck = '#8e939f', rail = '#d0d4dc', stone = '#bfb6a8', L = 27, dJ = 10, top = 34;
  for (const sx of [-1, 1]) for (let x = L - 2; x <= L; x++) for (let z = -4; z <= 4; z++) for (let j = 0; j < dJ; j++) B.put(sx * x, j, z, stone);
  for (const tx of [-13, 13]) {
    for (const tz of [-4, 4]) for (let j = 0; j <= top; j++) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) B.put(tx + a, j, tz + b - (tz > 0 ? 1 : 0), red);
    for (const bj of [dJ - 1, 22, top]) for (let z = -4; z <= 4; z++) for (let a = 0; a < 2; a++) B.put(tx + a, bj, z, red);
  }
  for (let x = -L; x <= L; x++) for (let z = -3; z <= 3; z++) {
    B.put(x, dJ, z, z === 0 && (x & 3) < 2 ? '#f3e7b8' : deck);
    if (Math.abs(z) === 3) B.put(x, dJ + 1, z, rail);
  }
  const cableY = x => {
    const ax = Math.abs(x);
    if (ax <= 13) return Math.round(dJ + 3 + (top - dJ - 3) * Math.pow(ax / 13, 2));
    return Math.round(top - (top - dJ - 2) * ((ax - 13) / (L - 13)));
  };
  for (const z of [-4, 4]) {
    let prev = null;
    for (let x = -L; x <= L; x++) {
      const y = cableY(x);
      const lo = prev === null ? y : Math.min(prev, y), hi = prev === null ? y : Math.max(prev, y);
      for (let j = lo; j <= hi; j++) B.put(x, j, z, red);
      prev = y;
      if (x % 3 === 0) for (let j = dJ + 1; j < y; j++) B.put(x, j, z, '#9aa0ab');
    }
  }
  // wooden scaffolding along the deck and a convoy of wooden crates: fuel for fire and the tornado
  for (let x = -L + 3; x <= L - 3; x++) for (const z of [-2, 2]) {
    if (Math.abs(x) >= 12 && Math.abs(x) <= 15) continue;
    if (x % 4 === 0) for (let j = 1; j <= 5; j++) B.put(x, dJ + j, z, wood('#b98a5a'));
    B.put(x, dJ + 5, z, wood('#a6784c'));
  }
  for (const [x, z, c] of [[-24, -1, '#c98a55'], [-9, -1, '#b5793f'], [3, -1, '#d09a62'], [18, -1, '#c98a55']])
    for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) for (let j = 1; j <= 3; j++) B.put(x + a, dJ + j, z + b, wood(j === 3 ? '#8a5a35' : c));
}
function skycastle(B) {
  const rock = ['#a39a90', '#8f877e', '#b3aba1'], white = '#f1ede4', blue = '#3d6fb6';
  for (let j = 0; j < 20; j++) {
    const r = 9 - j * 0.24, R = Math.ceil(r);
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
      const d = Math.hypot(a, b);
      if (d <= r && (d > r - 2 || j % 5 === 0)) B.put(a, j, b, B.pick(rock));
    }
  }
  for (let j = 0; j < 20; j++) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.hypot(a, b) <= 2.3) B.set(a, j, b, steel('#7d8799'));
  for (let a = -11; a <= 11; a++) for (let b = -11; b <= 11; b++) if (Math.hypot(a, b) <= 11) B.put(a, 20, b, Math.hypot(a, b) > 10 ? B.pick(rock) : '#8fd06a');
  for (let j = 21; j <= 27; j++) for (let a = -11; a <= 11; a++) for (let b = -11; b <= 11; b++) {
    const d = Math.hypot(a, b);
    if (d <= 10.5 && d > 9.5 && (j < 27 || Math.round(Math.atan2(b, a) * 6) % 2 === 0)) B.put(a, j, b, white);
  }
  for (let q = 0; q < 4; q++) {
    const cx = Math.round(Math.cos(q * Math.PI / 2 + Math.PI / 4) * 10), cz = Math.round(Math.sin(q * Math.PI / 2 + Math.PI / 4) * 10);
    B.cylinder(cx, 21, cz, 2, 10, (a, b, j, ring) => ring ? (j === 6 ? glass('#9fcdf2') : white) : white, 4);
    for (let y = 0; y < 4; y++) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.hypot(a, b) <= 2.4 - y * 0.7) B.put(cx + a, 31 + y, cz + b, blue);
  }
  B.shell(-3, 21, -3, 7, 20, 7, 4, (a, b, j, o) => !o.edge ? '#d9d4ca' : (!o.corner && j % 4 === 2 && o.along === 3 ? glass('#9fcdf2') : white));
  B.steps(0, 41, 0, 4, 4, blue);
  for (let j = 0; j < 3; j++) B.put(0, 46 + j, 0, '#e8b64a');
}
function babel(B) {
  const bands = ['#d9b98a', '#c9a577'], arch = '#6e5a44';
  for (let t = 0; t < 10; t++) {
    const R = 15 - t * 1.3, y0 = t * 6, Rc = Math.ceil(R) + 1;
    for (let j = 0; j < 6; j++) for (let a = -Rc; a <= Rc; a++) for (let b = -Rc; b <= Rc; b++) {
      const d = Math.hypot(a, b);
      if (d > R + 0.4) continue;
      if (j === 0 && d > R - 3) { B.put(a, y0, b, bands[t % 2]); continue; }
      if (d <= R - 1.5) continue;
      const sector = Math.floor((Math.atan2(b, a) + Math.PI) / (Math.PI * 2) * (10 + t)) % 2;
      const band = bands[(t + (j > 4 ? 1 : 0)) % 2];
      let spec = j >= 2 && j <= 4 && sector ? arch : band;
      if (t < 3 && !(j >= 2 && j <= 4 && sector)) spec = sector ? steel('#8a93a6') : band;          // steel arches
      else if (t >= 3 && t < 7) spec = j >= 2 && j <= 4 && sector ? wood('#8a5a35') : wood(t % 2 ? '#c49a6c' : '#b5895a'); // wooden galleries
      else if (t >= 7 && j >= 1 && j <= 4) spec = sector ? glass('#bfe6ff') : glow('#ffe7a6', 1.2);   // glass temple
      B.put(a, y0 + j, b, spec);
    }
  }
  for (let j = -6; j < 5; j++) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) B.put(a, 60 + j, b, j === 4 ? glow('#ffd34d', 2) : '#e9d3a8');
}

export const WONDERS = [
  { id: 'lean', name: '大理石斜塔', gen: leaning, v: 3.4, price: 4500 },
  { id: 'pyr', name: '沙漠金字塔', gen: pyramid, v: 3.0, price: 9000, vaults: 5 },
  { id: 'bridge', name: '跨海大桥', gen: bridge, v: 3.6, price: 15000 },
  { id: 'sky', name: '云端城堡', gen: skycastle, v: 3.8, price: 24000 },
  { id: 'babel', name: '巴别塔', gen: babel, v: 4.0, price: 38000, pipes: 4 },
];
export function generateWonder(idx) {
  const W = WONDERS[idx];
  const B = new Builder(rng(1000 + idx));
  W.gen(B);
  const blocks = grounded([...B.map.values()]);
  let maxH = 0, maxR = 0;
  for (const [i, j, k] of blocks) { maxH = Math.max(maxH, j); if (j === 0) maxR = Math.max(maxR, Math.hypot(i, k)); }
  return { style: { country: '世界奇观', color: '#c9962f', v: W.v }, blocks, count: blocks.length, maxH, maxR, name: W.name, wonder: idx };
}
