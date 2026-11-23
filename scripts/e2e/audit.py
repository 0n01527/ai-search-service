"""화면 점검 (Day 51): 3크기 × ko·en·가짜 언어 × 라이트·다크에서
 - 넘침: 가로 스크롤, 잘린 글(가로로 넘치는데 말줄임도 아닌 것), 화면 오른쪽 밖으로 나간 요소
 - 접근성(axe 대신 스스로 하는 검사): 대비(WCAG 4.5:1, 큰 글 3:1), 이름 없는 버튼·링크·입력, alt 없는 이미지,
   중복 id, 양수 tabindex, 키보드 포커스 표시, <html lang>, <main>
쓰는 법: python3 scripts/e2e/audit.py http://127.0.0.1:4173 [/tmp/audit]
(VITE_API=mock 빌드를 vite preview로. axe-core 정식 검사는 노트북에서: docs/laptop-todo.md)
"""
import json, sys, os
from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173'
outdir = sys.argv[2] if len(sys.argv) > 2 else '/tmp/audit'
os.makedirs(outdir, exist_ok=True)
SIZES = [(360, 740), (768, 1024), (1440, 900)]
LANGS = ['ko', 'en', 'pseudo']

CHECK = r"""
() => {
  const out = { overflow: [], clipped: [], offscreen: [], contrast: [], unnamed: [], noAlt: [], dupIds: [], posTabindex: [], lang: document.documentElement.lang, main: !!document.querySelector('main') };
  const W = document.documentElement.clientWidth;
  const vis = (el) => { const s = getComputedStyle(el); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const hiddenTree = (el) => { for (let e = el; e; e = e.parentElement) { if (e.getAttribute && e.getAttribute('aria-hidden') === 'true') return true; const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden') return true; } return false; };
  const desc = (el) => { let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; const c = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 2); if (c.length) s += '.' + c.join('.'); const t = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40); return t ? `${s} "${t}"` : s; };
  if (document.scrollingElement.scrollWidth > W + 1) out.overflow.push(document.scrollingElement.scrollWidth - W);
  const scrollerOf = (el) => { for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const ox = getComputedStyle(e).overflowX; if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') return e; } return null; };
  const all = [...document.querySelectorAll('body *')];
  for (const el of all) {
    if (!vis(el) || hiddenTree(el) || el.closest('.sr')) continue;
    const s = getComputedStyle(el);
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    // 잘린 글: 글자가 있는 요소가 가로로 넘치는데 말줄임이 아니고 스크롤도 아님
    if (hasText && el.scrollWidth > el.clientWidth + 1 && (s.overflowX === 'hidden' || s.overflowX === 'clip') && s.textOverflow !== 'ellipsis') out.clipped.push(desc(el));
    // 화면 밖: 스크롤 상자 안이 아닌데 오른쪽으로 나감
    const r = el.getBoundingClientRect();
    if (r.right > W + 1 && s.position !== 'fixed' && !scrollerOf(el) && hasText) out.offscreen.push(desc(el));
    // 대비
    if (hasText && !el.closest('[disabled],[aria-disabled="true"]') && el.tagName !== 'OPTION') {
      const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
      const fg = parse(s.color);
      let bg = null, img = false;
      const layers = [];
      for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== 'none' && !cs.backgroundImage.startsWith('url(')) { img = true; break; } const c = parse(cs.backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } }
      if (!img && fg) {
        bg = { r: 255, g: 255, b: 255 };
        for (const l of layers.reverse()) bg = { r: l.r * l.a + bg.r * (1 - l.a), g: l.g * l.a + bg.g * (1 - l.a), b: l.b * l.a + bg.b * (1 - l.a) };
        const f = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) };
        const L = (c) => { const ch = [c.r, c.g, c.b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]; };
        const a = L(f), b = L(bg); const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const size = parseFloat(s.fontSize), bold = +s.fontWeight >= 700;
        const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
        if (ratio < need - 0.01) out.contrast.push(`${desc(el)} ${ratio.toFixed(2)} < ${need} (${s.color} on rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)}))`);
      }
    }
  }
  // 이름
  const nameOf = (el) => {
    const lb = el.getAttribute('aria-labelledby');
    if (lb) return lb.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim();
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label').trim();
    if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l && l.textContent.trim()) return l.textContent.trim(); }
    const wrap = el.closest('label'); if (wrap && wrap.textContent.trim()) return wrap.textContent.trim();
    if (['BUTTON', 'A', 'SUMMARY'].includes(el.tagName) || el.getAttribute('role') === 'button') { const t = (el.innerText || '').trim(); if (t) return t; const im = el.querySelector('img[alt]'); if (im && im.alt) return im.alt; }
    return (el.getAttribute('title') || '').trim();
  };
  for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=checkbox], [role=switch]')) {
    if (hiddenTree(el) || (!vis(el) && el.tagName !== 'INPUT')) continue;
    if (el.tagName === 'INPUT' && !vis(el) && !el.closest('label') && !el.id && !el.getAttribute('aria-label')) continue;
    if (!nameOf(el)) out.unnamed.push(desc(el) + (el.tagName === 'INPUT' ? `[type=${el.type}]` : ''));
  }
  for (const im of document.querySelectorAll('img')) if (!im.hasAttribute('alt') && !hiddenTree(im)) out.noAlt.push(desc(im));
  const ids = {}; for (const e of document.querySelectorAll('[id]')) ids[e.id] = (ids[e.id] || 0) + 1;
  out.dupIds = Object.entries(ids).filter(([, n]) => n > 1).map(([k]) => k);
  for (const e of document.querySelectorAll('[tabindex]')) if (+e.getAttribute('tabindex') > 0) out.posTabindex.push(desc(e));
  for (const k of ['clipped', 'offscreen', 'contrast', 'unnamed', 'noAlt']) out[k] = [...new Set(out[k])].slice(0, 15);
  return out;
}
"""

FOCUS = r"""
() => {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const s = getComputedStyle(el);
  const shown = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none');
  const r = el.getBoundingClientRect();
  return { shown, onScreen: r.bottom > 0 && r.top < innerHeight + 2000, d: el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).split(' ')[0] : '') + ' ' + (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 30) };
}
"""

SEED = r"""
async () => {
  const a = window.__dmiMock;
  const enc = new TextEncoder();
  const ids = [];
  const rows = [['UDP 소켓 강의 정리 — 데이터그램 경계와 신뢰성 비교 (아주 긴 제목이 화면에서 어떻게 보이는지)', 'UDP 소켓은 데이터 경계가 있다. TCP는 스트림이라 경계가 없다.', '네트워크/소켓'],
                ['meeting-notes-2026-11-20.txt', 'Sprint retro: socket assignment due Friday', '회의'],
                ['메모.txt', '시험 범위 3장부터 7장까지', null]];
  for (const [name, body, cat] of rows) {
    const data = enc.encode(body);
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((x) => x.toString(16).padStart(2, '0')).join('');
    const r = await a.items.create({ meta: { fileName: name, mime: 'text/plain', size: data.length, sha256: sha, kind: 'text', textLength: body.length }, chunks: [{ text: body }], storeOriginal: true });
    await a.items.uploadFile(r.item.id, new Blob([data], { type: 'text/plain' }));
    if (cat) await a.items.update(r.item.id, { newCategory: cat, tags: ['시험', 'socket-programming', '네트워크'], memo: '교수님이 강조한 부분' });
    ids.push(r.item.id);
  }
  const cats = await a.categories();
  const s = await a.shares.create({ scope: 'category', targetId: cats[0].id, access: 'link', expires: '7d', canUpload: true });
  await a.items.addComment(ids[0], '다음 주 시험에 나온다고 했어요');
  return { item: ids[0], share: s.path };
}
"""

report = {'pages': {}, 'totals': {}}
with sync_playwright() as p:
    b = p.chromium.launch()
    for (w, h) in SIZES:
        for lang in LANGS:
            for theme in (['light', 'dark'] if w != 768 else ['light']):
                ctx = b.new_context(viewport={'width': w, 'height': h}, locale='ko-KR' if lang == 'ko' else 'en-US', color_scheme=theme, has_touch=w < 800, is_mobile=w < 500)
                pg = ctx.new_page()
                q = '?pseudo=1' if lang == 'pseudo' else '?pseudo=0'
                pg.goto(f'{base}/login{q}'); pg.wait_for_selector('form')
                pg.wait_for_timeout(250)
                pages = [('login', None)]
                results = {}
                results['login'] = pg.evaluate(CHECK)
                pg.fill('#email', 'doyun@hoseo.ac.kr'); pg.fill('#pw', 'password1'); pg.click('button.primary')
                pg.wait_for_selector('.search input')
                seed = pg.evaluate(SEED)
                word = '소켓' if lang == 'ko' else 'socket'
                for name, path in [('home', '/'), ('search', f'/search?q={word}'), ('library', '/library'), ('item', f"/items/{seed['item']}"), ('settings', '/settings'), ('inbox', '/inbox'), ('trash', '/trash')]:
                    pg.evaluate(f"history.pushState({{}}, '', {json.dumps(path)}); dispatchEvent(new PopStateEvent('popstate'))")
                    pg.wait_for_timeout(900)
                    results[name] = pg.evaluate(CHECK)
                    if w == 1440 and theme == 'light':
                        # 키보드 포커스: Tab 25번
                        pg.evaluate("document.activeElement && document.activeElement.blur()")
                        missing = []
                        for _ in range(25):
                            pg.keyboard.press('Tab')
                            f = pg.evaluate(FOCUS)
                            if f and not f['shown']: missing.append(f['d'])
                        results[name]['focusMissing'] = sorted(set(missing))[:10]
                    pg.screenshot(path=f'{outdir}/{name}-{w}-{lang}-{theme}.png', full_page=True)
                # 손님 공유 화면
                pg.evaluate(f"history.pushState({{}}, '', {json.dumps(seed['share'])}); dispatchEvent(new PopStateEvent('popstate'))")
                pg.wait_for_timeout(900)
                results['guest'] = pg.evaluate(CHECK)
                report['pages'][f'{w}-{lang}-{theme}'] = results
                ctx.close()
    b.close()

problems = 0
for combo, pages in report['pages'].items():
    for page, r in pages.items():
        bad = {k: v for k, v in r.items() if k in ('overflow', 'clipped', 'offscreen', 'contrast', 'unnamed', 'noAlt', 'dupIds', 'posTabindex', 'focusMissing') and v}
        if not r['main'] and page != 'login': bad['main'] = 'missing'
        if bad:
            problems += 1
            print(combo, page, json.dumps(bad, ensure_ascii=False))
json.dump(report, open(f'{outdir}/report.json', 'w'), ensure_ascii=False, indent=1)
print(f'문제 있는 화면: {problems}')
sys.exit(1 if problems else 0)
