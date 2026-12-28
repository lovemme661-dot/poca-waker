#!/usr/bin/env python3
"""python3 build.py [bakeDir] [out.html]  — 모든 것을 한 파일로 묶는다."""
import base64, json, pathlib, re, sys
R = pathlib.Path(__file__).resolve().parent
A = R.parent / 'assets'
B = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else R.parent / 'bake'
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else R.parent / 'dist' / '포카웨이커_v7.html'
MIME = {'.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png'}
uri = lambda p: 'data:%s;base64,%s' % (MIME[p.suffix], base64.b64encode(p.read_bytes()).decode())
assets = lambda t: re.sub(r'ASSET:([\w.]+)', lambda m: uri(A / m[1]), t)
NAMES = ['k_env', 'k1', 'k2', 'k3', 'k4', 'k5', 't', 'd', 'a', 'hi_k', 'hi_t']
bake = {n: uri(B / (n + '.webp')) for n in NAMES}
raw = json.loads((B / 'meta.json').read_text())
# 셰이더가 쓰는 값: 선형값 = sRGB해독(픽셀) * 배율
meta = {'env': 1, 'key': 1, 't': 1, 'hik': 1, 'hit': 1, 'additive': True, 'hmax': 12}
meta.update(raw.get('page', {}))
js = (R / 'app.js').read_text(encoding='utf-8')
js = js.replace('/*BAKE*/0', json.dumps(bake)).replace('/*META*/0', json.dumps(meta))
assert '</script' not in js
html = (R / 'index.html').read_text(encoding='utf-8').replace('/*CSS*/', assets((R / 'style.css').read_text(encoding='utf-8'))).replace('/*JS*/', assets(js))
OUT.parent.mkdir(exist_ok=True)
OUT.write_text(html, encoding='utf-8')
print(OUT, len(html.encode()) // 1024, 'KB', meta)
