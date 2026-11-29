import { useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { Modal } from '../../ui/Modal';
import { useIngest } from './IngestProvider';
import { isUrl } from './kinds';

/** 링크·글 붙여넣기 (FR-01) */
export function PasteModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const intl = useIntl();
  const q = useIngest();
  const [text, setText] = useState('');
  const submit = () => {
    const t = text.trim();
    if (!t) return;
    const lines = t.split('\n').map((l) => l.trim()).filter(Boolean);
    // 링크만 여러 줄이면 하나씩, 아니면 글 하나로
    if (lines.every(isUrl)) q.add(lines.map((url) => ({ type: 'url', url })));
    else q.add([{ type: 'text', text: t }]);
    setText('');
    onClose();
  };
  return (
    <Modal open={open} title={intl.formatMessage({ id: 'ingest.paste.title' })} onClose={onClose}>
      <p className="muted" style={{ margin: '4px 0 10px' }}><FormattedMessage id="ingest.paste.help" /></p>
      <label className="sr" htmlFor="pasteText"><FormattedMessage id="ingest.paste.title" /></label>
      <textarea id="pasteText" value={text} onChange={(e) => setText(e.target.value)} rows={7} style={{ width: '100%', border: '1px solid var(--line)', borderRadius: 8, padding: 10, background: 'var(--sheet)', resize: 'vertical' }} />
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button className="btn" onClick={onClose}><FormattedMessage id="common.cancel" /></button>
        <button className="btn primary" onClick={submit} disabled={!text.trim()}><FormattedMessage id="ingest.paste.save" /></button>
      </div>
    </Modal>
  );
}
