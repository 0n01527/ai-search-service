import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeWords, emlExtractor, htmlToText, parseEml } from '@dmi/extractors';

const fx = (n: string) => readFileSync(resolve(process.cwd(), 'packages/extractors/test/fixtures/mail', n));
const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

describe('이메일 .eml (FR-04)', () => {
  it('UTF-8 여러 부분: 쪼개진 인코딩 제목, 글 부분을 먼저, 한글 첨부 이름(RFC 2231)', () => {
    const m = parseEml(latin1(fx('utf8-multipart.eml')));
    expect(m.subject).toBe('네트워크 프로그래밍 7주차 과제 안내');
    expect(m.from).toBe('임헌국 교수님 <prof@hoseo.ac.kr>');
    expect(m.to).toBe('students@hoseo.ac.kr');
    expect(m.date).toBe('2026-11-20T06:05:00.000Z');
    expect(m.body).toContain('7주차 과제는 UDP 소켓 에코 서버입니다.');
    expect(m.body).not.toContain('<p>');
    expect(m.attachments).toEqual(['7주차_과제.pdf']);
  });
  it('EUC-KR base64 본문과 인코딩된 보낸 사람', () => {
    const m = parseEml(latin1(fx('euckr-base64.eml')));
    expect([m.subject, m.from]).toEqual(['스터디 회의록', '민아 <mina@ex.com>']);
    expect(m.body).toBe('회의록: 다음 주 화요일 3시에 스터디 합니다.');
  });
  it('HTML만 있는 quoted-printable: 스크립트를 빼고 글만', () => {
    const m = parseEml(latin1(fx('html-qp.eml')));
    expect(m.body).toBe('Hello team,\n\nThe socket demo is on Friday — bring laptops.');
    expect(htmlToText('<p>a</p><style>x{}</style><p>b &amp; c</p>')).toBe('a\n\nb & c');
    expect(decodeWords('=?UTF-8?Q?caf=C3=A9_au_lait?= ok')).toBe('café au lait ok');
  });
  it('추출기: mail 종류·제목·날짜, 머리 블록(누가 보냈나)·본문·첨부 목록', async () => {
    const r = await emlExtractor.extract(new Uint8Array(fx('utf8-multipart.eml')), '과제.eml');
    expect(r).toMatchObject({ kind: 'mail', title: '네트워크 프로그래밍 7주차 과제 안내', docDate: '2026-11-20' });
    expect(r.blocks[0]).toEqual({ text: expect.stringContaining('보낸 사람: 임헌국 교수님 <prof@hoseo.ac.kr>'), locator: { section: '임헌국 교수님' } });
    expect(r.blocks.at(-1)).toEqual({ text: '첨부: 7주차_과제.pdf', locator: { section: 'attachments' } });
    expect(emlExtractor.accepts('a.eml', '')).toBe(true);
    expect(emlExtractor.accepts('a.txt', 'text/plain')).toBe(false);
  });
});
