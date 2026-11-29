import { parseJson3, parseTimedTextXml, pickTrack, youtubeFetcher } from '../src/video';

const ID = 'dQw4w9WgXcQ';
type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;
function fake(routes: Record<string, Route>): { fetch: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      for (const [k, r] of Object.entries(routes)) if (url.includes(k)) return r(url, init);
      return new Response('nope', { status: 404 });
    }) as typeof fetch,
  };
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const PLAYER = {
  videoDetails: { title: 'UDP 소켓 강의', author: '호서대 네트워크', shortDescription: '7주차: UDP 소켓과 데이터 경계', lengthSeconds: '754' },
  captions: { playerCaptionsTracklistRenderer: { captionTracks: [
    { baseUrl: 'https://www.youtube.com/api/timedtext?v=x&lang=en&kind=asr', languageCode: 'en', kind: 'asr' },
    { baseUrl: 'https://www.youtube.com/api/timedtext?v=x&lang=ko', languageCode: 'ko' },
  ] } },
};

describe('유튜브 어댑터 (Day 55)', () => {
  it('자막 트랙 고르기: 원하는 언어의 사람 자막 → 자동 자막 → 아무거나', () => {
    const t = (languageCode: string, kind?: string) => ({ baseUrl: `u-${languageCode}-${kind ?? 'h'}`, languageCode, kind });
    expect(pickTrack([t('en', 'asr'), t('ko')], ['ko', 'en'])!.baseUrl).toBe('u-ko-h');
    expect(pickTrack([t('ko', 'asr'), t('en')], ['ko', 'en'])!.baseUrl).toBe('u-en-h');
    expect(pickTrack([t('ko-KR', 'asr')], ['ko'])!.baseUrl).toBe('u-ko-KR-asr');
    expect(pickTrack([t('ja', 'asr')], ['ko'])!.baseUrl).toBe('u-ja-asr');
    expect(pickTrack([], ['ko'])).toBeNull();
  });
  it('json3와 XML 자막을 읽는다', () => {
    expect(parseJson3(JSON.stringify({ events: [{ tStartMs: 0 }, { tStartMs: 1500, segs: [{ utf8: 'UDP는 ' }, { utf8: '경계가\n있다' }] }] }))).toEqual([{ startMs: 1500, text: 'UDP는 경계가 있다' }]);
    expect(parseTimedTextXml('<transcript><text start="192.4" dur="2">TCP &amp;amp; UDP</text></transcript>')).toEqual([{ startMs: 192400, text: 'TCP &amp; UDP' }]);
    expect(parseTimedTextXml('<timedtext><body><p t="3000" d="1000"><s>안녕</s></p></body></timedtext>')).toEqual([{ startMs: 3000, text: '안녕' }]);
  });
  it('oEmbed 제목 + 플레이어 설명 + 한국어 자막', async () => {
    const f = fake({
      '/oembed': () => json({ title: 'UDP 소켓 강의 (oEmbed)', author_name: '호서대 네트워크' }),
      '/youtubei/v1/player': () => json(PLAYER),
      'timedtext': (u) => (u.includes('lang=ko') && u.includes('fmt=json3') ? json({ events: [{ tStartMs: 192000, segs: [{ utf8: '데이터그램은 경계가 있습니다' }] }] }) : new Response('', { status: 200 })),
    });
    const r = await youtubeFetcher(f.fetch).youtube(ID, ['ko', 'en']);
    expect(r).toEqual({ title: 'UDP 소켓 강의 (oEmbed)', author: '호서대 네트워크', description: '7주차: UDP 소켓과 데이터 경계', lengthSec: 754, captions: [{ startMs: 192000, text: '데이터그램은 경계가 있습니다' }], captionLang: 'ko' });
  });
  it('자막이 비어 오거나(PoToken) 플레이어가 막혀도 제목은 남긴다. oEmbed도 안 되면 오류', async () => {
    const empty = fake({ '/oembed': () => json({ title: '제목만', author_name: 'c' }), '/youtubei/v1/player': () => json(PLAYER), 'timedtext': () => new Response('', { status: 200 }) });
    expect(await youtubeFetcher(empty.fetch).youtube(ID, ['ko'])).toMatchObject({ title: '제목만', captions: null, description: '7주차: UDP 소켓과 데이터 경계' });
    const blocked = fake({ '/oembed': () => json({ title: '제목만', author_name: 'c' }), '/youtubei/v1/player': () => new Response('bot', { status: 429 }) });
    expect(await youtubeFetcher(blocked.fetch).youtube(ID, ['ko'])).toMatchObject({ title: '제목만', captions: null, description: '' });
    const gone = fake({ '/oembed': () => new Response('Not Found', { status: 404 }) });
    await expect(youtubeFetcher(gone.fetch).youtube(ID, ['ko'])).rejects.toThrow('oembed:404');
  });
  it('자막 주소가 유튜브 밖이면 받지 않는다', async () => {
    const evil = { ...PLAYER, captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: 'http://169.254.169.254/latest', languageCode: 'ko' }] } } };
    const f = fake({ '/oembed': () => json({ title: 't', author_name: 'a' }), '/youtubei/v1/player': () => json(evil) });
    expect((await youtubeFetcher(f.fetch).youtube(ID, ['ko'])).captions).toBeNull();
    expect(f.calls.some((c) => c.includes('169.254'))).toBe(false);
  });
});
