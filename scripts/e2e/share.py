"""Day 34 완료 기준: 공유 링크로 연 화면 (가짜 API 빌드). 범위 밖 항목은 어디서도 안 보인다"""
import sys, os, json
from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173'
out = sys.argv[2] if len(sys.argv) > 2 else '/tmp/shots'
os.makedirs(out, exist_ok=True)
errors, report = [], {}

def go(pg, path):
    # 새로고침하면 가짜 API 상태가 사라지므로 주소만 바꾼다
    pg.evaluate("(p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }", path)

with sync_playwright() as p:
    b = p.chromium.launch()
    for w, h in [(1440, 900), (360, 800)]:
        ctx = b.new_context(viewport={'width': w, 'height': h}, locale='ko-KR')
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto(f'{base}/login'); pg.wait_for_selector('form')
        pg.fill('#email', 'doyun@hoseo.ac.kr'); pg.fill('#pw', 'password1'); pg.click('button.primary')
        pg.wait_for_selector('.search input')
        info = pg.evaluate('''async () => {
          const api = window.__dmiMock; api.seedUniverse(40);
          const cats = await api.categories(); const net = cats.find((c) => c.name === '네트워크');
          const s = await api.shares.create({ scope: 'category', targetId: net.id, access: 'link', expires: '7d' });
          const outside = api._items.find((i) => i.categoryId && i.categoryId !== net.id);
          await api.logout();
          return { path: s.path, outside: outside.id, outsideTitle: outside.title };
        }''')
        go(pg, info['path'])
        pg.wait_for_selector('.guest-card')
        cats = pg.eval_on_selector_all('.guest-card .chip.cat', 'els => [...new Set(els.map((e) => e.textContent))]')
        report[f'categoriesShown-{w}'] = cats
        if cats != ['네트워크']: errors.append(f'{w}: 범위 밖 카테고리가 보임 {cats}')
        pg.screenshot(path=f'{out}/share-{w}.png', full_page=False)
        pg.fill('#guest-q', '소켓'); pg.keyboard.press('Enter')
        pg.wait_for_selector('text=찾았어요')
        titles = pg.eval_on_selector_all('.guest-card h3', 'els => els.map((e) => e.textContent)')
        if info['outsideTitle'] in titles: errors.append('검색에 범위 밖 항목')
        pg.screenshot(path=f'{out}/share-{w}-search.png')
        pg.click('.guest-card h3 a')
        pg.wait_for_selector('.guest-detail h1')
        pg.screenshot(path=f'{out}/share-{w}-item.png')
        go(pg, f"{info['path']}/items/{info['outside']}")
        pg.wait_for_selector('[role=alert]')
        report[f'outside-{w}'] = pg.inner_text('[role=alert] h2')
        sw = pg.evaluate('document.documentElement.scrollWidth')
        if sw > w: errors.append(f'{w}px: 가로 넘침 {sw}px')
        ctx.close()
    b.close()
print(json.dumps(report, ensure_ascii=False))
print('errors:', errors)
sys.exit(1 if errors else 0)
