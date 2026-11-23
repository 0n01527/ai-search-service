import { chatBlocks, kakaoResult, looksLikeKakao, parseKakao, textExtractor } from '@dmi/extractors';

const ANDROID = `네트워크 스터디 님과 카카오톡 대화
저장한 날짜 : 2026-11-21 09:12:03

2026년 11월 20일 금요일
2026년 11월 20일 오후 3:05, 민아 : 소켓 과제 마감이 언제였죠?
2026년 11월 20일 오후 3:06, 도윤 : 금요일 자정이요
UDP 부분은 다음 주에 같이 봐요
2026년 11월 20일 오후 3:07, 민아님이 들어왔습니다.
2026년 11월 20일 오후 11:40, 준 : 사진
2026년 11월 21일 오전 12:15, 준 : 늦게 봤어요. 저도 같이 할게요
`;
const IOS = `Talk_2026.11.20 15:05-1.txt
저장한 날짜 : 2026. 11. 21. 오전 9:12

2026. 11. 20. 오후 3:05, 민아 : 과제 범위 3장부터
2026. 11. 20. 오후 12:30, 도윤 : 점심 먹고 봐요
`;
const PC = `네트워크 스터디 님과 카카오톡 대화
저장한 날짜 : 2026-11-21 09:12:03

--------------- 2026년 11월 20일 금요일 ---------------
[민아] [오후 3:05] 소켓 경계 정리 공유해요
[도윤] [오후 3:06] 고마워요!
--------------- 2026년 11월 21일 토요일 ---------------
[준] [오전 9:01] 확인했어요
`;
const EN = `KakaoTalk Chats with Study Group
Date Saved : Nov 21, 2026 at 9:12 AM

Friday, November 20, 2026
Nov 20, 2026, 3:05 PM, Mina : When is the socket assignment due?
November 20, 2026 at 3:06 PM, Doyun : Friday midnight
[Jun] [12:15 AM] ignored without a day line? no
`;

describe('카카오톡 대화 내보내기 (FR-04)', () => {
  it('안드로이드: 날짜·시각·보낸 사람·여러 줄 메시지, 들어옴·사진 같은 시스템 줄은 뺀다', () => {
    const c = parseKakao(ANDROID)!;
    expect(c.title).toBe('네트워크 스터디');
    expect(c.participants).toEqual(['민아', '도윤', '준']);
    expect(c.messages).toEqual([
      { at: '2026-11-20 15:05', sender: '민아', text: '소켓 과제 마감이 언제였죠?' },
      { at: '2026-11-20 15:06', sender: '도윤', text: '금요일 자정이요\nUDP 부분은 다음 주에 같이 봐요' },
      { at: '2026-11-21 00:15', sender: '준', text: '늦게 봤어요. 저도 같이 할게요' },
    ]);
  });
  it('아이폰·PC·영어 내보내기도 같은 모양으로 (오후 12시·오전 12시 처리 포함)', () => {
    expect(parseKakao(IOS)!.messages.map((m) => [m.at, m.sender])).toEqual([['2026-11-20 15:05', '민아'], ['2026-11-20 12:30', '도윤']]);
    expect(parseKakao(PC)!.messages.map((m) => [m.at, m.sender, m.text])).toEqual([
      ['2026-11-20 15:05', '민아', '소켓 경계 정리 공유해요'], ['2026-11-20 15:06', '도윤', '고마워요!'], ['2026-11-21 09:01', '준', '확인했어요'],
    ]);
    const en = parseKakao(EN)!;
    expect(en.title).toBe('Study Group');
    expect(en.messages.slice(0, 2).map((m) => [m.at, m.sender])).toEqual([['2026-11-20 15:05', 'Mina'], ['2026-11-20 15:06', 'Doyun']]);
  });
  it('대화 묶음: 같은 날 30분 안의 말은 한 조각, 위치에 "언제·누가"', () => {
    const b = chatBlocks(parseKakao(ANDROID)!);
    expect(b).toEqual([
      { text: '민아: 소켓 과제 마감이 언제였죠?\n도윤: 금요일 자정이요\nUDP 부분은 다음 주에 같이 봐요', locator: { time: '2026-11-20 15:05', section: '민아, 도윤' } },
      { text: '준: 늦게 봤어요. 저도 같이 할게요', locator: { time: '2026-11-21 00:15', section: '준' } },
    ]);
  });
  it('텍스트 추출기가 카톡 .txt를 알아보고 chat 종류·제목·날짜를 낸다. 카톡이 아니면 그대로', async () => {
    const r = await textExtractor.extract(new TextEncoder().encode(ANDROID), 'KakaoTalk_20261121.txt');
    expect(r).toMatchObject({ kind: 'chat', title: '네트워크 스터디 카카오톡 대화', docDate: '2026-11-21' });
    expect(r.blocks[0]!.text).toContain('민아, 도윤, 준');
    const plain = await textExtractor.extract(new TextEncoder().encode('그냥 메모\n\n둘째 문단'), 'memo.txt');
    expect(plain.kind).toBeUndefined();
    expect(looksLikeKakao('그냥 메모')).toBe(false);
    expect(kakaoResult('네트워크 님과 카카오톡 대화\n아무 말도 없음')).toBeNull();
  });
});
