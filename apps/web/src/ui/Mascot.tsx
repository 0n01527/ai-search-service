import { useIntl } from 'react-intl';
import idle from './mascot/dokuri-idle.webp';
import upload from './mascot/dokuri-upload.webp';
import done from './mascot/dokuri-done.webp';
import error from './mascot/dokuri-error.webp';
import './mascot.css';

export type Mood = 'idle' | 'upload' | 'done' | 'error';
const SRC: Record<Mood, string> = { idle, upload, done, error };

/**
 * 마스코트 도큐리(도큐먼트 + 도토리, 자료를 모으는 다람쥐): 평소(주황) · 올릴 때(자료를 안음) · 완료(민트) · 오류(빨강).
 * 그림은 꾸밈이라 화면 읽기 프로그램에는 숨긴다. 뜻은 언제나 옆의 글이 전한다 (say 말풍선이나 화면 문장).
 */
export function Mascot({ mood = 'idle', size = 96, say, live = false, className = '' }: { mood?: Mood; size?: number; say?: string; live?: boolean; className?: string }) {
  const intl = useIntl();
  return (
    <span className={`dokuri dk-${mood} ${className}`} data-mood={mood}>
      <img src={SRC[mood]} width={size} height={size} alt="" aria-hidden="true" draggable={false} title={intl.formatMessage({ id: 'dokuri.name' })} />
      {say && <span className="dk-say" aria-live={live ? 'polite' : undefined}>{say}</span>}
    </span>
  );
}
