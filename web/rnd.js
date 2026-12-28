/* 랜덤 뽑기: 스프라이트를 K(반사)·T(투과)·D(높이)·A(윤곽)·G(반짝임) 캔버스에 쌓는다.
   좌표는 mm, 가운데 (0,0), y 위쪽. 틀은 96x120, 탑로더는 77x101. 같은 번호 = 같은 배치. */
const Rnd = (() => {
'use strict';
const FW = 96, FH = 120, PPMM = 25, HMAX = 12, FACE = { x: 0, y: 3, a: 18, b: 26 };
const CH = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const COLORS = [['r', '랜덤'], ['purple', '보라'], ['pink', '핑크'], ['sky', '하늘'], ['black', '블랙'], ['red', '레드'], ['mint', '민트'], ['yellow', '노랑'], ['silver', '실버'], ['gold', '골드'], ['photo', '사진에 맞춤']];
const MOTIFS = [['r', '랜덤'], ['bow', '리본'], ['moon', '달'], ['star', '별'], ['heart', '하트'], ['butterfly', '나비'], ['flower', '꽃'], ['gem', '보석'], ['shell', '조개'], ['berry', '과일'], ['candy', '캔디'], ['ghost', '유령']];
const AMOUNTS = [['r', '랜덤'], ['calm', '담백'], ['mid', '적당히'], ['full', '가득']];
/* [색 묶음, 바탕, 주색 60, 보조 30, 포인트 10] */
const PAL = [
  ['purple', '#e4deee', '#bba4e8', '#f3eefc', '#6b46b0'], ['purple', '#e7e0e8', '#d3b6e6', '#fbf4fa', '#e79ac4'], ['purple', '#d9d5e6', '#8f78c8', '#d9d0f4', '#2e2545'],
  ['pink', '#f3e3e6', '#f4b3c8', '#fff3f5', '#d9577f'], ['pink', '#efe2e2', '#e9a0b4', '#fbe6da', '#a83a55'], ['pink', '#f2e4ea', '#ffc4dc', '#fdfbff', '#b79be8'],
  ['sky', '#dde9f0', '#a9d4f2', '#f5fbff', '#4f8fc8'], ['sky', '#e0e8ee', '#bfe0ee', '#fdfdfd', '#f2a9c4'], ['sky', '#d6e0ec', '#86afe0', '#e3ecfa', '#2f4a82'],
  ['black', '#dcd9de', '#35303a', '#8d8794', '#e9e6ee'], ['black', '#d8d5dc', '#2b2733', '#6a4f9c', '#cbb8ec'], ['black', '#ded8d8', '#2e2a2c', '#f1ece8', '#b32d45'], ['black', '#d6dae0', '#262a33', '#3b5a9c', '#dfe5ee'],
  ['red', '#efe0dc', '#c9354a', '#fbeee9', '#7a1426'], ['red', '#eae2da', '#d94b4b', '#fdf6ec', '#2f2a2c'], ['red', '#f0e0e2', '#b72a44', '#f3b4c0', '#f8efe4'],
  ['mint', '#dfece7', '#a8e0cc', '#f6fffb', '#3f9d86'], ['mint', '#e2ece4', '#bfe6c8', '#fff8e8', '#f0a1a8'], ['mint', '#dbe9ea', '#8fd3d0', '#e8fbfa', '#8a7cc8'],
  ['yellow', '#efeadb', '#f7df8a', '#fffaea', '#e59a3c'], ['yellow', '#eeeada', '#fbe9a6', '#ffffff', '#8fc0e8'], ['yellow', '#ece6d8', '#f2cf66', '#fbf1d2', '#8a5a32'],
  ['silver', '#dfe1e5', '#a3adc0', '#dfe5f0', '#59637a'], ['silver', '#dcdee6', '#a9aecb', '#e4e2f2', '#6f68a8'], ['silver', '#dde2e4', '#9fb0ba', '#e6eef2', '#2f333b'],
  ['gold', '#ebe4d8', '#dfc07e', '#fbf4e2', '#9a7536'], ['gold', '#e9e2dc', '#e0bb93', '#fff7f0', '#b5636a'], ['gold', '#dcd7cd', '#dcb25e', '#f6ecd4', '#a83f4c'],
];

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const cx2 = c => c.getContext('2d', { willReadFrequently: true });
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = a => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
function hsl(h) {
  const [r, g, b] = (typeof h === 'string' ? rgb(h) : h).map(v => v / 255), M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m, l = (M + m) / 2;
  const H = !d ? 0 : M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [H * 60, d ? d / (1 - Math.abs(2 * l - 1) + 1e-6) : 0, l];
}
function hsl2hex(h, s, l) {
  const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return hex([f(0), f(8), f(4)]);
}
function rngOf(seed) {
  let a = seed >>> 0;
  const f = () => { a = a + 0x6D2B79F5 >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  f.r = (x, y) => x + (y - x) * f(); f.pick = l => l[f() * l.length | 0];
  return f;
}
/* 번호 30비트 = 색 4 | 포인트 4 | 양 2 | 무작위 20 */
function encode(o) {
  let n = (((COLORS.findIndex(c => c[0] === o.color) << 26) | (MOTIFS.findIndex(c => c[0] === o.motif) << 22) | (AMOUNTS.findIndex(c => c[0] === o.amount) << 20) | (o.rand & 0xfffff)) >>> 0), s = '';
  for (let i = 0; i < 6; i++) { s = CH[n % 32] + s; n = Math.floor(n / 32); }
  return s;
}
function decode(s) {
  s = String(s).toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (s.length !== 6) return null;
  let n = 0;
  for (const c of s) { const i = CH.indexOf(c); if (i < 0) return null; n = n * 32 + i; }
  const c = COLORS[(n >>> 26) & 15], m = MOTIFS[(n >>> 22) & 15], a = AMOUNTS[(n >>> 20) & 3];
  if (!c || !m || !a || c[0] === 'r' || m[0] === 'r' || a[0] === 'r') return null;
  return { color: c[0], motif: m[0], amount: a[0], rand: n & 0xfffff };
}

/* ---------- 자료 ---------- */
let parts = [], atlas = [], placeholder = false;
const cache = new Map();
async function img(b64) {
  const i = new Image(); i.src = 'data:image/webp;base64,' + b64;
  try { await i.decode(); return i; } catch (e) { return new Promise((res, rej) => { i.onload = () => res(i); i.onerror = rej; }); }
}
function crop(source, p, W, H, k = 1) {
  const c = mk(W, H), x = cx2(c); x.imageSmoothingQuality = 'high';
  x.drawImage(source, p.x * k, p.y * k, p.w_px * k, p.h_px * k, 0, 0, W, H);
  return x;
}
async function init(data) {
  if (parts.length) return;
  const idx = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(data.index), c => c.charCodeAt(0))));
  const n = 1 + Math.max(...idx.parts.map(p => p.atlas));
  for (let i = 0; i < n; i++) {
    atlas[i] = {};
    for (const k of ['k', 't', 'd', 'g']) if (data[k + i]) atlas[i][k] = await img(data[k + i]);
  }
  const ppm = idx.ppmm || PPMM;
  parts = idx.parts.map(p => {
    const local = p.cx <= p.w_px && p.cy <= p.h_px;
    const q = Object.assign({}, p, { ppm, ox: local ? p.cx : p.cx - p.x, oy: local ? p.cy : p.cy - p.y, z0: p.z0 || 0 });
    /* 실제 크기(그림자 여백 제외)와, 색을 못 바꾸는 부품의 평균색 */
    const W = Math.max(8, p.w_px >> 2), H = Math.max(8, p.h_px >> 2), d = crop(atlas[p.atlas].d, p, W, H).getImageData(0, 0, W, H).data;
    const k = crop(atlas[p.atlas].k, p, W, H).getImageData(0, 0, W, H).data;
    let x0 = W, x1 = 0, y0 = H, y1 = 0, top = 0, m = 0, col = [0, 0, 0];
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) if (d[i] > 5) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); top = Math.max(top, d[i]);
      m++; for (let c = 0; c < 3; c++) col[c] += k[i + c];
    }
    q.vw = Math.max(.6, (x1 - x0 + 1) / W * p.w_px / ppm); q.vh = Math.max(.6, (y1 - y0 + 1) / H * p.h_px / ppm);
    q.top = top / 255 * HMAX; q.mean = col.map(v => v / Math.max(1, m));
    return q;
  });
  placeholder = !!idx.placeholder;
}

/* ---------- 색 ---------- */
/* 화면 배경: 카드가 살게 진한 색 (검은 카드는 중간 밝기) */
function deepBg(pal) {
  if (pal[0] === 'black') { const [h, q] = hsl(hsl(pal[3])[1] > .25 && hsl(pal[3])[2] < .75 ? pal[3] : pal[4]); return hsl2hex(h, Math.min(.42, q), .7); }
  if (pal[0] === 'yellow') return hsl2hex(212, .42, .36);
  if (pal[0] === 'gold') return hsl2hex(345, .34, .23);
  const [h, q] = hsl(pal[2]); return hsl2hex(h, Math.min(.5, Math.max(.16, q * .8)), h > 40 && h < 170 ? .24 : .3);
}
function photoPalette(photo) {
  const W = 48, H = 72, x = cx2(mk(W, H)); x.drawImage(photo, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data, bins = new Float32Array(24);
  let sat = 0, lum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [h, s, l] = hsl([d[i], d[i + 1], d[i + 2]]); lum += l;
    let w = s * (1 - Math.abs(2 * l - 1)); sat += w;
    if (h > 8 && h < 45 && l > .35) w *= .25; /* 살색은 덜 친다 */
    bins[h / 15 | 0] += w;
  }
  const n = d.length / 4; sat /= n; lum /= n;
  if (sat < .07) return lum < .35 ? PAL[9] : PAL[22];
  let b = 0; bins.forEach((v, i) => { if (v > bins[b]) b = i; });
  let c = -1; bins.forEach((v, i) => { const gap = Math.min((i - b + 24) % 24, (b - i + 24) % 24); if (gap > 3 && (c < 0 || v > bins[c])) c = i; });
  const h = b * 15 + 7, h2 = bins[c] > bins[b] * .2 ? c * 15 + 7 : h + 35;
  return ['photo', hsl2hex(h, .16, .89), hsl2hex(h, .58, .77), hsl2hex(h, .4, .95), hsl2hex(h2, .55, .5)];
}
function compatible(p, pal) {
  if (p.neutral !== false && p.recolor !== 'fixed') return true;
  const [h, s, l] = hsl(p.mean), dark = pal[0] === 'black';
  if (l < .28) return dark || hsl(pal[4])[2] < .25;
  if (s < .18 || l > .86) return true;
  return pal.slice(2).some(c => { const [h2, s2] = hsl(c); return s2 > .2 && Math.min(Math.abs(h - h2), 360 - Math.abs(h - h2)) < 28; });
}

/* ---------- 배치 (순수 계산) ---------- */
const inFace = (x, y, r) => ((x - FACE.x) / (FACE.a + r)) ** 2 + ((y - FACE.y) / (FACE.b + r)) ** 2 < 1;
/* 둥근 사각형 둘레를 0..1로 */
function ringPoint(t, a, b, r) {
  const sx = 2 * (a - r), sy = 2 * (b - r), q = Math.PI / 2 * r, L = 2 * (sx + sy) + 4 * q;
  let s = ((t % 1) + 1) % 1 * L;
  const seg = [[sx, u => [-(a - r) + u, b, 0]], [q, u => arc(a - r, b - r, Math.PI / 2 - u / r)], [sy, u => [a, b - r - u, -Math.PI / 2]],
    [q, u => arc(a - r, -(b - r), -u / r)], [sx, u => [a - r - u, -b, Math.PI]], [q, u => arc(-(a - r), -(b - r), -Math.PI / 2 - u / r)],
    [sy, u => [-a, -(b - r) + u, Math.PI / 2]], [q, u => arc(-(a - r), b - r, Math.PI - u / r)]];
  function arc(cx, cy, g) { return [cx + r * Math.cos(g), cy + r * Math.sin(g), g - Math.PI / 2]; }
  for (const [len, f] of seg) { if (s <= len) return f(s); s -= len; }
  return [-(a - r), b, 0];
}
function plan(o, photo) {
  const R = rngOf((o.rand * 2654435761 ^ (COLORS.findIndex(c => c[0] === o.color) << 3) ^ (MOTIFS.findIndex(c => c[0] === o.motif) << 9) ^ (AMOUNTS.findIndex(c => c[0] === o.amount) << 15)) >>> 0);
  const pal = o.color === 'photo' && photo ? photoPalette(photo) : R.pick(PAL.filter(p => p[0] === (o.color === 'photo' ? 'silver' : o.color)));
  const [, bg, main, sub, acc] = pal, items = [], grid = new Float32Array(FW * FH);
  const fam = m => m === 'flower' ? ['flower', 'rose'] : m === 'gem' ? ['gem', 'metal'] : m === 'berry' ? ['berry'] : [m];
  const isM = p => fam(o.motif).includes(p.motif);
  const usable = parts.filter(p => compatible(p, pal));
  const cat = c => usable.filter(p => p.cat === c);
  const colorFor = (p, role) => {
    if (p.neutral === false || p.recolor === 'fixed') return null;
    if (p.motif === 'metal') return mix(main, '#e6e8ee', .75);
    const u = pal[0] === 'black' && role !== 'hero' ? .45 + R() * .55 : R();
    let c = role === 'hero' ? (u < .72 ? main : u < .9 ? sub : acc) : u < .6 ? main : u < .9 ? sub : acc;
    if (p.motif === 'pearl' && u < .75) c = mix(sub, '#ffffff', .55);
    return role === 'tiny' ? c : vary(c);
  };
  const vary = (c, amt = 1) => { /* 같은 색도 조각마다 조금씩 다르게 (세 단계만: 캐시) */
    if (!c) return c; const u = (R() * 3 | 0) - 1, [h, q, l] = hsl(c); return hsl2hex((h + (h > 25 && h < 65 ? u * 3 - 2 : u * 9) * amt + 360) % 360, Math.min(1, q * (1 + u * .08)), Math.max(.06, Math.min(.96, l + u * .035 * amt)));
  };
  const under = (x, y, r) => {
    let s = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = Math.floor(x + i * r * .5 + 48), gy = Math.floor(60 - y - j * r * .5);
      if (gx >= 0 && gx < FW && gy >= 0 && gy < FH) { s += grid[gy * FW + gx]; n++; }
    }
    return n ? s / n : 0;
  };
  const stamp = (x, y, r, h) => {
    for (let gy = Math.max(0, 60 - y - r | 0); gy < Math.min(FH, 61 - y + r); gy++) for (let gx = Math.max(0, x + 48 - r | 0); gx < Math.min(FW, x + 49 + r); gx++)
      if ((gx + .5 - 48 - x) ** 2 + (60 - gy - .5 - y) ** 2 < r * r) grid[gy * FW + gx] = Math.max(grid[gy * FW + gx], h);
  };
  const add = (p, x, y, size, rot, color, lift) => {
    const sc = size / Math.max(p.vw, p.vh), r = Math.sqrt(p.vw * p.vh) * sc / 2;
    if (lift === undefined) lift = under(x, y, r) * .7;
    lift = Math.max(0, Math.min(Math.round(lift * 2) / 2, Math.floor((11.6 - p.top) * 2) / 2));
    const it = { p, x, y, sc, rot, color, lift, r, z: lift + p.top * sc };
    items.push(it); stamp(x, y, r * .85, lift + p.top * .75);
    return it;
  };
  const last = [];
  const fresh = list => { /* 같은 조각이 나란히 놓이지 않게 */
    const l = list.filter(p => !last.includes(p.id)), p = R.pick(l.length ? l : list);
    last.push(p.id); if (last.length > Math.min(3, list.length - 1)) last.shift();
    return p;
  };
  const rotOf = p => ['pearl', 'gem', 'cream'].includes(p.motif) || p.cat === 'tiny' || p.cat === 'bed' ? R.r(-180, 180) : R.r(-25, 25);
  const prefer = (list, share) => { const m = list.filter(isM), g = list.filter(p => p.motif === 'gem'), u = R(); return m.length && u < share ? m : g.length && u > .72 ? g : list; };
  let heroes = cat('hero').filter(isM);
  if (!heroes.length) heroes = parts.filter(p => p.cat === 'hero' && isM(p));
  if (!heroes.length) heroes = cat('mid').filter(isM);
  if (!heroes.length) heroes = cat('hero');
  const mids = cat('mid').filter(p => !['bow', 'butterfly', 'ghost'].includes(p.motif) || isM(p)), smalls = cat('small'), tinies = cat('tiny');
  const anchors = [[[-27, 40], [27, -39]], [[27, 40], [-27, -39]]][R() < .65 ? 0 : 1];
  const heroAt = (x, y, size, lift) => {
    const p = fresh(heroes); size *= R.r(.9, 1.1);
    const sc = size / Math.max(p.vw, p.vh), hw = p.vw * sc / 2, hh = p.vh * sc / 2;
    x += R.r(-2.5, 2.5); y += R.r(-2.5, 2.5);
    /* 얼굴 타원을 가리지 않게 바깥으로, 틀 밖으로는 나가지 않게 */
    for (let i = 0; i < 40 && inFace(x, y, Math.min(hw, hh) * .9); i++) { x *= 1.04; y = FACE.y + (y - FACE.y) * 1.04; }
    { const e = Math.max(hw, hh) * .08 + 1; x = Math.max(-44 + hw + e, Math.min(44 - hw - e, x)); y = Math.max(-55 + hh + e, Math.min(55 - hh - e, y)); }
    for (let i = 0; i < 20 && inFace(x, y, Math.min(hw, hh) * .9); i++) size *= .96;
    const h = add(p, x, y, size, rotOf(p) * .8, colorFor(p, 'hero'), lift === undefined ? Math.max(3.5, under(x, y, size * .3) * .7) : lift); h.z += 20; return h;
  };
  const calm = o.amount === 'calm', mat = calm ? (pal[0] === 'black' ? mix(main, sub, .1) : mix(main, sub, .55)) : null;
  const full = o.amount === 'full';
  let pool = null, chain = null;
  if (calm) {
    const mode = R() * 3 | 0; /* 0 한 줄, 1 두 모서리, 2 한 줄 + 한 모서리 */
    if (mode !== 1) {
      let list = [...smalls, ...tinies].filter(isM);
      if (!list.length) list = [...smalls, ...tinies].filter(p => ['pearl', 'heart', 'star'].includes(p.motif));
      if (!list.length) list = smalls.length ? smalls : tinies;
      const a = R.pick(list), pearls = [...smalls, ...tinies].filter(p => p.motif === 'pearl' && p.id !== a.id && (p.neutral !== false || compatible(p, pal))), b = pearls.length ? R.pick(pearls) : a;
      const s1 = R.r(3.6, 4.6), s2 = s1 * R.r(.55, .7), c1 = colorFor(a, 'hero'), c2 = colorFor(b, 'small');
      const A = 33, B = 46, rr = 5, L = 4 * (A - rr) + 4 * (B - rr) + 2 * Math.PI * rr, n = Math.round(L / ((s1 + s2) / 2 + .5) / 2) * 2;
      for (let i = 0; i < n; i++) {
        const [x, y] = ringPoint(i / n, A, B, rr);
        add(i % 2 ? b : a, x, y, i % 2 ? s2 : s1, a.motif === 'pearl' ? 0 : R.r(-8, 8), i % 2 ? c2 : c1, 0);
      }
    }
    if (mode) for (const [ax, ay] of mode === 2 ? [anchors[R() * 2 | 0]] : anchors) {
      const h = heroAt(ax * 1.02, ay * 1.04, R.r(22, 26));
      for (let i = 0; i < 3; i++) if (mids.length) {
        const p = fresh(prefer(mids, .5)), t = R.r(0, 6.28), x = h.x + Math.cos(t) * h.r * 1.1, y = h.y + Math.sin(t) * h.r * 1.1;
        if ((Math.abs(x) > 27 || Math.abs(y) > 42) && Math.abs(x) < 35 && Math.abs(y) < 47) add(p, x, y, R.r(6, 9), rotOf(p), colorFor(p, 'mid'), 0);
      }
      for (let i = 0; i < 9 && tinies.length; i++) {
        const p = fresh(tinies), t = R.r(0, 6.28), d = R.r(h.r, h.r * 1.9), x = h.x + Math.cos(t) * d, y = h.y + Math.sin(t) * d;
        if ((Math.abs(x) > 28.5 || Math.abs(y) > 43.5) && Math.abs(x) < 36 && Math.abs(y) < 48) add(p, x, y, R.r(1.4, 2.8), rotOf(p), colorFor(p, 'tiny'));
      }
    }
  } else {
    /* 1) 바탕: 크림·레진·장미 조각을 빈틈없이 두 줄(가득) 또는 한 줄(적당히)로 깐다 */
    const rows = full ? [[34, 46, 4.5, 13.2, 7.4], [27.6, 39.6, 12, 10.6, 6.6]] : [[32.6, 45.4, 5, 13.2, 7]];
    const a = full ? 25 : 26.6, b = full ? 37 : 41.4, inner = [];
    for (let i = 0; i < 120; i++) { const [x, y] = ringPoint(i / 120, a, b, 12); inner.push([x, y]); }
    const deep = pal[0] === 'black';
    pool = { inner, color: deep ? main : mix(main, '#000000', .12) };
    for (let gy = 0; gy < FH; gy++) for (let gx = 0; gx < FW; gx++) { const x = gx - 47.5, y = 59.5 - gy; if (Math.abs(x) < 38 && Math.abs(y) < 50 && (Math.abs(x) > a || Math.abs(y) > b)) grid[gy * FW + gx] = 1.4; }
    const creams = usable.filter(p => p.motif === 'cream' && p.cat === 'bed'), resins = usable.filter(p => p.motif === 'resin'), roses = usable.filter(p => p.cat === 'mid' && ['rose', 'shell'].includes(p.motif) && p.neutral !== false);
    const style = R(), beds = style < .45 && creams.length ? creams : style < .75 ? [...resins, ...resins, ...roses] : [...creams, ...resins, ...roses];
    const tones = [main, main, mix(main, acc, .22), deep ? mix(main, sub, .3) : mix(main, sub, .45), deep ? sub : mix(main, '#ffffff', .16)];
    if (beds.length) for (const [ra, rb, rad, size, gap] of rows) {
      const L = 4 * (ra + rb) - 8 * rad + 2 * Math.PI * rad, n = Math.round(L / gap), t0 = R();
      for (let i = 0; i < n; i++) {
        const p = fresh(beds), [x, y, g] = ringPoint(t0 + i / n, ra, rb, rad);
        const long = p.vw / p.vh > 1.25;
        add(p, x + R.r(-.6, .6), y + R.r(-.6, .6), size * R.r(.92, 1.08) * (long ? 1.12 : 1), long ? -g * 180 / Math.PI + R.r(-12, 12) : R.r(-180, 180), p.neutral === false ? null : vary(R.pick(tones)), 0);
      }
    }
    const zone = () => { const u = R(); return ringPoint(R(), a + (36.5 - a) * u, b + (48.5 - b) * u, 10); };
    const scatter = (list, n, lo, hi, gap, role) => {
      const done = [];
      for (let k = 0; k < n * 12 && done.length < n && list.length; k++) {
        const [x, y] = zone(), size = R.r(lo, hi);
        if (inFace(x, y, size / 2) || done.some(q => Math.hypot(q.x - x, q.y - y) < (q.size + size) * gap)) continue;
        const near = done.filter(q => Math.hypot(q.x - x, q.y - y) < (q.size + size) * 1.1).map(q => q.id), l = prefer(list, .35), l2 = l.filter(p => !near.includes(p.id));
        const p = R.pick(l2.length ? l2 : l);
        done.push({ x, y, size, id: p.id }); add(p, x, y, size, rotOf(p), colorFor(p, role));
      }
    };
    /* 2) 작은 것, 3) 중간, 4) 큰 것 */
    scatter(smalls, full ? 58 : 34, 3, 4.8, .5, 'small');
    const spots = full ? 19 : 12, t0 = R();
    for (let i = 0; i < spots && mids.length; i++) {
      const [x, y] = ringPoint(t0 + (i + R.r(-.22, .22)) / spots, full ? (i % 2 ? 28.5 : 34.5) : 33, full ? (i % 2 ? 40.5 : 46.5) : 45, 10), p = fresh(prefer(mids, .45));
      if (!inFace(x, y, 4)) add(p, x, y, R.r(8.5, 12), rotOf(p), colorFor(p, 'mid'));
    }
    const hs = [heroAt(anchors[0][0], anchors[0][1], R.r(26, 30)), heroAt(anchors[1][0], anchors[1][1], R.r(22, 26))];
    if (full) {
      const other = anchors[0][0] < 0 ? [[27, 40], [-27, -39]] : [[-27, 40], [27, -39]];
      const n = R() < .5 ? 1 : 2;
      for (let i = 0; i < n; i++) hs.push(heroAt(other[i][0], other[i][1], R.r(15, 19)));
    }
    scatter(tinies, full ? 80 : 45, 1.3, 2.7, .55, 'tiny');
    /* 5) 늘어진 줄 */
    const chains = usable.filter(p => p.cat === 'chain');
    if (chains.length && R() < (full ? .7 : .35)) {
      const p = R.pick(chains), side = anchors[1][0] > 0 ? 1 : -1;
      const P0 = [-side * 36, -24], P1 = [-side * 18, -60], P2 = [side * 14, -48];
      chain = { p };
      const len = Math.max(p.vw, p.vh), sc = len > 9 ? 9 / len : 1, step = Math.max(1.2, len * sc * .82);
      let px = P0[0], py = P0[1], acc2 = 0;
      for (let i = 1; i <= 200; i++) {
        const t = i / 200, x = (1 - t) ** 2 * P0[0] + 2 * t * (1 - t) * P1[0] + t * t * P2[0], y = (1 - t) ** 2 * P0[1] + 2 * t * (1 - t) * P1[1] + t * t * P2[1];
        acc2 += Math.hypot(x - px, y - py);
        if (acc2 >= step) { add(p, x, y, len * sc, -Math.atan2(y - py, x - px) * 180 / Math.PI + (p.vh > p.vw ? 90 : 0), p.neutral === false ? null : mix(main, '#e6e8ee', .7), 3.5).z += 10; acc2 = 0; }
        px = x; py = y;
      }
    }
  }
  items.sort((a, b) => a.z - b.z);
  return { o, pal, bg: deepBg(pal), paper: bg, items, pool, calm, mat };
}

/* ---------- 칠하기 ---------- */
function sprite(it, s) {
  const bed = it.lift === 0 && it.p.cat === 'bed', p = it.p, key = p.id + '|' + it.color + (bed ? 'b|' : '|') + s;
  let v = cache.get(key);
  if (v) return v;
  const W = Math.max(2, Math.round(p.w_px * s / p.ppm)), H = Math.max(2, Math.round(p.h_px * s / p.ppm)), A = atlas[p.atlas];
  const kx = crop(A.k, p, W, H), tx = crop(A.t, p, W, H);
  const dd = crop(A.d, p, W, H).getImageData(0, 0, W, H).data, ki = kx.getImageData(0, 0, W, H), ti = tx.getImageData(0, 0, W, H), k = ki.data, t = ti.data;
  const c = it.color ? rgb(it.color).map(v => Math.pow(v / 255, .9)) : null, op = bed ? .5 : .78;
  for (let i = 0; i < k.length; i += 4) {
    const m = Math.min(1, dd[i] / 8);
    if (c) {
      const lum = (k[i] * .3 + k[i + 1] * .6 + k[i + 2] * .1) / 255, w = Math.max(0, Math.min(1, (lum - .8) / .18)), ww = w * w * (3 - 2 * w);
      for (let j = 0; j < 3; j++) {
        const body = Math.pow(k[i + j] / 255, .82) * 255 * (c[j] + (1 - c[j]) * ww), tr = t[i + j] * (1 - m * (1 - c[j]));
        /* 속을 채운 레진처럼: 뒤가 비치는 만큼을 제 색으로 바꾼다 */
        { const v = body * .97 + tr * op * c[j] * .74, u = v < 186 ? v : 186 + 64 * Math.tanh((v - 186) / 105); k[i + j] = k[i + j] * (1 - m) + m * u; } t[i + j] = tr * (1 - m * op);
      }
    }
    if (m < 1) for (let j = 0; j < 3; j++) t[i + j] += (255 - t[i + j]) * .42 * (1 - m);
  }
  kx.putImageData(ki, 0, 0); tx.putImageData(ti, 0, 0);
  v = { k: kx.canvas, t: tx.canvas, W, H };
  cache.set(key, v);
  return v;
}
/* 높이(들어올림 반영)·윤곽·반짝임은 화면 해상도의 절반이면 충분 */
function relief(it, s) {
  const p = it.p, key = 'd|' + p.id + '|' + it.lift + '|' + s;
  let v = cache.get(key);
  if (v) return v;
  const W = Math.max(2, Math.round(p.w_px * s / p.ppm)), H = Math.max(2, Math.round(p.h_px * s / p.ppm)), A = atlas[p.atlas];
  const dx = crop(A.d, p, W, H), di = dx.getImageData(0, 0, W, H), d = di.data;
  const gx = A.g ? crop(A.g, p, W, H, A.g.width / A.d.width) : null, gi = gx && gx.getImageData(0, 0, W, H), g = gi && gi.data;
  const ax = cx2(mk(W, H)), ai = ax.createImageData(W, H), a = ai.data, up = it.lift / HMAX * 255;
  for (let i = 0; i < d.length; i += 4) {
    const raw = d[i], m = Math.min(1, raw / 6), h = raw > 2 ? Math.max(48, raw + up) : 0;
    d[i] = d[i + 1] = d[i + 2] = h; d[i + 3] = 255;
    a[i] = a[i + 1] = a[i + 2] = 255; a[i + 3] = m * 255;
    if (g) g[i + 3] = m * 255;
  }
  dx.putImageData(di, 0, 0); ax.putImageData(ai, 0, 0); if (g) gx.putImageData(gi, 0, 0);
  v = { d: dx.canvas, a: ax.canvas, g: gx && gx.canvas };
  cache.set(key, v);
  return v;
}
function place(x, it, s, image) {
  const p = it.p, k = s * it.sc;
  x.setTransform(1, 0, 0, 1, (it.x + FW / 2) * s, (FH / 2 - it.y) * s);
  x.rotate(it.rot * Math.PI / 180);
  x.drawImage(image, -p.ox / p.ppm * k, -p.oy / p.ppm * k, p.w_px / p.ppm * k, p.h_px / p.ppm * k);
}
function rr(x, a, b, r) { x.beginPath(); x.moveTo(-a + r, -b); x.arcTo(a, -b, a, b, r); x.arcTo(a, b, -a, b, r); x.arcTo(-a, b, -a, -b, r); x.arcTo(-a, -b, a, -b, r); x.closePath(); }
const toMM = (x, s) => x.setTransform(s, 0, 0, -s, FW / 2 * s, FH / 2 * s);
function trace(x, pts) { pts.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.closePath(); }
/* 빈 탑로더 + 바탕 띠 */
function base(pl, K, T, s) {
  const k = K.getContext('2d'), t = T.getContext('2d');
  k.fillStyle = '#000'; k.fillRect(0, 0, K.width, K.height); t.fillStyle = '#fff'; t.fillRect(0, 0, T.width, T.height);
  toMM(k, s); toMM(t, s);
  t.fillStyle = '#fcfcfd'; rr(t, 38.5, 50.5, 3.2); t.fill();
  t.strokeStyle = '#c4c3cb'; t.lineWidth = .35; rr(t, 38.35, 50.35, 3.1); t.stroke();
  t.strokeStyle = '#e4e3ea'; t.lineWidth = .25; rr(t, 37.2, 49.2, 2.4); t.stroke();
  k.strokeStyle = 'rgba(255,255,255,.75)'; k.lineWidth = .22; rr(k, 38, 50, 2.9); k.stroke();
  k.strokeStyle = 'rgba(255,255,255,.3)'; k.lineWidth = .18; rr(k, 36.8, 48.8, 2.2); k.stroke();
  if (pl.mat) { /* 담백: 사진 둘레를 색지로 받친다 */
    const f = x => { rr(x, 37.4, 49.4, 2.6); x.rect(-27.55, -42.55, 55.1, 85.1); };
    t.fillStyle = '#000'; f(t); t.fill('evenodd');
    const g = k.createLinearGradient(-38, 50, 38, -50); g.addColorStop(0, mix(pl.mat, '#ffffff', .22)); g.addColorStop(.5, pl.mat); g.addColorStop(1, mix(pl.mat, '#000000', .07));
    k.fillStyle = g; f(k); k.fill('evenodd');
    k.strokeStyle = 'rgba(255,255,255,.8)'; k.lineWidth = .35; k.strokeRect(-27.75, -42.75, 55.5, 85.5);
  }
  const pool = pl.pool; if (!pool) return;
  const ring = x => { rr(x, 37.6, 49.6, 4); trace(x, pool.inner); };
  t.fillStyle = '#000'; ring(t); t.fill('evenodd');
  t.lineJoin = 'round';
  for (const [w, al] of [[3, .07], [1.4, .1]]) { t.strokeStyle = 'rgba(40,25,50,' + al + ')'; t.lineWidth = w; t.beginPath(); trace(t, pool.inner); t.stroke(); }
  k.fillStyle = mix(pool.color, '#000000', .18); ring(k); k.fill('evenodd');
}
function paintColour(pl, s, K, T) {
  base(pl, K, T, s);
  const k = K.getContext('2d'), t = T.getContext('2d');
  k.imageSmoothingQuality = t.imageSmoothingQuality = 'high';
  for (const it of pl.items) {
    const v = sprite(it, s);
    k.globalCompositeOperation = 'multiply'; place(k, it, s, v.t);
    k.globalCompositeOperation = 'screen'; place(k, it, s, v.k);
    t.globalCompositeOperation = 'multiply'; place(t, it, s, v.t);
  }
  k.globalCompositeOperation = t.globalCompositeOperation = 'source-over';
}
function screen(pl, TW) {
  const TH = TW * 1.25, S = TW / FW, s = 512 / FW;
  const K = mk(TW, TH), T = mk(TW, TH), D = mk(512, 640), A = mk(512, 640), G = mk(512, 640);
  cx2(K); cx2(T);
  paintColour(pl, S, K, T);
  const d = cx2(D), a = cx2(A), g = cx2(G);
  d.fillStyle = a.fillStyle = '#000'; d.fillRect(0, 0, 512, 640); a.fillRect(0, 0, 512, 640);
  g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, 512, 640);
  toMM(a, s); a.fillStyle = '#fff'; rr(a, 38.5, 50.5, 3.2); a.fill();
  if (pl.pool) { toMM(d, s); d.fillStyle = 'rgb(48,48,48)'; rr(d, 37.6, 49.6, 4); trace(d, pl.pool.inner); d.fill('evenodd'); }
  for (const it of pl.items) {
    const v = relief(it, s);
    d.globalCompositeOperation = 'lighten'; place(d, it, s, v.d);
    place(a, it, s, v.a);
    if (v.g) place(g, it, s, v.g);
  }
  /* 왼쪽·오른쪽 빛: K -/+ 반짝임 */
  const small = cx2(mk(512, 640)); small.drawImage(K, 0, 0, 512, 640);
  const gd = g.getImageData(0, 0, 512, 640).data, src = small.getImageData(0, 0, 512, 640).data;
  const L = new ImageData(512, 640), R = new ImageData(512, 640), l = L.data, r = R.data;
  for (let i = 0; i < src.length; i += 4) {
    const v = gd[i] - 128;
    for (let c = 0; c < 3; c++) { l[i + c] = src[i + c] - v; r[i + c] = src[i + c] + v; }
    l[i + 3] = r[i + 3] = 255;
  }
  const left = mk(512, 640), right = mk(512, 640), black = mk(4, 4);
  left.getContext('2d').putImageData(L, 0, 0); right.getContext('2d').putImageData(R, 0, 0);
  cx2(black).fillRect(0, 0, 4, 4);
  return { k_env: black, k1: K, k2: left, k3: right, k4: right, k5: left, t: T, d: D, a: A };
}
function hires(pl, ppm = PPMM) {
  const hk = mk(FW * ppm, FH * ppm), ht = mk(FW * ppm, FH * ppm);
  paintColour(pl, ppm, hk, ht);
  if (ppm === PPMM) for (const key of [...cache.keys()]) if (key.endsWith('|' + PPMM)) cache.delete(key);
  return { hk, ht };
}
function trim() { if (cache.size > 260) cache.clear(); }
return { COLORS, MOTIFS, AMOUNTS, PAL, encode, decode, init, plan, screen, hires, trim, get count() { return parts.length; }, get placeholder() { return placeholder; }, has: m => m === 'r' || parts.some(p => (m === 'flower' ? ['flower', 'rose'] : m === 'gem' ? ['gem', 'metal'] : [m]).includes(p.motif)) };
})();
