"""시연 자료 넣기 — 내 계정으로 로그인해서, 사람이 하듯 화면에 파일을 넣는다.
취업 준비: 가상의 회사 공고 3개는 공고 화면에서, 가상의 경험 5개는 경험 화면에서 넣어 용도가 바로 정해지게 한다.
파일 글자 뽑기(PDF·DOCX·HWPX·카톡·메일)는 브라우저에서 하므로(P3) HTTP만으로는 못 넣고 Playwright로 화면을 쓴다.
사진은 넣지 않는다. 개인 자료도 넣지 않는다 (모두 저장소 안의 예시 파일).

쓰는 법:
  python3 scripts/demo/seed.py http://127.0.0.1:8787 <이메일> <비밀번호> [--links]
  --links  링크 두 개(위키백과 TCP·UDP)도 넣는다. 서버가 그 사이트에 닿을 수 있어야 한다
정리는 서버 안의 작업 루프가 한다 (몇 초마다). Claude 토큰이 있으면 그 뒤 Claude가 다듬는다.
같은 회원에 두 번 돌리면 같은 파일은 "이미 있어요"로 건너뛴다 (중복 저장 막기, FR-03).
"""
import os, sys, time
from playwright.sync_api import sync_playwright

args = [a for a in sys.argv[1:] if not a.startswith('--')]
flags = {a for a in sys.argv[1:] if a.startswith('--')}
if len(args) != 3:
    print(__doc__); sys.exit(2)
base, email, password = args[0].rstrip('/'), args[1], args[2]
root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
fx = os.path.join(root, 'packages/extractors/test/fixtures')
data = os.path.join(root, 'scripts/demo/data')
H = {'x-dmi-csrf': '1'}

FILES = [
    f'{fx}/socket-lecture.pdf',      # 소켓 강의 PDF
    f'{fx}/lecture-20p.pdf',         # 20쪽 강의 PDF
    f'{fx}/meeting.docx',            # 회의록
    f'{fx}/presentation.pptx',       # 발표 자료
    f'{fx}/budget.xlsx',             # 예산 표
    f'{fx}/os-assignment.hwpx',      # 한글 과제
    f'{data}/KakaoTalk_팀프로젝트_네트워크.txt',  # 카톡 대화 (가상의 팀원)
    f'{data}/11주차-과제-안내.eml',   # 과제 안내 메일 (가상의 조교)
    f'{data}/스터디-메모-TCP-UDP.md',  # 시험 대비 메모
]
career = os.path.join(data, 'career')
POSTINGS = sorted(os.path.join(career, f) for f in os.listdir(career) if f.startswith('공고'))
EXPERIENCES = sorted(os.path.join(career, f) for f in os.listdir(career) if f.startswith('경험'))
# 경험 카드로 만들지 않은 메모: 홈의 "오늘 할 일"이 카드로 만들라고 추천하는 재료
NOTES = sorted(os.path.join(career, f) for f in os.listdir(career) if f.startswith('메모'))
IMAGE_EXT = ('.png', '.jpg', '.jpeg', '.gif', '.webp', '.heic', '.bmp')
assert not any(f.lower().endswith(IMAGE_EXT) for f in FILES + POSTINGS + EXPERIENCES + NOTES), '시연 자료에 사진은 넣지 않는다'

def items(req):
    return req.get(f'{base}/api/items?limit=100').json()['items']

def uploaded(pg, n, timeout=240000):
    """화면의 올림 작업 n개가 모두 서버에 닿을(읽기·글자 뽑기가 끝날) 때까지. 그 뒤 정리는 서버(Cron) 몫"""
    pg.wait_for_function(
        "(n) => { const r = [...document.querySelectorAll('.item-row[data-stage]')]; return r.length >= n && r.every((e) => !['waiting', 'read', 'ocr'].includes(e.dataset.stage)); }",
        arg=n, polling=1000, timeout=timeout)
    bad = pg.locator('.item-row[data-stage=error]')
    for i in range(bad.count()):
        print('  올리지 못함:', bad.nth(i).inner_text().replace('\n', ' ')[:120])

def wait_ready(pg, n, timeout):
    t0 = time.time()
    while time.time() - t0 < timeout:
        got = items(pg.request)
        busy = [i['fileName'] for i in got if i['status'] != 'ready']
        print(f'  {len(got) - len(busy)}/{max(n, len(got))} 정리됨' + (f' (기다리는 중: {", ".join(busy[:3])}…)' if busy else ''), flush=True)
        if len(got) >= n and not busy:
            return got
        pg.wait_for_timeout(3000)
    raise SystemExit('정리가 늦어요. 설정 → 대기열을 보세요 (docs/operations.md 문제 해결)')

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 860}, locale='ko-KR')
    pg = ctx.new_page()
    r = pg.request.post(f'{base}/api/auth/login', headers=H, data={'email': email, 'password': password})
    if not r.ok:
        raise SystemExit(f'로그인 실패 ({r.status}). 시연 회원을 먼저 만드세요 (초대 코드 → 가입)')
    pg.goto(f'{base}/')
    pg.wait_for_selector('[data-testid=file-input]', state='attached')
    print(f'파일 {len(FILES)}개를 올립니다')
    pg.set_input_files('[data-testid=file-input]', FILES)
    # 화면의 작업 줄이 모두 끝날(올림 완료, 정리는 서버 몫) 때까지
    uploaded(pg, len(FILES))
    if '--links' in flags:
        links = [l.strip() for l in open(f'{data}/links.txt', encoding='utf-8') if l.strip()]
        pg.get_by_role('button', name='붙여넣기').first.click()
        pg.fill('#pasteText', '\n'.join(links))
        pg.click('.modal .btn.primary')
        uploaded(pg, len(FILES) + len(links))
    # 이미 있던 파일은 건너뛰므로(중복 저장 막기) 기다릴 개수는 서버에 실제로 닿은 수
    for path, testid, files in [('/postings', 'posting-file', POSTINGS), ('/experiences', 'experience-file', EXPERIENCES)]:
        before = len(items(pg.request))
        pg.goto(f'{base}{path}')
        pg.wait_for_selector(f'[data-testid={testid}]', state='attached')
        print(f'{path}: {len(files)}개를 올립니다')
        pg.set_input_files(f'[data-testid={testid}]', files)
        t0 = time.time()
        while len(items(pg.request)) < before + len(files) and time.time() - t0 < 120:
            pg.wait_for_timeout(1000)
    # 메모는 홈에 넣고 용도를 "기타"로: 카드로 만들지 않은 자료라 "오늘 할 일"이 카드로 만들라고 추천한다
    if NOTES:
        before = len(items(pg.request))
        pg.goto(f'{base}/')
        pg.wait_for_selector('[data-testid=file-input]', state='attached')
        pg.set_input_files('[data-testid=file-input]', NOTES)
        t0 = time.time()
        while len(items(pg.request)) < before + len(NOTES) and time.time() - t0 < 120:
            pg.wait_for_timeout(1000)
        for it in items(pg.request):
            if it['fileName'].startswith('메모'):
                pg.request.put(f"{base}/api/career/docs/{it['id']}/purpose", headers=H, data={'purpose': 'other'})
    got = wait_ready(pg, len(items(pg.request)), 600)
    # 취업 준비 해석(규칙)은 작업 루프가 바로 한다
    t0 = time.time()
    while time.time() - t0 < 120:
        ps = pg.request.get(f'{base}/api/career/postings').json()['postings']
        xs = pg.request.get(f'{base}/api/career/experiences').json()['experiences']
        if len(ps) >= len(POSTINGS) and len(xs) >= len(EXPERIENCES):
            break
        pg.wait_for_timeout(2000)
    print(f'\n공고 {len(ps)}개: ' + ', '.join(f"{p['posting']['company']} {p['posting']['role']} (준비도 {round(p['readiness']['score'] * 100)}%)" for p in ps))
    print(f'경험 카드 {len(xs)}장: ' + ', '.join(x['title'] for x in xs))
    print(f'\n시연 자료 {len(got)}개 준비됨:')
    for i in got:
        print(f"  - {i['title'] or i['fileName']}  [{i.get('kind', '')}]")
    print('\n볼 것: 공고 → 호서테크 갭 분석, 면접 준비 / 역량 지도에서 공고 고르기 / 검색 "협업 경험"')
    b.close()
