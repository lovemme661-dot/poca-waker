#!/usr/bin/env python3
"""python3 build.py [--out ROOT] [sea=DIR ... metal=DIR wing=DIR cam=DIR leather=DIR] [spr=DIR]
ROOT/repo10, ROOT/art10 (index.html + data/*.js), ROOT/dist/포카웨이커_v10.html (한 파일)."""
import base64, json, pathlib, re, sys
R = pathlib.Path(__file__).resolve().parent
A = R.parent / 'assets'
THEMES = [('sea', '오로라 바다', 'bake', '#1d5a70'), ('black', '블랙 라벤더', 'bakeB', '#a78bd6'),
          ('cream', '딸기 생크림', 'bakeC2', '#8e2f47'), ('candy', '젤리 캔디', 'bakeD', '#2f4f8f'),
          ('metal', '리퀴드 크롬', 'bakeE', '#1c2438'), ('wing', '다크 윙', 'bakeF', '#93a6cb'),
          ('cam', '레트로 디카', 'bakeG', '#bf5a3c'), ('leather', '블랙 레더', 'bakeH', '#c79c66')]
PAPER = {'sea': '#ebe5e6', 'black': '#e6e0ee', 'cream': '#f6e9e6', 'candy': '#e9f1f6', 'metal': '#dfe2e6', 'wing': '#cfd3dc', 'cam': '#e4e6e3', 'leather': '#d9d5d0'}
GROUP = {t[0]: '남자용 4종' if t[0] in ('metal', 'wing', 'cam', 'leather') else '기본 4종' for t in THEMES}
MAIN, HI = ['k_env', 'k1', 'k2', 'k3', 'k4', 'k5', 't', 'd', 'a'], ['hi_k', 'hi_t']
LIMIT = 1_850_000   # 파일 하나(1.9MB 이하)에 담는 base64 글자 수
DESC = ('꾸민 탑로더 포토카드에 내 사진을 넣어 보는 페이지예요. '
        '디자인을 고르거나 랜덤으로 뽑고, 사진은 기기 밖으로 나가지 않으며 PNG로 저장할 수 있어요.')

ROOT, folders = R.parent.parent, {}
spr = R.parent / 'sprites'
args = sys.argv[1:]
while args:
    a = args.pop(0)
    if a == '--out': ROOT = pathlib.Path(args.pop(0)).resolve()
    else:
        k, v = a.split('=', 1)
        if k == 'spr': spr = pathlib.Path(v)
        else: folders[k] = pathlib.Path(v)
assert set(folders) <= {t[0] for t in THEMES}, folders

MIME = {'.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png'}
b64 = lambda p: base64.b64encode(p.read_bytes()).decode()
uri = lambda p: 'data:%s;base64,%s' % (MIME[p.suffix], b64(p))
assets = lambda t: re.sub(r'ASSET:([\w.]+)', lambda m: uri(A / m[1]), t)

def pack(tid, data, names, start):
    files, cur, room = [], {}, LIMIT
    for n in names:
        s = data[n]
        while s:
            cur[n], s = s[:room], s[room:]
            room -= len(cur[n])
            if room <= 0: files.append(cur); cur, room = {}, LIMIT
    if cur: files.append(cur)
    return [('%s_%02d' % (tid, start + i), f) for i, f in enumerate(files)]

themes, chunks = [], []
for tid, name, folder, bg in THEMES:
    B = folders.get(tid, R.parent / folder)
    miss = [n + '.webp' for n in MAIN + HI if not (B / (n + '.webp')).is_file()]
    if not (B / 'meta.json').is_file(): miss.append('meta.json')
    if miss:
        print('경고: %s (%s) 건너뜀, 없는 파일: %s' % (tid, B, ' '.join(miss)), file=sys.stderr); continue
    raw = json.loads((B / 'meta.json').read_text())
    # 셰이더가 쓰는 값: 선형값 = sRGB해독(픽셀) * 배율
    meta = {'env': 1, 'key': 1, 't': 1, 'hik': 1, 'hit': 1, 'additive': True, 'hmax': 12}
    meta.update(raw.get('page', {}))
    paper = meta.pop('bg', PAPER[tid])
    if tid in ('metal', 'cam', 'leather'): meta['rim'] = 0   # 투명 케이스가 없는 틀
    assert re.fullmatch('#[0-9a-fA-F]{6}', bg), (tid, bg)
    data = {n: b64(B / (n + '.webp')) for n in MAIN + HI}
    main = pack(tid, data, MAIN, 1); hi = pack(tid, data, HI, len(main) + 1)
    chunks += main + hi
    themes.append({'group': GROUP[tid], 'id': tid, 'name': name, 'bg': bg, 'paper': paper, 'meta': meta, 'files': [n for n, _ in main], 'hi': [n for n, _ in hi]})
if not themes: sys.exit('만들 테마가 없어요')

sprdef = None
if (spr / 'index.json').is_file():
    idx = json.loads((spr / 'index.json').read_text())
    data = {'index': b64(spr / 'index.json')}
    for i in range(1 + max(p['atlas'] for p in idx['parts'])):
        for k in 'ktdg':
            f = spr / ('%s_%d.webp' % (k, i))
            if f.is_file(): data[k + str(i)] = b64(f)
            else: assert k == 'g', f
    packed = pack('spr', data, list(data), 1); chunks += packed
    sprdef = {'files': [n for n, _ in packed]}
    print('sprites', spr, len(idx['parts']), '(placeholder)' if idx.get('placeholder') else '')
else:
    print('경고: 스프라이트 없음, 랜덤 뽑기 숨김:', spr, file=sys.stderr)

rnd = (R / 'rnd.js').read_text(encoding='utf-8')
js = (R / 'app.js').read_text(encoding='utf-8').replace('/*THEMES*/0', json.dumps(themes, ensure_ascii=False)).replace('/*SPR*/null', json.dumps(sprdef))
js = js.replace("'use strict';", "'use strict';\n" + rnd, 1)
assert '</script' not in js
js = assets(js)
page = (R / 'index.html').read_text(encoding='utf-8').replace('/*CSS*/', assets((R / 'style.css').read_text(encoding='utf-8')))

def html(data_blocks, csp, search=False):
    h = page
    if csp is None: h = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>\n', '', h)
    else: h = h.replace("script-src 'unsafe-inline'", 'script-src ' + csp)
    if search: h = h.replace('</title>\n', '</title>\n<meta name="claude:search" content="%s">\n' % DESC)
    return h.replace('/*DATA*/', data_blocks).replace('/*JS*/', js)

def split_site(folder, csp, search):
    d = ROOT / folder / 'data'; d.mkdir(parents=True, exist_ok=True)
    for old in d.glob('*.js'): old.unlink()
    for n, f in chunks:
        p = d / (n + '.js')
        p.write_text('(window.POCA_DATA=window.POCA_DATA||{})["%s"]=%s;\n' % (n, json.dumps(f)), encoding='utf-8')
        assert p.stat().st_size <= 1_900_000
    (ROOT / folder / 'index.html').write_text(html('', csp, search), encoding='utf-8')
    print(ROOT / folder, len(chunks), 'data files')

split_site('repo10', "'self' file: 'unsafe-inline'", False)
split_site('art10', None, True)
blocks = ''.join('<script type="text/plain" id="poca-%s">%s</script>\n' % (n, json.dumps(f)) for n, f in chunks)
out = ROOT / 'dist' / '포카웨이커_v10.html'; out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(html(blocks, "'unsafe-inline'"), encoding='utf-8')
print(out, out.stat().st_size // 1024, 'KB', [t['id'] for t in themes])
