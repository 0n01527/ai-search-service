import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ExtractorRegistry, colIndex, csvExtractor, excelDate, parseDelimited, pptxExtractor, sniffDelimiter, xlsxExtractor, docxExtractor, hwpExtractor, pdfExtractor, textExtractor, decode, elements, toMarkdown, markdownBlocks } from '@dmi/extractors';
import type { HwpLib, PdfLib } from '@dmi/extractors';
import { chunkBlocks } from '@dmi/core';

const fx = (n: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url))));
const pdf = pdfExtractor(async () => (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfLib);
const hwp = hwpExtractor(async () => (await import('@ssabrojs/hwpxjs')) as unknown as HwpLib);
const reg = new ExtractorRegistry([textExtractor, docxExtractor, pdf, hwp]);

describe('PDF 추출 (pdf.js)', () => {
  it('쪽 번호·제목·본문이 기대값과 맞다', async () => {
    const r = await reg.extract(fx('socket-lecture.pdf'), 'socket-lecture.pdf', 'application/pdf');
    expect(r.title).toBe('네트워크 프로그래밍 7주차');
    const p1 = r.blocks.filter((b) => b.locator.page === 1).map((b) => b.text);
    expect(p1[0]).toBe('# UDP 소켓 프로그래밍');
    expect(p1.join(' ')).toContain('recvfrom도 세 번 호출해야 한다');
    expect(r.blocks.find((b) => b.text.includes('파일 디스크립터'))?.locator.page).toBe(2);
    expect(r.emptyPages).toEqual([]);
  });
  it('표는 Markdown 표로', async () => {
    const r = await reg.extract(fx('socket-lecture.pdf'), 'x.pdf', 'application/pdf');
    const table = r.blocks.find((b) => b.text.startsWith('|'));
    expect(table?.locator.page).toBe(3);
    expect(table?.text.split('\n')[0]).toMatch(/구분 \| TCP \| UDP/u);
    expect(table?.text).toContain('경계 | 없음 | 있음');
  });
  it('글자 없는 쪽은 OCR 대상으로 알려준다', async () => {
    const r = await reg.extract(fx('scanned.pdf'), 'scanned.pdf', 'application/pdf');
    expect(r.blocks).toEqual([]);
    expect(r.emptyPages).toEqual([1]);
  });
  it('조각으로 나눠도 쪽 위치가 남는다', async () => {
    const r = await reg.extract(fx('socket-lecture.pdf'), 'x.pdf', 'application/pdf');
    expect(new Set(chunkBlocks(r.blocks).map((c) => c.locator.page))).toEqual(new Set([1, 2, 3]));
  });
});

describe('DOCX 추출', () => {
  it('제목·구역·목록·표를 Markdown으로', async () => {
    const r = await reg.extract(fx('meeting.docx'), 'meeting.docx', '');
    expect(r.title).toBe('소프트웨어공학 회의록');
    const texts = r.blocks.map((b) => b.text);
    expect(texts[0]).toBe('# 소프트웨어공학 회의록');
    expect(texts).toContain('## 결정한 것');
    expect(texts).toContain('- 스터디 매칭 알고리즘은 시간표 겹침을 우선으로 한다.');
    expect(texts.find((t) => t.startsWith('| 담당'))).toBe('| 담당 | 할 일 |\n| --- | --- |\n| 도윤 | 화면 설계 |\n| 설빈 | DB 설계 |');
    expect(r.blocks.find((b) => b.text.includes('화요일'))?.locator.section).toBe('다음 회의');
  });
  it('깨진 파일은 "추출 대기"로', async () => {
    const r = await reg.extract(new Uint8Array([1, 2, 3]), 'broken.docx', '');
    expect(r.needsExtraction).toBe(true);
  });
});

describe('TXT·MD', () => {
  it('Markdown 제목은 구역이 된다', async () => {
    const r = await reg.extract(new TextEncoder().encode('# 소켓\n\n본문 하나\n\n## UDP\n\n경계가 있다'), 'a.md', '');
    expect(r.title).toBe('소켓');
    expect(r.blocks.at(-1)).toEqual({ text: '경계가 있다', locator: { section: 'UDP' } });
  });
  it('EUC-KR·UTF-16·BOM도 읽는다', () => {
    expect(decode(new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb]))).toBe('한글');
    expect(decode(new Uint8Array([0xff, 0xfe, 0x5c, 0xd5]))).toBe('한');
    expect(decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]))).toBe('A');
  });
  it('모르는 형식은 "추출 대기"', async () => {
    expect((await reg.extract(new Uint8Array(), 'a.xyz', 'application/x-y')).needsExtraction).toBe(true);
  });
});

describe('XML 도구', () => {
  it('중첩된 같은 이름 요소를 건너뛴다', () => {
    expect(elements('<a><b><a>x</a></b></a><a/>', 'a')).toEqual(['<a><b><a>x</a></b></a>', '<a/>']);
  });
  it('Markdown 합치기는 쪽 표시를 남긴다', () => {
    expect(toMarkdown([{ text: 'a', locator: { page: 1 } }, { text: 'b', locator: { page: 2 } }])).toBe('<!-- p.1 -->\n\na\n\n<!-- p.2 -->\n\nb');
  });
});

describe('한글 문서 (HWPX·HWP)', () => {
  it('HWPX의 문단·표·제목을 구역 위치와 함께', async () => {
    const r = await reg.extract(fx('os-assignment.hwpx'), 'os-assignment.hwpx', '');
    expect(r.title).toBe('운영체제 과제 안내');
    const texts = r.blocks.map((b) => b.text);
    expect(texts[0]).toBe('# 운영체제 과제 안내');
    expect(texts).toContain('## 제출 방법');
    expect(texts.find((t) => t.startsWith('|'))).toBe('| 항목 | 배점 |\n| --- | --- |\n| 스케줄러 구현 | 50 |\n| 보고서 | 30 |');
    const q = r.blocks.find((b) => b.text.includes('교착 상태'));
    expect(q?.locator.section).toBe('평가 기준');
    expect(typeof q?.locator.offset).toBe('number');
  });
  it('확장자가 .hwp여도 안이 ZIP(HWPX)이면 HWPX로 읽는다', async () => {
    const r = await reg.extract(fx('os-assignment.hwpx'), '이름만hwp.hwp', '');
    expect(r.title).toBe('운영체제 과제 안내');
  });
  it('깨진 HWP는 "추출 대기"로 (원본은 그대로 저장)', async () => {
    const r = await reg.extract(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3]), '깨짐.hwp', '');
    expect(r).toEqual({ blocks: [], needsExtraction: true });
  });
  it('굵은 문장(마침표로 끝남)은 제목으로 보지 않는다', () => {
    expect(markdownBlocks('**중요한 공지입니다.**\n\n본문').blocks[0]!.text).toBe('중요한 공지입니다.');
    expect(markdownBlocks('과제는 **11월 28일**까지').blocks[0]!.text).toBe('과제는 11월 28일까지');
  });
});

describe('추가 형식 PPTX·XLSX·CSV (FR-03)', () => {
  const office = new ExtractorRegistry([pptxExtractor, xlsxExtractor, csvExtractor, textExtractor]);
  it('PPTX: 슬라이드마다 제목·글머리·표·발표자 노트, 위치는 슬라이드 번호', async () => {
    const r = await office.extract(fx('presentation.pptx'), 'presentation.pptx', '');
    expect(r.title).toBe('소프트웨어공학 중간 발표');
    const s2 = r.blocks.filter((b) => b.locator.slide === 2).map((b) => b.text);
    expect(s2[0]).toBe('## 요구사항\n\n- 시간표가 겹치는 학생끼리 묶는다\n  - 같은 과목을 듣는 학생을 우선한다');
    expect(s2[1]).toBe('> 발표자 노트: 여기서 매칭 점수 공식을 설명한다');
    const s3 = r.blocks.find((b) => b.locator.slide === 3)!;
    expect(s3.text).toContain('| 주차 | 할 일 |');
    expect(s3.text).toContain('| 12주차 | 시연 |');
    expect(r.blocks.find((b) => b.locator.slide === 1)?.text).toContain('INFP + 오이 팀');
  });
  it('XLSX: 시트별 Markdown 표, 날짜는 날짜로, 25행씩 머리 행을 붙여 끊고, 숨긴 시트는 뺀다', async () => {
    const r = await office.extract(fx('budget.xlsx'), 'budget.xlsx', '');
    const spend = r.blocks.filter((b) => b.locator.sheet === '지출');
    expect(spend.map((b) => b.locator.row)).toEqual([2, 27, 52]);
    expect(spend[0]!.text.startsWith('## 지출\n\n| 날짜 | 항목 | 금액 |')).toBe(true);
    expect(spend[1]!.text.split('\n')[0]).toBe('| 날짜 | 항목 | 금액 |');
    expect(spend[0]!.text).toContain('| 2026-09-01 | 식비 1 | 5000 |');
    expect(r.blocks.find((b) => b.locator.sheet === '메모')?.text).toContain('한 달 식비 30만원');
    expect(r.blocks.some((b) => b.text.includes('보이면 안 됨'))).toBe(false);
  });
  it('CSV: EUC-KR·따옴표 안 쉼표와 줄바꿈', async () => {
    const r = await office.extract(fx('members-euckr.csv'), 'members-euckr.csv', 'text/csv');
    expect(r.title).toBe('members-euckr');
    expect(r.blocks).toHaveLength(1);
    expect(r.blocks[0]!.text).toContain('| 도윤 | 컴퓨터공학 | 쉼표, 포함 |');
    expect(r.blocks[0]!.text).toContain('| 민아 | 경영 | 줄바꿈 포함 |');
    expect(r.blocks[0]!.text).toContain('| 준 | 따옴표 "인용" | 끝 |');
    expect(r.blocks[0]!.locator).toEqual({ row: 2 });
  });
  it('구분자 알아보기와 엑셀 날짜·열 번호', () => {
    expect(sniffDelimiter('a\tb\tc\n1\t2\t3')).toBe('\t');
    expect(sniffDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(sniffDelimiter('a,b\n1,2')).toBe(',');
    expect(excelDate(45901)).toBe('2025-09-01');
    expect(colIndex('A')).toBe(0);
    expect(colIndex('AB')).toBe(27);
    expect(parseDelimited('a,"b\n""c""",d\r\n1,2,3', ',')).toEqual([['a', 'b\n"c"', 'd'], ['1', '2', '3']]);
  });
  it('조각으로 나눠도 슬라이드·시트 위치가 남는다', async () => {
    const p = await office.extract(fx('presentation.pptx'), 'p.pptx', '');
    expect(new Set(chunkBlocks(p.blocks).map((c) => c.locator.slide))).toEqual(new Set([1, 2, 3]));
    const x = await office.extract(fx('budget.xlsx'), 'b.xlsx', '');
    expect(chunkBlocks(x.blocks).every((c) => c.locator.sheet)).toBe(true);
  });
});
