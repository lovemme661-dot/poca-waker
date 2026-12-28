'use strict';
const THEMES = /*THEMES*/0;  // [{id,name,bg,meta:{env,key,t,hik,hit,additive,hmax},files:[...],hi:[...]}]
const SPR = /*SPR*/null;  // {files:[...]} 랜덤 뽑기용 장식 조각
const SAMPLE = 'ASSET:sample.jpg';
const $ = id => document.getElementById(id);
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctx2 = c => c.getContext('2d', { willReadFrequently: true });
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
let BG = rgb(THEMES[0].bg);
const FW = 96, FH = 120, PW = 55, PH = 85, MAXT = 22, ROLL = -5 * Math.PI / 180;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LIN = new Float32Array(256).map((_, i) => { const v = i / 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); });
const ENC = new Uint8ClampedArray(4097).map((_, i) => { const v = i / 4096; return Math.round(255 * (v <= .0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - .055)); });

let sayT = 0;
function say(t) { clearTimeout(sayT); $('msg').textContent = t; if (t) sayT = setTimeout(() => { $('msg').textContent = ''; }, 6000); }

/* ---------- 그림 읽기 ---------- */
function loadImg(url) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }); }
/* 디코딩은 img.decode()로 그리기 흐름 밖에서, 안 되면 createImageBitmap */
async function bakeImg(b64) {
  const i = new Image(); i.src = 'data:image/webp;base64,' + b64;
  try { await i.decode(); return i; }
  catch (e) {
    const s = atob(b64), b = new Uint8Array(s.length);
    for (let k = 0; k < s.length; k++) b[k] = s.charCodeAt(k);
    return createImageBitmap(new Blob([b], { type: 'image/webp' }), { premultiplyAlpha: 'none' });
  }
}
/* 자료 조각: 한 파일본은 문서 안의 text/plain, 나눈 배포본은 data/*.js */
const tick = () => new Promise(r => setTimeout(r, 30));
async function loadChunk(name) {
  const el = $('poca-' + name);
  if (el) { await tick(); return JSON.parse(el.textContent); }
  return new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = 'data/' + name + '.js';
    sc.onload = () => { const d = (window.POCA_DATA || {})[name]; if (d) delete window.POCA_DATA[name]; sc.remove(); d ? res(d) : rej(new Error('data ' + name)); };
    sc.onerror = () => { sc.remove(); rej(new Error('data ' + name)); };
    document.head.append(sc);
  });
}
async function loadParts(names) {
  const all = {};
  for (const n of names) { const d = await loadChunk(n); for (const k in d) all[k] = (all[k] || '') + d[k]; }
  return all;
}
const dataCache = new Map();
function themeData(i) {
  if (!dataCache.has(i)) dataCache.set(i, loadParts(THEMES[i].files).catch(e => { dataCache.delete(i); throw e; }));
  return dataCache.get(i);
}
function pixels(img, w, h) { const x = ctx2(mk(w, h)); x.drawImage(img, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; }

/* ---------- WebGL ---------- */
const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uEnv,uKr,uKh,uKv,uT,uAux,uPhoto,uShadow;
uniform vec2 uRes,uCentre,uTilt,uShift;
uniform float uPx,uSlide,uCamD,uEnvM,uKeyM,uTM,uAdd,uHmax;
uniform vec3 uW,uBg,uTc;
uniform float uRim;
uniform mat3 uRot;
vec3 lin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 enc(vec3 c){c=clamp(c,0.,1.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
vec2 uvOf(vec2 p){return vec2(p.x/96.+.5,.5-p.y/120.);}
float inFrame(vec2 p){vec2 d=vec2(48.,60.)-abs(p);return smoothstep(0.,2.5,min(d.x,d.y));}
float loader(vec2 p){vec2 d=abs(p)-vec2(35.5,47.5);return length(max(d,0.))+min(max(d.x,d.y),0.)-3.;}
void main(){
  vec2 s=(vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)-uCentre)/uPx; s.y=-s.y;
  vec3 ro=vec3(0.,0.,uCamD)*uRot, rd=vec3(s,-uCamD)*uRot;
  vec2 p=ro.xy-rd.xy*(ro.z/rd.z);
  /* relief: height is slope-limited, so the ray meets it exactly once; bisect for that point.
     BASE_H is the pivot: sleeve rim and resin pool stay rigid, only taller parts shift against them */
  float lo=0., hi=uHmax;
  for(int i=0;i<10;i++){
    float m=.5*(lo+hi);
    if(texture2D(uAux,uvOf(p+uShift*(m-BASE_H))).r*uHmax>m) lo=m; else hi=m;
  }
  vec2 q=p+uShift*(.5*(lo+hi)-BASE_H);
  vec2 uv=uvOf(q);
  float cov=texture2D(uAux,uv).g*inFrame(q);
  /* photo plane */
  vec2 pp=p-vec2(0.,uSlide);
  vec2 pd=vec2(PW2,PH2)-abs(pp);
  float aa=1./uPx;
  float inP=clamp(min(pd.x,pd.y)/aa+.5,0.,1.);
  vec3 photo=lin(texture2D(uPhoto,vec2(pp.x/55.+.5,.5-pp.y/85.)).rgb);
  vec3 P=mix(uBg,photo,inP);
  /* table and shadow */
  vec2 sp=p+uTilt*vec2(1.3,1.1);
  vec3 sh=mix(vec3(1.),lin(texture2D(uShadow,uvOf(sp)).rgb),inFrame(sp));
  vec3 col=P*sh;
  /* toploader thickness: only the side wall that peeks out behind the front face */
  vec2 pb=ro.xy-rd.xy*((ro.z+2.2)/rd.z);
  float side=clamp(.5-loader(pb)/aa,0.,1.)*(1.-cov)*min(length(uTilt)*4.,1.)*uRim;
  col=mix(col,col*vec3(.84,.85,.86)+vec3(.05),side);
  if(cov>0.){
    vec3 env=lin(texture2D(uEnv,uv).rgb)*uEnvM*uAdd;
    vec3 key=(lin(texture2D(uKr,uv).rgb)*uW.x+lin(texture2D(uKh,uv).rgb)*uW.y+lin(texture2D(uKv,uv).rgb)*uW.z)*uKeyM;
    key=max(key,lin(texture2D(uKr,uv).rgb)*uKeyM*.72); /* 기울일 때 까만 점이 생기지 않게 */
    float amt=min(length(uTilt),1.);
    float band=pow(.5+.5*cos(dot(q,vec2(.19,.13))-(uTilt.x*5.+uTilt.y*4.)),8.);
    key+=max(key-.06,0.)*amt*(band*1.8-.25);
    vec3 K=env+key, T=lin(texture2D(uT,uv).rgb)*uTM;
    /* keep photo colours true: remove the flat veil of the clear sleeve */
    /* clear window (sleeve only, no parts): drop the flat veil and glare over the photo */
    float win=inP*(1.-smoothstep(.12,.17,texture2D(uAux,uv).b));
    K=mix(K,min(K,vec3(.004)),win);
    T=mix(T,T/uTc,win);
    col=mix(col,K+T*P,cov);
  }
  vec3 o=enc(col);
  /* glossy sleeve: neutral reflection that travels with the tilt, at most 6% */
  float st=(q.x*.8+q.y*.55-(uTilt.x*40.+uTilt.y*30.))/7.;
  float gloss=exp(-st*st)+.4*exp(-(st-2.6)*(st-2.6)*5.);
  o+=(1.-o)*.06*min(gloss,1.)*min(length(uTilt)*1.6,1.)*clamp(.5-loader(q)/aa,0.,1.)*mix(cov,1.,uRim);
  o+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.*step(.002,distance(col,uBg));
  gl_FragColor=vec4(o,1.);
}`.replace(/BASE_H/g, '4.5').replace('PW2', (PW / 2).toFixed(1)).replace('PH2', (PH / 2).toFixed(1));

const cv = $('gl');
let gl, U = {}, photoTex = null, ready = false, th = null, cur = 0;
const cache = new Map();  // GPU에 올린 테마 (많아야 둘)
function makeTex(src, unit, mip) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}
const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };

/* 시차용 높이: 부품을 조금 넓힌 뒤 기울기를 SLOPE 이하로 눌러, 기울여도 윤곽이 겹쳐 보이지 않게 한다 */
const BASE = 4.5, SLOPE = 1.1, MAXPAR = .34;
function reliefMap(imgs, META, W, H, w = 384) {
  const h = w * 1.25, ppm = w / FW, d = pixels(imgs.d, w, h), n = w * h;
  let a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = Math.max(BASE, d[i * 4] / 255 * META.hmax);
  const pass = (src, dst, dx, dy, r, avg) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) {
        const v = src[Math.min(h - 1, Math.max(0, y + k * dy)) * w + Math.min(w - 1, Math.max(0, x + k * dx))];
        if (avg) s += v; else if (v > s) s = v;
      }
      dst[y * w + x] = avg ? s / (2 * r + 1) : s;
    }
  };
  pass(a, b, 1, 0, 3); pass(b, a, 0, 1, 3);
  const c1 = SLOPE / ppm, c2 = c1 * Math.SQRT2;
  const relax = (x, y, s) => {
    const i = y * w + x; let v = a[i];
    if (x - s >= 0 && x - s < w) v = Math.max(v, a[i - s] - c1);
    if (y - s >= 0 && y - s < h) {
      const j = i - s * w; v = Math.max(v, a[j] - c1);
      if (x > 0) v = Math.max(v, a[j - 1] - c2);
      if (x < w - 1) v = Math.max(v, a[j + 1] - c2);
    }
    a[i] = v;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) relax(x, y, 1);
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) relax(x, y, -1);
  /* 부품이 없는 케이스 테두리는 기준 높이에 묶어 둔다 (옆 부품 때문에 테두리가 휘지 않게) */
  const u = new Float32Array(n).fill(99);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = Math.abs((x + .5) / ppm - FW / 2) - 35.5, dy = Math.abs((y + .5) / ppm - FH / 2) - 47.5;
    const sd = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - 3;
    if (sd > -2 && sd < .5 && d[(y * w + x) * 4] / 255 * META.hmax < 2) u[y * w + x] = BASE;
  }
  for (const s of [1, -1]) for (let k = 0; k < n; k++) {
    const i = s > 0 ? k : n - 1 - k, x = i % w, y = i / w | 0;
    let v = u[i];
    if (x - s >= 0 && x - s < w) v = Math.min(v, u[i - s] + c1);
    if (y - s >= 0 && y - s < h) {
      const j = i - s * w; v = Math.min(v, u[j] + c1);
      if (x > 0) v = Math.min(v, u[j - 1] + c2);
      if (x < w - 1) v = Math.min(v, u[j + 1] + c2);
    }
    u[i] = v;
  }
  for (let i = 0; i < n; i++) a[i] = Math.min(a[i], u[i]);
  for (let k = 0; k < 2; k++) { pass(a, b, 1, 0, 3, true); pass(b, a, 0, 1, 3, true); }
  const im = new ImageData(w, h);
  for (let i = 0; i < n; i++) { im.data[i * 4] = a[i] / META.hmax * 255 + .5; im.data[i * 4 + 3] = 255; }
  const c = mk(w, h); c.getContext('2d').putImageData(im, 0, 0);
  return pixels(c, W, H);
}
function prepare(imgs, META, made) {
  let box = { x0: -40, x1: 40, y0: -52, y1: 52 }, seen = { x0: -44, x1: 44, y0: -55, y1: 55 }, aux, shadowC, tc;
  /* aux: R = 시차용 높이, G = 카드 윤곽, B = 원래 높이 */
  const W = made || 1024, H = W * 1.25, d = pixels(imgs.d, W, H), a = pixels(imgs.a, W, H), rel = reliefMap(imgs, META, W, H, made ? 240 : 384);
  let hasA = false; for (let i = 3; i < a.length; i += 4) if (a[i] < 250) { hasA = true; break; }
  const ch = hasA ? 3 : 0, out = new ImageData(W, H), o = out.data;
  /* 카드 밖에 떠 있는 작은 점(렌더 잡티)은 윤곽에서 지운다 */
  const sum = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) for (let x = 0, row = 0; x < W; x++) { row += a[(y * W + x) * 4 + ch] > 128 ? 1 : 0; sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + row; }
  const R = 9, clean = (x, y, v) => {
    if (!v || made) return v;
    const mx = Math.abs(x / W * FW - FW / 2), my = Math.abs(y / H * FH - FH / 2);
    if (mx < 38.5 && my < 50.5) return v;
    const l = Math.max(0, x - R), r = Math.min(W, x + R + 1), t = Math.max(0, y - R), b = Math.min(H, y + R + 1), k = W + 1;
    return sum[b * k + r] - sum[t * k + r] - sum[b * k + l] + sum[t * k + l] > (r - l) * (b - t) * .26 ? v : 0;
  };
  let x0 = W, x1 = 0, y0 = H, y1 = 0, u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  const rc = Math.cos(ROLL), rs = Math.sin(ROLL);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const al = clean(x, y, a[i + ch]);
    o[i] = rel[i]; o[i + 1] = al; o[i + 2] = d[i]; o[i + 3] = 255;
    if (al > 40) {
      const mx = x / W * FW - FW / 2, my = FH / 2 - y / H * FH, u = mx * rc - my * rs, v = mx * rs + my * rc;
      if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    if (al > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 > x0) box = { x0: x0 / W * FW - FW / 2, x1: (x1 + 1) / W * FW - FW / 2, y0: FH / 2 - (y1 + 1) / H * FH, y1: FH / 2 - y0 / H * FH };
  if (u1 > u0) seen = { x0: u0, x1: u1, y0: v0, y1: v1 };
  aux = mk(W, H); aux.getContext('2d').putImageData(out, 0, 0);
  /* 바닥 그림자: 카드 바깥의 T, 카드 안쪽은 옅은 그늘로 채워 흐리게 */
  const w = made ? 120 : 240, h = w * 1.25, t = pixels(imgs.t, w, h), m = pixels(aux, w, h), buf = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const al = m[i * 4 + 1] / 255;
    for (let c = 0; c < 3; c++) buf[i * 3 + c] = Math.min(1, LIN[t[i * 4 + c]] * META.t) * (1 - al) + .8 * al;
  }
  /* 바닥의 작은 점은 중앙값으로 지운다 */
  const tmp = Float32Array.from(buf), near = new Float32Array(25);
  if (!made) for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) for (let c = 0; c < 3; c++) {
    for (let j = 0; j < 25; j++) near[j] = tmp[((y + (j / 5 | 0) - 2) * w + x + j % 5 - 2) * 3 + c];
    buf[(y * w + x) * 3 + c] = near.sort()[12];
  }
  const blur = (src, dst, dx, dy, r) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += src[(Math.min(h - 1, Math.max(0, y + k * dy)) * w + Math.min(w - 1, Math.max(0, x + k * dx))) * 3 + c];
      dst[(y * w + x) * 3 + c] = s / (2 * r + 1);
    }
  };
  blur(buf, tmp, 1, 0, made ? 1 : 2); blur(tmp, buf, 0, 1, made ? 1 : 2);
  const si = new ImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) si.data[i * 4 + c] = ENC[(Math.min(1, buf[i * 3 + c]) * 4096) | 0];
    si.data[i * 4 + 3] = 255;
  }
  shadowC = mk(w, h); shadowC.getContext('2d').putImageData(si, 0, 0);
  /* 가운데(창)의 반사·투과량 */
  const at = img => { const x = ctx2(mk(8, 8)); x.drawImage(img, img.width * .47, img.height * .47, img.width * .06, img.height * .06, 0, 0, 8, 8); const p = x.getImageData(0, 0, 8, 8).data, s = [0, 0, 0]; for (let i = 0; i < 256; i += 4) for (let c = 0; c < 3; c++) s[c] += LIN[p[i + c]] / 64; return s; };
  tc = at(imgs.t).map(v => Math.max(.7, Math.min(1.1, v * META.t)));
  if (made) seen = { x0: -44, x1: 44, y0: -55, y1: 55 }; /* 뽑을 때마다 크기가 흔들리지 않게 */
  return { aux, shadowC, box, seen, tc };
}

function initGL() {
  gl = cv.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) throw new Error('nogl');
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const al = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(al); gl.vertexAttribPointer(al, 2, gl.FLOAT, false, 0, 0);
  ['uEnv', 'uKr', 'uKh', 'uKv', 'uT', 'uAux', 'uPhoto', 'uShadow', 'uRes', 'uCentre', 'uTilt', 'uShift', 'uPx', 'uSlide', 'uCamD', 'uEnvM', 'uKeyM', 'uTM', 'uAdd', 'uHmax', 'uW', 'uBg', 'uRim', 'uTc', 'uRot'].forEach(n => U[n] = gl.getUniformLocation(pr, n));
  ['uEnv', 'uKr', 'uKh', 'uKv', 'uT', 'uAux', 'uPhoto', 'uShadow'].forEach((n, i) => gl.uniform1i(U[n], i));
  photoTex = null;
  if (photoTexSrc) setPhotoTex();
}

/* ---------- 테마 올리고 내리기 ---------- */
function freeTheme(i) { const t = cache.get(i); if (t) { Object.values(t.tex).forEach(x => gl.deleteTexture(x)); cache.delete(i); } }
async function ensureTheme(i) {
  let t = cache.get(i);
  if (t) { cache.delete(i); cache.set(i, t); return t; }
  const d = await themeData(i), meta = THEMES[i].meta, imgs = {};
  await Promise.all(['k_env', 'k1', 'k2', 'k3', 'k4', 'k5', 't', 'd', 'a'].map(async n => { if (!d[n]) throw new Error('missing ' + n); imgs[n] = await bakeImg(d[n]); }));
  await tick();
  t = prepare(imgs, meta); t.meta = meta; t.i = i;
  for (const k of [...cache.keys()]) if (cache.size > 1 && k !== cur) freeTheme(k);
  while (gl.getError() !== gl.NO_ERROR && !gl.isContextLost());
  t.tex = {};
  ['k_env', 'k1', 'k2', 'k3', 'k4', 'k5'].forEach(n => t.tex[n] = makeTex(imgs[n], 0));
  t.tex.t = makeTex(imgs.t, 4); t.tex.aux = makeTex(t.aux, 5); t.tex.shadow = makeTex(t.shadowC, 7);
  delete t.shadowC;
  Object.values(imgs).forEach(m => { if (m.close) m.close(); });
  const err = gl.getError();
  if (err !== gl.NO_ERROR) { Object.values(t.tex).forEach(x => gl.deleteTexture(x)); throw new Error('gl ' + err); }
  cache.set(i, t);
  return t;
}

/* ---------- 사진 ---------- */
let photo = null, crop = { z: 1, x: .5, y: .5 }, photoTexSrc = null;
function cropRect(p = photo, c = crop) {
  const a = PW / PH; let w = p.width, h = p.height;
  if (w / h > a) w = h * a; else h = w / a;
  w /= c.z; h /= c.z;
  return [(p.width - w) * c.x, (p.height - h) * c.y, w, h];
}
function drawCrop(c, W, H) {
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(photo, ...cropRect(), 0, 0, W, H);
}
function setPhotoTex() {
  if (photoTex) gl.deleteTexture(photoTex);
  photoTex = makeTex(photoTexSrc, 6, true);
}
function updatePhoto() {
  if (!photoTexSrc) photoTexSrc = mk(1024, 2048);
  drawCrop(photoTexSrc, 1024, 2048);
  setPhotoTex();
  if (!$('pop').hidden) drawCrop($('crop'), 330, 510);
}
function setPhoto(src) { photo = src; crop = { z: 1, x: .5, y: .5 }; $('zoom').value = 1; updatePhoto(); if (mode === 'rand' && curO && curO.color === 'photo') draw(curO, true); }
/* 어떤 사진이든 캔버스에 다시 그려 촬영 위치 같은 정보(EXIF)를 버린다 */
async function toCleanCanvas(blob, max = 3200) {
  let bmp = null, url = null;
  try {
    try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
    catch (e) { url = URL.createObjectURL(blob); bmp = await loadImg(url); }
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = mk(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height);
    return c;
  } finally { if (url) URL.revokeObjectURL(url); if (bmp && bmp.close) bmp.close(); }
}
const isPhoto = f => (f.type || '').startsWith('image/') || /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif)$/i.test(f.name || '');
async function takeFile(f) {
  if (!f || !ready || printing) return;
  if (!isPhoto(f)) { say('사진 파일을 골라 주세요.'); return; }
  try { const c = await toCleanCanvas(f); setPhoto(c); say(''); startReveal(); }
  catch (e) {
    say(/hei[cf]/i.test((f.type || '') + (f.name || ''))
      ? '이 브라우저는 HEIC 사진을 못 열어요. 휴대폰에서 JPG로 바꾸거나 사진을 캡처해서 넣어 주세요.'
      : '이 사진은 열 수 없어요. 다른 JPG나 PNG 사진을 골라 주세요.');
  }
}

/* ---------- 화면 맞춤과 그리기 (움직일 때만) ---------- */
let view = { w: 1, h: 1, dpr: 1, px: 4, cx: 0, cy: 0 }, zoom = 1, pan = [0, 0];
const pose = { yaw: 0, pitch: 0, vy: 0, vp: 0 };
let dragDpr = 2, slide = 0, revealT = 0, raf = 0, dragging = false, last = 0;
function setRes(w, h, r) {
  const W = Math.round(w * r), H = Math.round(h * r);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
}
function layout() {
  if (!th) return;
  const seen = th.seen, wide = matchMedia('(orientation:landscape)').matches;
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
  setRes(w, h, dpr); dragDpr = dpr;
  const r = $('stage').getBoundingClientRect();
  const px = Math.min(r.width * (wide ? .8 : .93) / (seen.x1 - seen.x0), r.height * .985 / (seen.y1 - seen.y0));
  view = { w, h, dpr, px, cx: r.left + r.width / 2 - (seen.x0 + seen.x1) / 2 * px, cy: r.top + r.height / 2 + (seen.y0 + seen.y1) / 2 * px };
  /* 화살표는 카드 양옆, 가로 화면에서는 버튼도 카드 바로 옆 */
  const mid = r.left + r.width / 2, half = (seen.x1 - seen.x0) / 2 * px, ay = r.top + r.height / 2 - 24 + 'px';
  const prev = $('prev').style, next = $('next').style, bar = $('bar').style;
  prev.left = Math.max(0, mid - half - 40) + 'px'; next.left = Math.min(w - 40, mid + half) + 'px'; prev.top = next.top = ay;
  bar.left = wide ? Math.min(w - bar_w(), mid + half + 46) + 'px' : '';
  render();
}
const bar_w = () => $('bar').offsetWidth + 8;
function rotation() {
  const y = pose.yaw * Math.PI / 180, x = -pose.pitch * Math.PI / 180;
  const cy = Math.cos(y), sy = Math.sin(y), cx = Math.cos(x), sx = Math.sin(x), cz = Math.cos(ROLL), sz = Math.sin(ROLL);
  /* R = Ry * Rx * Rz (행 우선) */
  const a = [cy, sy * sx, sy * cx, 0, cx, -sx, -sy, cy * sx, cy * cx];
  const b = [cz, -sz, 0, sz, cz, 0, 0, 0, 1], m = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]);
  return m;
}
function render() {
  if (!ready || !th || gl.isContextLost()) return;
  const META = th.meta, tex = th.tex, tc = th.tc;
  const d = cv.width / view.w, px = view.px * zoom * d, m = rotation();
  gl.viewport(0, 0, cv.width, cv.height);
  gl.uniform2f(U.uRes, cv.width, cv.height);
  gl.uniform2f(U.uCentre, (view.cx * zoom + pan[0] + offX) * d, (view.cy * zoom + pan[1]) * d);
  gl.uniform1f(U.uPx, px);
  const clamp = v => Math.max(-1, Math.min(1, v));
  const tx = clamp(pose.yaw / MAXT), ty = clamp(pose.pitch / MAXT);
  gl.uniform2f(U.uTilt, tx, ty);
  /* 카드 좌표에서 본 시선 방향 (굴림만 있을 때는 0) */
  let sx = m[6] / m[8], sy = m[7] / m[8];
  const lim = MAXPAR, len = Math.hypot(sx, sy);
  if (len > lim) { sx *= lim / len; sy *= lim / len; }
  gl.uniform2f(U.uShift, sx, sy);
  /* 열(column) 우선으로 그대로 올리면 셰이더의 v*uRot = R^T v */
  const col = [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
  gl.uniformMatrix3fv(U.uRot, false, col);
  gl.uniform1f(U.uCamD, 420);
  gl.uniform1f(U.uSlide, slide);
  gl.uniform1f(U.uEnvM, META.env); gl.uniform1f(U.uKeyM, META.key); gl.uniform1f(U.uTM, META.t);
  gl.uniform1f(U.uAdd, META.additive ? 1 : 0); gl.uniform1f(U.uHmax, META.hmax);
  let wh = Math.abs(tx), wv = Math.abs(ty); const sum = wh + wv; if (sum > 1) { wh /= sum; wv /= sum; }
  gl.uniform3f(U.uW, Math.max(0, 1 - wh - wv), wh, wv);
  gl.uniform1f(U.uRim, th.meta && th.meta.rim === 0 ? 0 : 1);
  gl.uniform3f(U.uBg, LIN[BG[0]], LIN[BG[1]], LIN[BG[2]]);
  gl.uniform3fv(U.uTc, tc);
  /* k1 정면, k2 왼쪽, k3 오른쪽, k4 위, k5 아래 (카드에서 본 빛 방향) */
  bind(0, tex.k_env); bind(1, tex.k1); bind(2, tx > 0 ? tex.k2 : tex.k3); bind(3, ty > 0 ? tex.k5 : tex.k4);
  bind(4, tex.t); bind(5, tex.aux); bind(6, photoTex); bind(7, tex.shadow);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function frame(now) {
  raf = 0;
  const dt = Math.min(.04, (now - (last || now - 16)) / 1000); last = now;
  let busy = false;
  if (!dragging && (pose.yaw || pose.pitch || pose.vy || pose.vp)) {
    for (let i = 0; i < 4; i++) {
      const h = dt / 4;
      pose.vy += (-90 * pose.yaw - 13 * pose.vy) * h; pose.yaw += pose.vy * h;
      pose.vp += (-90 * pose.pitch - 13 * pose.vp) * h; pose.pitch += pose.vp * h;
    }
    if (Math.abs(pose.yaw) + Math.abs(pose.pitch) < .03 && Math.abs(pose.vy) + Math.abs(pose.vp) < .3) pose.yaw = pose.pitch = pose.vy = pose.vp = 0;
    else busy = true;
  }
  if (revealT) {
    const k = Math.min(1, (now - revealT) / 700);
    slide = 105 * Math.pow(1 - k, 3);
    if (k < 1) busy = true; else revealT = 0;
  }
  if (anim) {
    const k = Math.max(0, Math.min(1, (now - anim.t0) / anim.ms));
    offX = anim.from + (anim.to - anim.from) * (anim.out ? k * k : 1 - (1 - k) * (1 - k));
    if (k < 1) busy = true; else { const done = anim.done; anim = null; done(); }
  }
  if (fade) {
    const k = Math.max(0, Math.min(1, (now - fade.t0) / 320));
    BG = fade.from.map((v, i) => v + (fade.to[i] - v) * k);
    if (k < 1) busy = true; else fade = null;
  }
  /* 움직이는 동안 느리면 해상도를 낮추고, 멈추면 다시 선명하게 */
  const moving = busy || pts.size > 0;
  if (moving && dt > .026) dragDpr = Math.max(1, dragDpr - .15);
  setRes(view.w, view.h, moving ? Math.min(view.dpr, dragDpr) : view.dpr);
  render();
  if (busy) kick(); else last = 0;
}
function kick() { if (!raf) raf = requestAnimationFrame(frame); }
function startReveal() {
  zoom = 1; pan = [0, 0];
  if (reduced) { slide = 0; render(); return; }
  slide = 105; revealT = performance.now(); render(); kick();
}

/* ---------- 카드 고르기 ---------- */
let offX = 0, anim = null, fade = null, want = 0, chain = Promise.resolve(), loadT = 0;
const slideTo = (from, to, ms, out) => new Promise(done => { offX = from; anim = { from, to, ms, out, done, t0: performance.now() }; kick(); });
function setBg(hex, now) {
  document.documentElement.style.setProperty('--bg', hex);
  const c = rgb(hex); document.documentElement.classList.toggle('dark', c[0] * .3 + c[1] * .59 + c[2] * .11 < 125);
  if (now) { BG = rgb(hex); fade = null; } else { fade = { from: BG.slice(), to: rgb(hex), t0: performance.now() }; kick(); }
}
const tabs = [];
for (const g of ['기본 4종', '남자용 4종']) {
  const list = THEMES.map((t, i) => [t, i]).filter(x => x[0].group === g);
  if (!list.length) continue;
  const box = document.createElement('div'), h = document.createElement('span'); box.className = 'group'; h.textContent = g; if (THEMES.some(t => t.group !== g)) box.append(h);
  for (const [t, i] of list) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = t.name; b.onclick = () => setTheme(i);
    box.append(b); tabs[i] = b;
  }
  $('tabs').append(box);
}
const markTab = () => tabs.forEach((b, i) => i === cur ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
function setArrows() { $('prev').hidden = $('next').hidden = mode === 'rand' || THEMES.length < 2; }
function loading(on) {
  clearTimeout(loadT);
  if (on) loadT = setTimeout(() => { $('loading').textContent = '불러오는 중'; }, 100);
  else $('loading').textContent = '';
}
async function switchTo(i, dir) {
  if (i !== want) return;
  if (i === cur) { if (offX) await slideTo(offX, 0, 160); return; }
  let t;
  loading(true);
  try { t = await ensureTheme(i); }
  catch (e) {
    console.warn(e); want = cur; offX = 0; render();
    say('이 카드를 불러오지 못했어요. 잠시 뒤 다시 골라 주세요.'); return;
  } finally { loading(false); }
  if (i !== want) return;
  if (mode !== 'design') return;
  const d = dir || (i > cur ? 1 : -1), still = reduced || document.hidden;
  if (!still) await slideTo(offX, -d * view.w, 140, true);
  dropRandom(); th = t; cur = i; zoom = 1; pan = [0, 0]; markTab(); setBg(THEMES[i].bg, still);
  offX = still ? 0 : d * view.w;
  layout();
  if (!still) await slideTo(d * view.w, 0, 180);
}
function setTheme(i, dir) {
  if (!ready || !THEMES[i] || printing) return Promise.resolve();
  showMode('design'); want = i;
  chain = chain.then(() => switchTo(i, dir)).catch(e => console.warn(e));
  return chain;
}
const step = dir => mode === 'rand' ? (dir > 0 ? draw() : back()) : setTheme((want + dir + THEMES.length) % THEMES.length, dir);
$('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
addEventListener('keydown', e => {
  if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
  if (e.target.tagName === 'INPUT' || e.target === $('crop') || $('saveView') || !$('drawer').hidden) return;
  e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1);
});
const idle = () => new Promise(r => window.requestIdleCallback ? requestIdleCallback(r, { timeout: 4000 }) : setTimeout(r, 600));
async function preload() {
  for (let i = 0; i < THEMES.length; i++) if (i !== cur) { await idle(); try { await themeData(i); } catch (e) { console.warn(e); } }
}

/* ---------- 끌기·확대 ---------- */
const pts = new Map(); let g0 = null, sw = null;
function onCard(x, y) {
  if (!th) return true;
  const mx = (x - view.cx) / view.px, my = (view.cy - y) / view.px, b = th.seen;
  return mx > b.x0 && mx < b.x1 && my > b.y0 && my < b.y1;
}
function zoomAt(nz, x, y) {
  nz = Math.max(1, Math.min(3.5, nz));
  /* screen = base*zoom + pan */
  const bx = (x - pan[0]) / zoom, by = (y - pan[1]) / zoom;
  pan = nz === 1 ? [0, 0] : [x - bx * nz, y - by * nz]; zoom = nz;
}
cv.addEventListener('pointerdown', e => {
  if (!$('pop').hidden) closePop();
  closeDrawer();
  cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
  dragging = true; g0 = null; pose.vy = pose.vp = 0;
  if (sw && sw.id !== e.pointerId) { sw = null; if (!anim) offX = 0; }
  else if (pts.size === 1 && zoom === 1 && (mode === 'rand' || THEMES.length > 1) && !anim && !onCard(e.clientX, e.clientY)) sw = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
cv.addEventListener('pointermove', e => {
  const o = pts.get(e.pointerId); if (!o) return;
  pts.set(e.pointerId, [e.clientX, e.clientY]);
  if (sw && pts.size === 1) {
    if (!anim && !reduced) offX = (e.clientX - sw.x) * .6;
  } else if (pts.size === 1) {
    const k = MAXT / Math.min(240, view.w * .4), dx = e.clientX - o[0], dy = e.clientY - o[1];
    pose.yaw = Math.max(-MAXT, Math.min(MAXT, pose.yaw + dx * k));
    pose.pitch = Math.max(-MAXT, Math.min(MAXT, pose.pitch - dy * k));
  } else {
    const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if (g0) { zoomAt(zoom * d / g0[0], mx, my); if (zoom > 1) { pan[0] += mx - g0[1]; pan[1] += my - g0[2]; } }
    g0 = [d, mx, my];
  }
  kick();
});
const up = e => {
  if (sw && sw.id === e.pointerId) {
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y; sw = null;
    if (e.type === 'pointerup' && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) step(dx < 0 ? 1 : -1);
    else if (offX && !anim) slideTo(offX, 0, 160);
  }
  pts.delete(e.pointerId); g0 = null; if (!pts.size) { dragging = false; if (reduced) pose.yaw = pose.pitch = 0; kick(); } };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(zoom * Math.exp(-e.deltaY * .0015), e.clientX, e.clientY); kick(); }, { passive: false });
cv.addEventListener('dblclick', () => { zoom = 1; pan = [0, 0]; kick(); });

/* ---------- 저장 ---------- */
const exportBlob = async t0 => toBlob(await exportCanvas(t0), 'image/png');
const toBlob = (c, type, q) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('blob')), type, q));
/* opt: W 가로 픽셀, src·crop 다른 사진, pre 같은 디자인을 여러 장 뽑을 때 미리 푼 그림 */
async function exportCanvas(t0 = th, opt = {}) {
  const src = opt.src || photo, area = cropRect(src, opt.crop || crop);
  const { box, aux, tc, meta: META } = t0, BG = rgb(t0.rnd ? t0.rnd.paper : THEMES[t0.i].paper);
  let hk, ht;
  if (t0.rnd) ({ hk, ht } = Rnd.hires(t0.rnd, opt.W ? 14 : 25));
  else if (opt.pre && opt.pre.hk) ({ hk, ht } = opt.pre);
  else {
    const hd = await loadParts(THEMES[t0.i].hi);
    hk = await bakeImg(hd.hi_k); ht = await bakeImg(hd.hi_t); if (opt.pre) Object.assign(opt.pre, { hk, ht });
  }
  const m = .4, x0 = box.x0 - m, y1 = box.y1 + m, bw = box.x1 - box.x0 + 2 * m, bh = box.y1 - box.y0 + 2 * m;
  const W = opt.W || 2400, s = W / bw, H = Math.round(bh * s);
  const out = mk(W, H), ox = out.getContext('2d');
  const STRIP = 256, work = mk(W, STRIP), wx = ctx2(work);
  const read = (draw, fill) => {
    wx.setTransform(1, 0, 0, 1, 0, 0); wx.clearRect(0, 0, W, STRIP);
    if (fill) { wx.fillStyle = fill; wx.fillRect(0, 0, W, STRIP); }
    wx.imageSmoothingQuality = 'high'; draw();
    return wx.getImageData(0, 0, W, STRIP).data;
  };
  const fx = (-FW / 2 - x0) * s;
  for (let top = 0; top < H; top += STRIP) {
    const fy = (y1 - FH / 2) * s - top, full = img => () => wx.drawImage(img, fx, fy, FW * s, FH * s);
    const K = read(full(hk), '#000'), T = read(full(ht), '#000'), A = read(full(aux));
    const P = read(() => wx.drawImage(src, ...area, (-PW / 2 - x0) * s, (y1 - PH / 2) * s - top, PW * s, PH * s), 'rgb(' + BG + ')');
    const px0 = (-PW / 2 - x0) * s, px1 = px0 + PW * s, py0 = (y1 - PH / 2) * s - top, py1 = py0 + PH * s;
    const n = Math.min(STRIP, H - top), res = new ImageData(W, n), R = res.data;
    for (let y = 0, i = 0; y < n; y++) {
      const iy = y + .5 > py0 && y + .5 < py1;
      for (let x = 0; x < W; x++, i += 4) {
        const al = A[i + 1]; if (!al) continue;
        const inP = iy && x + .5 > px0 && x + .5 < px1;
        const win = inP ? 1 - Math.max(0, Math.min(1, (A[i + 2] / 255 - .12) / .05)) : 0;
        for (let c = 0; c < 3; c++) {
          let k = LIN[K[i + c]] * META.hik, t = LIN[T[i + c]] * META.hit;
          if (win) { k += (Math.min(k, .004) - k) * win; t += (t / tc[c] - t) * win; }
          const v = k + t * LIN[P[i + c]];
          R[i + c] = ENC[v >= 1 ? 4096 : (v * 4096 + .5) | 0];
        }
        R[i + 3] = al;
      }
    }
    ox.putImageData(res, 0, top);
    await new Promise(r => setTimeout(r));
  }
  out.mm = [bw, bh];
  return out;
}
/* 아티팩트용 저장: 저장 기능이 없으면 그림을 띄워 직접 저장하게 한다 */
const inArtifact = !!(window.claude && window.claude.use);
const dlReady = inArtifact ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function saveArt(blob, filename, kind = 'PNG를') {
  const dl = await Promise.race([dlReady, new Promise(r => setTimeout(r, 3000, null))]);
  if (dl) {
    try { await dl.save({ filename, data: blob }); say(kind + ' 저장했어요.'); }
    catch (e) { say('저장하지 않았어요. 필요하면 다시 눌러 주세요.'); }
    return;
  }
  const url = URL.createObjectURL(blob);
  if (!inArtifact) {
    const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000); say(kind + ' 저장했어요.'); return;
  }
  if (kind !== 'PNG를') { URL.revokeObjectURL(url); say('이 화면에서는 PDF를 저장할 수 없어요. 홈페이지나 파일로 열어 주세요.'); return; }
  const bx = document.createElement('div'), im = document.createElement('img'), p = document.createElement('p'), x = document.createElement('button');
  bx.id = 'saveView'; im.src = url; im.alt = '완성된 포토카드';
  p.textContent = '그림을 길게 누르거나 오른쪽 클릭해서 저장해 주세요.'; x.textContent = '닫기'; x.className = 'primary';
  const close = () => { bx.remove(); URL.revokeObjectURL(url); };
  x.onclick = close; addEventListener('visibilitychange', () => { if (document.hidden) close(); }, { once: true });
  bx.append(im, p, x); document.body.append(bx);
}
let saving = false;
async function save() {
  if (saving || !ready) return;
  saving = true; $('btnSave').disabled = true;
  const t0 = th, name = t0.rnd ? '랜덤_' + Rnd.encode(t0.rnd.o) : THEMES[t0.i].name.replace(/\s/g, ''); say('PNG를 만드는 중이에요.');
  try { await new Promise(r => setTimeout(r, 30)); await saveArt(await exportBlob(t0), '포카웨이커_v10_' + name + '.png'); }
  catch (e) { console.error(e); say('저장하지 못했어요. 다시 눌러 주세요.'); }
  saving = false; $('btnSave').disabled = false;
}

/* ---------- A4 인쇄: 담은 카드를 A4 한 장에 4장(실제 크기) 또는 9장씩. 메모리에만 둔다 ---------- */
const sheet = [], A4 = [210, 297];
let per = 4, printing = false, stop = false, editing = -1, mixed = true;
function showSheet() {
  $('a4Count').textContent = sheet.length ? sheet.length + '장 담았어요 (A4 ' + Math.ceil(sheet.length / per) + '쪽). 누르면 고칠 수 있어요' : '담지 않으면 지금 카드로 한 쪽을 채워요';
  $('a4Clear').disabled = !sheet.length;
  const on = (id, v) => $(id).setAttribute('aria-pressed', String(v));
  on('a4Big', per === 4); on('a4Small', per === 9); on('a4Mix', mixed); on('a4Same', !mixed);
  $('a4List').hidden = !sheet.length;
  $('a4List').replaceChildren(...sheet.map((c, i) => {
    const d = document.createElement('div'), b = document.createElement('button'), m = document.createElement('img'), x = document.createElement('button');
    m.src = c.url; m.alt = ''; b.append(m); b.className = 'th'; b.setAttribute('aria-label', (i + 1) + '번째 카드 고치기'); b.onclick = () => editCard(i);
    x.textContent = '×'; x.className = 'del'; x.setAttribute('aria-label', (i + 1) + '번째 카드 빼기'); x.onclick = () => { if (!printing) { drop(sheet.splice(i, 1)[0]); showSheet(); } };
    d.append(b, x); return d;
  }));
}
const drop = c => { if (c) URL.revokeObjectURL(c.url); };
/* it: { t: 카드, src 또는 file: 사진, crop, design } */
async function printCard(it, pre) {
  const c = await exportCanvas(it.t, { W: 1200, src: it.src, crop: it.crop, pre }), x = c.getContext('2d');
  x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  const o = { w: c.width, h: c.height, mm: c.mm, crop: Object.assign({}, it.crop), design: it.design, file: it.file, src: it.file ? null : it.src };
  o.jpg = new Uint8Array(await (await toBlob(c, 'image/jpeg', .93)).arrayBuffer());
  const s = mk(150, Math.round(150 * c.height / c.width)), y = s.getContext('2d'); y.imageSmoothingQuality = 'high'; y.drawImage(c, 0, 0, s.width, s.height);
  o.url = URL.createObjectURL(await toBlob(s, 'image/jpeg', .85));
  return o;
}
const nowCard = () => ({ t: th, src: photo, crop, design: th.rnd ? { o: th.rnd.o } : { i: th.i } });
function makePdf(cards, n) {
  const K = 72 / 25.4, cols = n === 4 ? 2 : 3, cw = (A4[0] - 14) / cols, ch = (A4[1] - 16) / cols, sc = n === 4 ? 1 : Math.min(cw / 97, ch / 121);
  const parts = [], at = [], enc = new TextEncoder(); let size = 0;
  const put = d => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); size += b.length; };
  const obj = (id, head, body) => { at[id] = size; put(id + ' 0 obj\n' + head); if (body) { put('\nstream\n'); put(body); put('\nendstream'); } put('\nendobj\n'); };
  const pics = [...new Set(cards)], pages = Math.ceil(cards.length / n), f = v => (v * K).toFixed(2);
  put('%PDF-1.4\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R/ViewerPreferences<</PrintScaling/None>>>>');
  obj(2, '<</Type/Pages/Count ' + pages + '/Kids[' + Array.from({ length: pages }, (_, i) => (3 + i * 2) + ' 0 R').join(' ') + ']>>');
  const p0 = 3 + pages * 2;
  for (let p = 0; p < pages; p++) {
    let s = '';
    cards.slice(p * n, p * n + n).forEach((c, i) => {
      const w = c.mm[0] * sc, h = c.mm[1] * sc, x = 7 + cw * (i % cols + .5) - w / 2, y = A4[1] - 8 - ch * ((i / cols | 0) + .5) - h / 2;
      s += 'q ' + f(w) + ' 0 0 ' + f(h) + ' ' + f(x) + ' ' + f(y) + ' cm /P' + pics.indexOf(c) + ' Do Q\n';
    });
    obj(3 + p * 2, '<</Type/Page/Parent 2 0 R/MediaBox[0 0 ' + f(A4[0]) + ' ' + f(A4[1]) + ']/Contents ' + (4 + p * 2) + ' 0 R/Resources<</XObject<<' + pics.map((_, i) => '/P' + i + ' ' + (p0 + i) + ' 0 R').join('') + '>>>>>>');
    const b = enc.encode(s); obj(4 + p * 2, '<</Length ' + b.length + '>>', b);
  }
  pics.forEach((c, i) => obj(p0 + i, '<</Type/XObject/Subtype/Image/Width ' + c.w + '/Height ' + c.h + '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ' + c.jpg.length + '>>', c.jpg));
  const n0 = p0 + pics.length, x0 = size;
  put('xref\n0 ' + n0 + '\n0000000000 65535 f \n' + at.slice(1).map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer<</Size ' + n0 + '/Root 1 0 R>>\nstartxref\n' + x0 + '\n%%EOF');
  return new Blob(parts, { type: 'application/pdf' });
}
async function a4(job, wait) {
  if (printing || !ready || !th || queued) return;
  printing = true; stop = false; document.body.classList.add('busy'); say(wait);
  try { await new Promise(r => setTimeout(r, 30)); await job(); }
  catch (e) { console.error(e); say('만들지 못했어요. 다시 눌러 주세요.'); }
  printing = false; document.body.classList.remove('busy'); showSheet();
}
const addCard = () => a4(async () => { sheet.push(await printCard(nowCard())); say(sheet.length + '번째 카드를 담았어요.'); }, '카드를 담는 중이에요.');
const pdfBlob = async () => makePdf(sheet.length ? sheet : Array(per).fill(await printCard(nowCard())), per);
/* 사진 여러 장: 한 명에 한 장씩 만들어 담는다 */
async function addMany(list) {
  const files = [...list].filter(isPhoto).slice(0, 60); let bad = list.length - files.length, n = 0;
  if (!files.length) { say('사진 파일을 골라 주세요.'); return; }
  await a4(async () => {
    if (mixed) await loadSpr();
    const base = nowCard(), pre = {}, bag = [];
    for (const f of files) {
      if (stop) break;
      say((n + bad + 1) + ' / ' + files.length + '장 만드는 중이에요. 화면을 그대로 두세요.');
      let src; try { src = await toCleanCanvas(f, 1800); } catch (e) { bad++; continue; }
      const crop = { z: 1, x: .5, y: src.height / src.width > 1.6 ? .5 : .42 }, o = mixed ? nextCard() : base.design.o;
      if (mixed && sel.color === 'r' && !locked.color) { if (!bag.length) bag.push(...Rnd.COLORS.map(c => c[0]).filter(c => c !== 'r' && c !== 'photo').sort(() => Math.random() - .5)); o.color = bag.pop(); } /* 색이 몰리지 않게 */
      const t = o && (mixed || o.color === 'photo') ? bakeRandom(o, src) : base.t;
      sheet.push(await printCard({ t, src, file: f, crop, design: o ? { o } : base.design }, pre)); n++; showSheet();
      await new Promise(r => setTimeout(r));
    }
    $('a4List').scrollLeft = 1e6;
    say(n + '장을 담았어요.' + (bad ? ' ' + bad + '장은 열 수 없었어요.' : ''));
  }, '사진을 여는 중이에요.');
}
/* 담은 카드 하나를 화면에 다시 올려 얼굴 위치나 디자인을 고친다 */
async function editCard(i) {
  const c = sheet[i]; if (!c || printing) return;
  try {
    const src = c.src || await toCleanCanvas(c.file);
    photo = src; crop = Object.assign({}, c.crop); $('zoom').value = crop.z; updatePhoto();
    if (c.design.o) { if (cur >= 0) designCur = cur; showMode('rand'); want = -1; anim = null; offX = 0; await draw(c.design.o, true); } else await setTheme(c.design.i);
    closeA4(); editing = i; $('pop').hidden = false; $('btnDone').textContent = '고친 카드로 바꾸기'; drawCrop($('crop'), 330, 510); say((i + 1) + '번째 카드예요. 사진을 끌어 맞춰 주세요.');
  } catch (e) { console.error(e); say('카드를 다시 열지 못했어요.'); }
}
async function doneEdit() {
  const i = editing, file = i >= 0 && sheet[i] ? sheet[i].file : null; closePop();
  if (i < 0 || !sheet[i]) return;
  await a4(async () => { const c = await printCard(Object.assign(nowCard(), { file })); drop(sheet[i]); sheet[i] = c; say((i + 1) + '번째 카드를 바꿨어요.'); }, '카드를 바꾸는 중이에요.');
  openA4();
}
function openA4() { closePop(); closeDrawer(); $('a4').hidden = false; $('btnA4').setAttribute('aria-expanded', 'true'); showSheet(); }
$('btnMany').onclick = () => $('files').click();
$('files').onchange = e => { const l = [...e.target.files]; e.target.value = ''; if (l.length) addMany(l); };
$('a4Mix').onclick = () => { mixed = true; showSheet(); }; $('a4Same').onclick = () => { mixed = false; showSheet(); };
$('a4Stop').onclick = () => { stop = true; };
$('btnA4').onclick = () => { if ($('a4').hidden) openA4(); else closeA4(); };
$('a4Shut').onclick = closeA4; $('a4Add').onclick = addCard;
$('a4Clear').onclick = () => { sheet.forEach(drop); sheet.length = 0; showSheet(); };
$('a4Big').onclick = () => { per = 4; showSheet(); }; $('a4Small').onclick = () => { per = 9; showSheet(); };
$('a4Make').onclick = () => a4(async () => saveArt(await pdfBlob(), '포카웨이커_v10_A4.pdf', 'PDF를'), 'PDF를 만드는 중이에요.');
function closeA4() { $('a4').hidden = true; $('btnA4').setAttribute('aria-expanded', 'false'); }

/* ---------- 버튼 ---------- */
function closePop() { editing = -1; $('btnDone').textContent = '완료'; $('pop').hidden = true; $('btnCrop').setAttribute('aria-expanded', 'false'); }
$('btnCrop').onclick = () => {
  if (!ready) return;
  closeA4();
  if (!$('pop').hidden) return closePop();
  $('pop').hidden = false; $('btnCrop').setAttribute('aria-expanded', 'true'); drawCrop($('crop'), 330, 510);
};
$('btnDone').onclick = doneEdit;
addEventListener('keydown', e => { if (e.key === 'Escape') { closeA4(); closePop(); closeDrawer(); } });
let cropRaf = 0;
const cropChanged = () => { if (!cropRaf) cropRaf = requestAnimationFrame(() => { cropRaf = 0; updatePhoto(); render(); }); };
function moveCrop(dx, dy) {
  const r = cropRect(), k = r[2] / $('crop').clientWidth;
  const fx = photo.width - r[2], fy = photo.height - r[3];
  if (fx > 1) crop.x = Math.max(0, Math.min(1, crop.x - dx * k / fx));
  if (fy > 1) crop.y = Math.max(0, Math.min(1, crop.y - dy * k / fy));
  cropChanged();
}
let cd = null;
$('crop').addEventListener('pointerdown', e => { $('crop').setPointerCapture(e.pointerId); cd = [e.clientX, e.clientY]; });
$('crop').addEventListener('pointermove', e => { if (cd) { moveCrop(e.clientX - cd[0], e.clientY - cd[1]); cd = [e.clientX, e.clientY]; } });
$('crop').addEventListener('pointerup', () => cd = null); $('crop').addEventListener('pointercancel', () => cd = null);
$('crop').addEventListener('keydown', e => {
  const d = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
  if (d) { e.preventDefault(); moveCrop(...d); }
});
$('zoom').oninput = e => { crop.z = +e.target.value; cropChanged(); };
$('btnPick').onclick = () => { closePop(); $('file').click(); };
$('file').onchange = e => { takeFile(e.target.files[0]); e.target.value = ''; };
$('btnSave').onclick = save;
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const l = e.dataTransfer.files; if (l.length > 1) { openA4(); addMany([...l]); } else takeFile(l[0]); });
addEventListener('paste', e => {
  const it = [...(e.clipboardData ? e.clipboardData.items : [])].find(i => i.type.startsWith('image/'));
  if (it) { e.preventDefault(); takeFile(it.getAsFile()); }
});
addEventListener('resize', () => { zoom = 1; pan = [0, 0]; layout(); });
cv.addEventListener('webglcontextlost', e => e.preventDefault());
cv.addEventListener('webglcontextrestored', async () => {
  cache.clear(); th = null; initGL();
  Rnd.trim();
  try { if (mode === 'rand') { th = null; await draw(curO, true); } else { th = await ensureTheme(cur); layout(); } } catch (e) { console.warn(e); say('카드를 다시 불러오지 못했어요. 새로 고쳐 주세요.'); }
});
async function loadSample() { setPhoto(await toCanvas(SAMPLE)); render(); }
async function toCanvas(u) { const i = await loadImg(u); const c = mk(i.width, i.height); c.getContext('2d').drawImage(i, 0, 0); return c; }
async function boot() {
  try { initGL(); }
  catch (e) { console.error(e); say('이 브라우저에서는 카드를 그릴 수 없어요. 최신 브라우저로 열어 주세요.'); return; }
  try {
    loading(true);
    setBg(THEMES[0].bg, true); markTab();
    th = await ensureTheme(0);
    ready = true;
    await loadSample(); layout();
    if (document.fonts) document.fonts.ready.then(layout);
    preload();
  } catch (e) { console.error(e); say('카드를 불러오지 못했어요. 새로 고쳐 주세요.'); }
  finally { loading(false); }
}
/* ---------- 랜덤 뽑기 ---------- */
let mode = 'design', curO = null, drawing = Promise.resolve(), sprReady = null, lastMs = 0, parts = [], designCur = 0;
const hist = [], sel = { color: 'r', motif: 'r', amount: 'r' }, locked = { color: false, motif: false, amount: false };
const KEYS = [['color', '색', Rnd.COLORS], ['motif', '포인트', Rnd.MOTIFS], ['amount', '양', Rnd.AMOUNTS]], chips = {};
const LOCK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path class="sh" d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const RMETA = { env: 1, key: 1, t: 1, hik: 1, hit: 1, additive: true, hmax: 12 };
function loadSpr() {
  if (!sprReady) sprReady = loadParts(SPR.files).then(async d => { await Rnd.init(d); buildChips(); $('phNote').hidden = !Rnd.placeholder; }).catch(e => { sprReady = null; throw e; });
  return sprReady;
}
function buildChips() {
  for (const [key, label, list] of KEYS) {
    const sec = document.createElement('section'), head = document.createElement('div'), h = document.createElement('b'), lk = document.createElement('button'), row = document.createElement('div');
    h.textContent = label; lk.type = 'button'; lk.className = 'lock'; lk.innerHTML = LOCK; lk.setAttribute('aria-label', label + ' 고정');
    lk.setAttribute('aria-pressed', 'false');
    lk.onclick = () => { locked[key] = !locked[key]; lk.setAttribute('aria-pressed', String(locked[key])); };
    row.className = 'chips'; chips[key] = {};
    for (const [v, name] of list) {
      if (key === 'motif' && !Rnd.has(v)) continue;
      const b = document.createElement('button'); b.type = 'button'; b.textContent = name;
      b.onclick = () => { sel[key] = v; markChips(); if (v !== 'r' && curO) draw(Object.assign({}, curO, { [key]: v }), false); };
      row.append(b); chips[key][v] = b;
    }
    head.append(h, lk); sec.append(head, row); $('drawer').append(sec);
  }
  markChips();
}
function markChips() { for (const [key] of KEYS) for (const v in chips[key]) chips[key][v].setAttribute('aria-pressed', String(sel[key] === v)); }
function nextCard() {
  const r = new Uint32Array(4); crypto.getRandomValues(r);
  const value = (key, list, i) => sel[key] !== 'r' ? sel[key] : locked[key] && curO ? curO[key] : list[r[i] % list.length];
  return {
    color: value('color', Rnd.COLORS.map(c => c[0]).filter(c => c !== 'r' && c !== 'photo'), 0),
    motif: value('motif', Rnd.MOTIFS.map(c => c[0]).filter(c => c !== 'r' && Rnd.has(c)), 1),
    amount: value('amount', ['calm', 'mid', 'mid', 'full', 'full'].map(x => x), 2),
    rand: r[3] & 0xfffff,
  };
}
function dropRandom() {
  if (th && th.rnd) { Object.values(th.tex).forEach(x => gl.deleteTexture(x)); th = null; }
}
function bakeRandom(o, src) {
  const pl = Rnd.plan(o, src), t = prepare(Rnd.screen(pl, 768), RMETA, 768); t.meta = RMETA; t.rnd = pl; Rnd.trim(); return t;
}
async function makeRandom(o) {
  const t0 = performance.now(), pl = Rnd.plan(o, photo);
  const t1 = performance.now(), TW = view.px * view.dpr > 8.5 ? 1024 : 768, imgs = Rnd.screen(pl, TW), t2 = performance.now();
  const t = prepare(imgs, RMETA, TW); t.meta = RMETA; t.rnd = pl; t.tex = {};
  ['k_env', 'k1', 'k2', 'k3', 'k4', 'k5'].forEach(n => t.tex[n] = makeTex(imgs[n], 0));
  t.tex.t = makeTex(imgs.t, 4); t.tex.aux = makeTex(t.aux, 5); t.tex.shadow = makeTex(t.shadowC, 7);
  delete t.shadowC; Rnd.trim();
  lastMs = performance.now() - t0; parts = [t1 - t0, t2 - t1, performance.now() - t2].map(Math.round);
  return t;
}
/* o 없으면 새로 뽑기. keep: '이전' 목록에 남기지 않는다 */
let queued = 0;
function draw(o, keep) {
  if (!ready || !SPR || printing) return drawing;
  if (!o && queued) return drawing;
  queued++;
  drawing = drawing.then(async () => {
    if (mode !== 'rand') return;
    loading(true);
    try {
      await loadSpr(); await tick();
      const next = o || nextCard(), t = await makeRandom(next);
      if (mode !== 'rand') { Object.values(t.tex).forEach(x => gl.deleteTexture(x)); return; }
      if (curO && !keep && Rnd.encode(curO) !== Rnd.encode(next)) { hist.push(curO); if (hist.length > 20) hist.shift(); }
      curO = next; dropRandom(); th = t; cur = want = -1; zoom = 1; pan = [0, 0]; offX = 0;
      $('code').value = Rnd.encode(curO); $('btnBack').disabled = !hist.length;
      setBg(t.rnd.bg, true); layout(); say('');
    } catch (e) { console.error(e); say('카드를 만들지 못했어요. 다시 눌러 주세요.'); }
    finally { loading(false); }
  }).finally(() => { queued--; });
  return drawing;
}
function back() {
  if (!hist.length || queued) return drawing;
  const o = hist.pop(); $('btnBack').disabled = !hist.length;
  return draw(o, true);
}
function closeDrawer() { $('drawer').hidden = true; $('btnOpt').setAttribute('aria-expanded', 'false'); }
function showMode(m) {
  if (mode === m) return;
  mode = m;
  $('tabs').hidden = m !== 'design'; $('rnd').hidden = m !== 'rand';
  $('mDesign').setAttribute('aria-pressed', String(m === 'design')); $('mRand').setAttribute('aria-pressed', String(m === 'rand'));
  if (m === 'design') { closeDrawer(); $('phNote').hidden = true; } else if (Rnd.count) $('phNote').hidden = !Rnd.placeholder;
  setArrows(); markTab();
}
function enterRandom() {
  if (!ready || mode === 'rand') return drawing;
  if (cur >= 0) designCur = cur;
  showMode('rand'); want = -1; anim = null; offX = 0; layout();
  return draw(curO, !!curO);
}
$('mRand').onclick = enterRandom;
$('mDesign').onclick = () => { if (mode === 'rand') setTheme(designCur); };
$('mRand').hidden = !SPR; $('mode').hidden = !SPR;
$('btnDraw').onclick = () => draw();
$('btnBack').onclick = back;
$('btnOpt').onclick = () => { closePop(); closeA4(); const open = $('drawer').hidden; $('drawer').hidden = !open; $('btnOpt').setAttribute('aria-expanded', String(open)); };
$('btnShut').onclick = closeDrawer;
$('code').onchange = () => {
  const o = Rnd.decode($('code').value);
  if (o) { $('code').blur(); draw(o); }
  else { say('없는 번호예요. 여섯 자리를 확인해 주세요.'); $('code').value = curO ? Rnd.encode(curO) : ''; }
};
setArrows();
window.__poca = {
  enterRandom, draw: o => draw(typeof o === 'string' ? Rnd.decode(o) : o), back, idle: () => drawing,
  get code() { return curO && Rnd.encode(curO); }, get ms() { return lastMs; }, get split() { return parts; }, get count() { return th && th.rnd ? th.rnd.items.length : 0; },
  ready: boot(),
  setPose(yaw, pitch) { dragging = true; pose.yaw = yaw; pose.pitch = pitch; pose.vy = pose.vp = 0; render(); },
  exportPNG: () => exportBlob(), addCard, addMany, editCard, get sheet() { return sheet; }, pdf: async n => { per = n || per; return pdfBlob(); }, render, loadSample, setTheme, themes: THEMES.map(t => t.name),
  get theme() { return cur; }, get gpuThemes() { return [...cache.keys()]; }, get gl() { return gl; },
};
