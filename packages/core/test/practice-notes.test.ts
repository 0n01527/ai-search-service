/** 대화 연습 메모: 연습하다 떠오른 생각을 적어 두고, 다시 와도 남아 있다 (설정 저장소에 사용자별 한 칸) */
import { addPracticeNote, asUserId, deletePracticeNote, listPracticeNotes, PRACTICE_NOTES } from '@dmi/core';
import type { CareerDeps } from '@dmi/core';
import { aUser, fixedClock, hashEmbedder, sequentialIds } from '@dmi/core/testing';
import { memoryCareer, memoryChunks, memoryItems, memoryJobs, memorySettings, memoryUsage } from '@dmi/adapters-local';

const me = aUser({ id: asUserId('me'), role: 'owner', locale: 'ko' });
const other = aUser({ id: asUserId('you'), role: 'member', locale: 'ko' });
const deps = (): CareerDeps => ({ career: memoryCareer(), items: memoryItems(), chunks: memoryChunks(), jobs: memoryJobs(), embedder: hashEmbedder(64), clock: fixedClock(), ids: sequentialIds('n'), settings: memorySettings(), usage: memoryUsage() });

describe('대화 연습 메모', () => {
  it('적은 메모가 최신순으로 남고, 어디서 떠올렸는지도 같이 남는다', async () => {
    const d = deps();
    await addPracticeNote(d, me, { text: '  인덱스 고른 이유를 숫자로 말하기  ', mode: 'drill', context: '2단계 · 왜 그 방법을 골랐나요?' });
    await addPracticeNote(d, me, { text: '역질문: 온보딩 기간', mode: 'mock', context: '역질문' });
    const list = await listPracticeNotes(d, me);
    expect(list.map((n) => n.text)).toEqual(['역질문: 온보딩 기간', '인덱스 고른 이유를 숫자로 말하기']);
    expect(list[1]).toMatchObject({ mode: 'drill', context: '2단계 · 왜 그 방법을 골랐나요?' });
    expect(typeof list[0]!.id).toBe('string');
  });
  it('빈 메모는 남기지 않고, 너무 긴 글과 맥락은 자른다', async () => {
    const d = deps();
    expect((await addPracticeNote(d, me, { text: '   ', mode: 'drill' })).ok).toBe(false);
    const r = await addPracticeNote(d, me, { text: '가'.repeat(PRACTICE_NOTES.maxText + 50), mode: 'drill', context: '나'.repeat(500) });
    expect(r.ok && r.value.text.length).toBe(PRACTICE_NOTES.maxText);
    expect(r.ok && r.value.context!.length).toBe(PRACTICE_NOTES.maxContext);
  });
  it('개수가 넘치면 가장 오래된 것부터 밀려난다', async () => {
    const d = deps();
    for (let i = 0; i < PRACTICE_NOTES.max + 2; i++) await addPracticeNote(d, me, { text: `메모 ${i}`, mode: 'drill' });
    const list = await listPracticeNotes(d, me);
    expect(list).toHaveLength(PRACTICE_NOTES.max);
    expect(list.at(-1)!.text).toBe('메모 2');
  });
  it('지우기: 내 메모만, 없는 메모는 not_found', async () => {
    const d = deps();
    const a = await addPracticeNote(d, me, { text: '지울 메모', mode: 'drill' });
    await addPracticeNote(d, other, { text: '남의 메모', mode: 'drill' });
    if (!a.ok) throw new Error('add');
    expect((await deletePracticeNote(d, other, a.value.id)).ok).toBe(false);
    expect((await deletePracticeNote(d, me, a.value.id)).ok).toBe(true);
    expect(await listPracticeNotes(d, me)).toEqual([]);
    expect((await listPracticeNotes(d, other)).map((n) => n.text)).toEqual(['남의 메모']);
  });
  it('저장된 값이 깨져 있어도 화면이 죽지 않고 빈 목록', async () => {
    const d = deps();
    await d.settings.set('practice_notes:me', '{not json');
    expect(await listPracticeNotes(d, me)).toEqual([]);
  });
});
