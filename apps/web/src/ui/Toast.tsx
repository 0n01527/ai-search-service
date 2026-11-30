import { createContext, useCallback, useContext, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Mascot } from './Mascot';
import type { Mood } from './Mascot';

/** 알림 한 줄. 두 번째 인자로 도큐리 표정을 붙일 수 있다 (오류면 'error', 끝났으면 'done') */
type Show = (text: string, mood?: Mood) => void;
const Ctx = createContext<Show>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [text, setText] = useState('');
  const [mood, setMood] = useState<Mood | undefined>(undefined);
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback<Show>((t, m) => {
    setText(t);
    setMood(m);
    setOn(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOn(false), 2600);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div className={`toast${on ? ' on' : ''}${mood ? ' has-dk' : ''}`} role="status" aria-live="polite">
        {mood && on && <Mascot mood={mood} size={36} />}
        {text}
      </div>
    </Ctx.Provider>
  );
}
