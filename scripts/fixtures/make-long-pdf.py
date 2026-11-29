"""NFR-02 측정용 20쪽 한국어 PDF (직접 쓴 예시 글). 쪽마다 제목과 문단 몇 개, 사이사이 표."""
import os, sys
from playwright.sync_api import sync_playwright

out = sys.argv[1] if len(sys.argv) > 1 else 'packages/extractors/test/fixtures'
os.makedirs(out, exist_ok=True)
topics = ['소켓 주소 구조체', 'TCP 연결 설정', 'UDP 데이터그램', '바이트 순서 변환', 'select와 다중화', 'poll과 epoll', '논블로킹 소켓', '시그널 처리',
          '프로세스와 fork', '스레드와 동기화', '파이프와 FIFO', '메시지 큐', '공유 메모리', '세마포어', '브로드캐스트', '멀티캐스트',
          '소켓 옵션', '타임아웃 처리', '오류 처리 습관', '기말 정리']
pages = []
for i, t in enumerate(topics, 1):
    body = ''.join(f'<p>{t}에 관한 설명 {k}. 서버와 클라이언트가 주고받는 순서를 단계별로 적고, 자주 하는 실수와 확인 방법을 함께 정리한다. 실습 코드는 C로 작성하고 우분투에서 컴파일한다.</p>' for k in range(1, 7))
    table = '<table><tr><th>함수</th><th>하는 일</th></tr><tr><td>socket</td><td>소켓을 만든다</td></tr><tr><td>bind</td><td>주소를 붙인다</td></tr></table>' if i % 4 == 0 else ''
    pages.append(f'<section class=pb><h1>{i}. {t}</h1>{body}{table}</section>')
html = f"""<html lang=ko><head><meta charset=utf-8><title>네트워크 프로그래밍 강의 노트</title>
<style>body{{font-family:'Noto Sans CJK KR',sans-serif;margin:40px}}h1{{font-size:24px}}p{{font-size:13px;line-height:1.6}}.pb{{page-break-after:always}}
table{{border-collapse:collapse}}td,th{{border:1px solid #333;padding:4px 10px}}</style></head><body>{''.join(pages)}</body></html>"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); pg.set_content(html)
    pg.pdf(path=f'{out}/lecture-20p.pdf', format='A4')
    b.close()
print('ok')
