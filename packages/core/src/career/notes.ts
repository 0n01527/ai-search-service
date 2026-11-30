/**
 * 대화 연습 메모: 연습하다 떠오른 생각을 적어 둔다. 연습 기록(질문·답)은 저장하지 않지만 메모는 남긴다.
 * 사용자마다 설정 저장소 한 칸(`practice_notes:<userId>`)에 JSON으로. 표를 새로 만들 만큼 크지 않다 (최대 200개 × 1000자).
 */
import type { User } from '../domain/types';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import type { CareerDeps } from './usecases';

export const PRACTICE_NOTES = { max: 200, maxText: 1000, maxContext: 120 } as const;
export type PracticeMode = 'drill' | 'mock';
export interface PracticeNote { id: string; text: string; mode: PracticeMode; context: string | null; createdAt: number }

type NoteDeps = Pick<CareerDeps, 'settings' | 'clock' | 'ids'>;
export const practiceNotesKey = (userId: string) => `practice_notes:${userId}`;

async function read(d: Pick<NoteDeps, 'settings'>, user: User): Promise<PracticeNote[]> {
  const raw = await d.settings.get(practiceNotesKey(user.id));
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((n): n is PracticeNote => !!n && typeof n === 'object' && typeof n.id === 'string' && typeof n.text === 'string') : [];
  } catch { return []; }
}
const write = (d: Pick<NoteDeps, 'settings'>, user: User, notes: PracticeNote[]) => d.settings.set(practiceNotesKey(user.id), JSON.stringify(notes));

/** 최신순 */
export async function listPracticeNotes(d: Pick<NoteDeps, 'settings'>, user: User): Promise<PracticeNote[]> {
  return read(d, user);
}

export async function addPracticeNote(d: NoteDeps, user: User, a: { text: string; mode: PracticeMode; context?: string | null }): Promise<Result<PracticeNote>> {
  const text = a.text.trim().slice(0, PRACTICE_NOTES.maxText);
  if (!text) return err('empty_note');
  const context = a.context?.trim().slice(0, PRACTICE_NOTES.maxContext) || null;
  const note: PracticeNote = { id: d.ids.next(), text, mode: a.mode === 'mock' ? 'mock' : 'drill', context, createdAt: d.clock.now() };
  await write(d, user, [note, ...(await read(d, user))].slice(0, PRACTICE_NOTES.max));
  return ok(note);
}

export async function deletePracticeNote(d: Pick<NoteDeps, 'settings'>, user: User, id: string): Promise<Result<true>> {
  const notes = await read(d, user);
  const rest = notes.filter((n) => n.id !== id);
  if (rest.length === notes.length) return err('not_found');
  await write(d, user, rest);
  return ok(true);
}
