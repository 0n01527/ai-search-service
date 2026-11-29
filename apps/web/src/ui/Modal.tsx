import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useIntl } from 'react-intl';

/** 공통 모달: Esc·바깥 누르면 닫히고, 열리면 첫 입력에 포커스, 닫히면 원래 자리로 */
export function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const intl = useIntl();
  // onClose가 렌더마다 새 함수여도 효과가 다시 돌지 않게 (다시 돌면 입력 중에 포커스를 빼앗는다)
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    // 닫기(×)보다 내용의 첫 입력칸에: 바로 적을 수 있게
    const body = ref.current?.querySelector<HTMLElement>('.modal-body input,.modal-body select,.modal-body textarea,.modal-body button');
    (body ?? ref.current?.querySelector<HTMLElement>('button'))?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="modal-bg on" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>{title}</h2>
          <button className="btn ghost" onClick={onClose} aria-label={intl.formatMessage({ id: 'common.close' })}>×</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
