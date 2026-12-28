'use strict';
const BAKE = /*BAKE*/0;      // {name: dataURI}
const META = /*META*/0;      // {env,key,t,hik,hit,additive,hmax}
const SAMPLE = 'ASSET:sample.jpg';
const $ = id => document.getElementById(id);
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctx2 = c => c.getContext('2d', { willReadFrequently: true });
const BG = [0xeb, 0xe5, 0xe6];
const FW = 96, FH = 120, PW = 55, PH = 85, MAXT = 22, ROLL = -5 * Math.PI / 180;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LIN = new Float32Array(256).map((_, i) => { const v = i / 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); });
const ENC = new Uint8ClampedArray(4097).map((_, i) => { const v = i / 4096; return Math.round(255 * (v <= .0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - .055)); });

let sayT = 0;
function say(t) { clearTimeout(sayT); $('msg').textContent = t; if (t) sayT = setTimeout(() => { $('msg').textContent = ''; }, 6000); }

/* ---------- 그림 읽기 ---------- */
function loadImg(url) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }); }
async function bakeImg(name) {
  const u = BAKE[name];
  try { return await loadImg(u); }
  catch (e) {
    const s = atob(u.slice(u.indexOf(',') + 1)), b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return createImageBitmap(new Blob([b], { type: u.slice(5, u.indexOf(';')) }), { premultiplyAlpha: 'none' });
  }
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
  float side=clamp(.5-loader(pb)/aa,0.,1.)*(1.-cov)*min(length(uTilt)*4.,1.);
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
  o+=(1.-o)*.06*min(gloss,1.)*min(length(uTilt)*1.6,1.)*clamp(.5-loader(q)/aa,0.,1.);
  o+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.*step(.002,distance(col,uBg));
  gl_FragColor=vec4(o,1.);
}`.replace(/BASE_H/g, '4.5').replace('PW2', (PW / 2).toFixed(1)).replace('PH2', (PH / 2).toFixed(1));

const cv = $('gl');
let gl, U = {}, tex = {}, ready = false;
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

let imgs = {}, aux = null, shadowC = null, box = { x0: -40, x1: 40, y0: -52, y1: 52 }, seen = { x0: -44, x1: 44, y0: -55, y1: 55 }, tc = [1, 1, 1];
/* 시차용 높이: 부품을 조금 넓힌 뒤 기울기를 SLOPE 이하로 눌러, 기울여도 윤곽이 겹쳐 보이지 않게 한다 */
const BASE = 4.5, SLOPE = 1.1, MAXPAR = .34;
function reliefMap(W, H) {
  const w = 384, h = 480, ppm = w / FW, d = pixels(imgs.d, w, h), n = w * h;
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
function prepare() {
  /* aux: R = 시차용 높이, G = 카드 윤곽, B = 원래 높이 */
  const W = 1024, H = 1280, d = pixels(imgs.d, W, H), a = pixels(imgs.a, W, H), rel = reliefMap(W, H);
  let hasA = false; for (let i = 3; i < a.length; i += 4) if (a[i] < 250) { hasA = true; break; }
  const ch = hasA ? 3 : 0, out = new ImageData(W, H), o = out.data;
  /* 카드 밖에 떠 있는 작은 점(렌더 잡티)은 윤곽에서 지운다 */
  const sum = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) for (let x = 0, row = 0; x < W; x++) { row += a[(y * W + x) * 4 + ch] > 128 ? 1 : 0; sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + row; }
  const R = 9, clean = (x, y, v) => {
    if (!v) return 0;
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
  const w = 240, h = 300, t = pixels(imgs.t, w, h), m = pixels(aux, w, h), buf = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const al = m[i * 4 + 1] / 255;
    for (let c = 0; c < 3; c++) buf[i * 3 + c] = Math.min(1, LIN[t[i * 4 + c]] * META.t) * (1 - al) + .8 * al;
  }
  /* 바닥의 작은 점은 중앙값으로 지운다 */
  const tmp = Float32Array.from(buf), near = new Float32Array(25);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) for (let c = 0; c < 3; c++) {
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
  blur(buf, tmp, 1, 0, 2); blur(tmp, buf, 0, 1, 2);
  const si = new ImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) si.data[i * 4 + c] = ENC[(Math.min(1, buf[i * 3 + c]) * 4096) | 0];
    si.data[i * 4 + 3] = 255;
  }
  shadowC = mk(w, h); shadowC.getContext('2d').putImageData(si, 0, 0);
  /* 가운데(창)의 반사·투과량 */
  const at = img => { const x = ctx2(mk(8, 8)); x.drawImage(img, img.width * .47, img.height * .47, img.width * .06, img.height * .06, 0, 0, 8, 8); const p = x.getImageData(0, 0, 8, 8).data, s = [0, 0, 0]; for (let i = 0; i < 256; i += 4) for (let c = 0; c < 3; c++) s[c] += LIN[p[i + c]] / 64; return s; };
  tc = at(imgs.t).map(v => Math.max(.7, Math.min(1.1, v * META.t)));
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
  ['uEnv', 'uKr', 'uKh', 'uKv', 'uT', 'uAux', 'uPhoto', 'uShadow', 'uRes', 'uCentre', 'uTilt', 'uShift', 'uPx', 'uSlide', 'uCamD', 'uEnvM', 'uKeyM', 'uTM', 'uAdd', 'uHmax', 'uW', 'uBg', 'uTc', 'uRot'].forEach(n => U[n] = gl.getUniformLocation(pr, n));
  ['uEnv', 'uKr', 'uKh', 'uKv', 'uT', 'uAux', 'uPhoto', 'uShadow'].forEach((n, i) => gl.uniform1i(U[n], i));
  ['k_env', 'k1', 'k2', 'k3', 'k4', 'k5'].forEach(n => tex[n] = makeTex(imgs[n], 0));
  tex.t = makeTex(imgs.t, 4); tex.aux = makeTex(aux, 5); tex.shadow = makeTex(shadowC, 7);
  tex.photo = null;
  if (photoTexSrc) setPhotoTex();
}

/* ---------- 사진 ---------- */
let photo = null, crop = { z: 1, x: .5, y: .5 }, photoTexSrc = null;
function cropRect() {
  const a = PW / PH; let w = photo.width, h = photo.height;
  if (w / h > a) w = h * a; else h = w / a;
  w /= crop.z; h /= crop.z;
  return [(photo.width - w) * crop.x, (photo.height - h) * crop.y, w, h];
}
function drawCrop(c, W, H) {
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(photo, ...cropRect(), 0, 0, W, H);
}
function setPhotoTex() {
  if (tex.photo) gl.deleteTexture(tex.photo);
  tex.photo = makeTex(photoTexSrc, 6, true);
}
function updatePhoto() {
  if (!photoTexSrc) photoTexSrc = mk(1024, 2048);
  drawCrop(photoTexSrc, 1024, 2048);
  setPhotoTex();
  if (!$('pop').hidden) drawCrop($('crop'), 330, 510);
}
function setPhoto(src) { photo = src; crop = { z: 1, x: .5, y: .5 }; $('zoom').value = 1; updatePhoto(); }
/* 어떤 사진이든 캔버스에 다시 그려 촬영 위치 같은 정보(EXIF)를 버린다 */
async function toCleanCanvas(blob) {
  let bmp = null, url = null;
  try {
    try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
    catch (e) { url = URL.createObjectURL(blob); bmp = await loadImg(url); }
    const k = Math.min(1, 3200 / Math.max(bmp.width, bmp.height));
    const c = mk(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height);
    return c;
  } finally { if (url) URL.revokeObjectURL(url); if (bmp && bmp.close) bmp.close(); }
}
async function takeFile(f) {
  if (!f || !ready) return;
  if (!((f.type || '').startsWith('image/') || /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif)$/i.test(f.name || ''))) { say('사진 파일을 골라 주세요.'); return; }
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
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
  setRes(w, h, dpr); dragDpr = dpr;
  const r = $('stage').getBoundingClientRect();
  const px = Math.min(r.width * .97 / (seen.x1 - seen.x0), r.height * .985 / (seen.y1 - seen.y0));
  view = { w, h, dpr, px, cx: r.left + r.width / 2 - (seen.x0 + seen.x1) / 2 * px, cy: r.top + r.height / 2 + (seen.y0 + seen.y1) / 2 * px };
  /* 가로 화면에서는 버튼을 카드 바로 옆에 둔다 */
  const wide = matchMedia('(orientation:landscape)').matches, bar = $('bar').style;
  bar.left = wide ? Math.min(w - bar_w(), r.left + r.width / 2 + (seen.x1 - seen.x0) / 2 * px + 20) + 'px' : '';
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
  if (!ready || gl.isContextLost()) return;
  const d = cv.width / view.w, px = view.px * zoom * d, m = rotation();
  gl.viewport(0, 0, cv.width, cv.height);
  gl.uniform2f(U.uRes, cv.width, cv.height);
  gl.uniform2f(U.uCentre, (view.cx * zoom + pan[0]) * d, (view.cy * zoom + pan[1]) * d);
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
  gl.uniform3f(U.uBg, LIN[BG[0]], LIN[BG[1]], LIN[BG[2]]);
  gl.uniform3fv(U.uTc, tc);
  /* k1 정면, k2 왼쪽, k3 오른쪽, k4 위, k5 아래 (카드에서 본 빛 방향) */
  bind(0, tex.k_env); bind(1, tex.k1); bind(2, tx > 0 ? tex.k2 : tex.k3); bind(3, ty > 0 ? tex.k5 : tex.k4);
  bind(4, tex.t); bind(5, tex.aux); bind(6, tex.photo); bind(7, tex.shadow);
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

/* ---------- 끌기·확대 ---------- */
const pts = new Map(); let g0 = null;
function zoomAt(nz, x, y) {
  nz = Math.max(1, Math.min(3.5, nz));
  /* screen = base*zoom + pan */
  const bx = (x - pan[0]) / zoom, by = (y - pan[1]) / zoom;
  pan = nz === 1 ? [0, 0] : [x - bx * nz, y - by * nz]; zoom = nz;
}
cv.addEventListener('pointerdown', e => {
  if (!$('pop').hidden) closePop();
  cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
  dragging = true; g0 = null; pose.vy = pose.vp = 0;
});
cv.addEventListener('pointermove', e => {
  const o = pts.get(e.pointerId); if (!o) return;
  pts.set(e.pointerId, [e.clientX, e.clientY]);
  if (pts.size === 1) {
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
const up = e => { pts.delete(e.pointerId); g0 = null; if (!pts.size) { dragging = false; if (reduced) pose.yaw = pose.pitch = 0; kick(); } };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(zoom * Math.exp(-e.deltaY * .0015), e.clientX, e.clientY); kick(); }, { passive: false });
cv.addEventListener('dblclick', () => { zoom = 1; pan = [0, 0]; kick(); });

/* ---------- 저장 ---------- */
async function exportBlob() {
  const hk = await bakeImg('hi_k'), ht = await bakeImg('hi_t');
  const m = .4, x0 = box.x0 - m, y1 = box.y1 + m, bw = box.x1 - box.x0 + 2 * m, bh = box.y1 - box.y0 + 2 * m;
  const W = 2400, s = W / bw, H = Math.round(bh * s);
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
    const P = read(() => wx.drawImage(photo, ...cropRect(), (-PW / 2 - x0) * s, (y1 - PH / 2) * s - top, PW * s, PH * s), 'rgb(' + BG + ')');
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
  return new Promise((res, rej) => out.toBlob(b => b ? res(b) : rej(new Error('blob')), 'image/png'));
}
/* 아티팩트용 저장: 저장 기능이 없으면 그림을 띄워 직접 저장하게 한다 */
const inArtifact = !!(window.claude && window.claude.use);
const dlReady = inArtifact ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function saveArt(blob, filename) {
  const dl = await Promise.race([dlReady, new Promise(r => setTimeout(r, 3000, null))]);
  if (dl) {
    try { await dl.save({ filename, data: blob }); say('PNG를 저장했어요.'); }
    catch (e) { say('저장하지 않았어요. 필요하면 다시 눌러 주세요.'); }
    return;
  }
  const url = URL.createObjectURL(blob);
  if (!inArtifact) {
    const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000); say('PNG를 저장했어요.'); return;
  }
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
  saving = true; $('btnSave').disabled = true; say('PNG를 만드는 중이에요.');
  try { await new Promise(r => setTimeout(r, 30)); await saveArt(await exportBlob(), '포카웨이커_v7.png'); }
  catch (e) { console.error(e); say('저장하지 못했어요. 다시 눌러 주세요.'); }
  saving = false; $('btnSave').disabled = false;
}

/* ---------- 버튼 ---------- */
function closePop() { $('pop').hidden = true; $('btnCrop').setAttribute('aria-expanded', 'false'); }
$('btnCrop').onclick = () => {
  if (!ready) return;
  if (!$('pop').hidden) return closePop();
  $('pop').hidden = false; $('btnCrop').setAttribute('aria-expanded', 'true'); drawCrop($('crop'), 330, 510);
};
$('btnDone').onclick = closePop;
addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });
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
addEventListener('drop', e => { e.preventDefault(); takeFile(e.dataTransfer.files[0]); });
addEventListener('paste', e => {
  const it = [...(e.clipboardData ? e.clipboardData.items : [])].find(i => i.type.startsWith('image/'));
  if (it) { e.preventDefault(); takeFile(it.getAsFile()); }
});
addEventListener('resize', () => { zoom = 1; pan = [0, 0]; layout(); });
cv.addEventListener('webglcontextlost', e => e.preventDefault());
cv.addEventListener('webglcontextrestored', () => { initGL(); render(); });

async function loadSample() { setPhoto(await toCanvas(SAMPLE)); render(); }
async function toCanvas(u) { const i = await loadImg(u); const c = mk(i.width, i.height); c.getContext('2d').drawImage(i, 0, 0); return c; }
async function boot() {
  try {
    await Promise.all(['k_env', 'k1', 'k2', 'k3', 'k4', 'k5', 't', 'd', 'a'].map(async n => { imgs[n] = await bakeImg(n); }));
    prepare(); initGL();
    ready = true;
    await loadSample(); layout();
    if (document.fonts) document.fonts.ready.then(layout);
  } catch (e) { console.error(e); say('이 브라우저에서는 카드를 그릴 수 없어요. 최신 브라우저로 열어 주세요.'); }
}
window.__poca = {
  ready: boot(),
  setPose(yaw, pitch) { dragging = true; pose.yaw = yaw; pose.pitch = pitch; pose.vy = pose.vp = 0; render(); },
  exportPNG: exportBlob, render, loadSample,
};
