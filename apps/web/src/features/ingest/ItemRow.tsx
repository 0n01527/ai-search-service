import { FormattedMessage, FormattedRelativeTime, useIntl } from 'react-intl';
import type { ItemDto } from '@dmi/api-contract';
import type { Task, Stage } from './queue';
import { extOf, kindOf } from './kinds';
import { useErrorText } from '../../i18n/errors';

const STEPS: Stage[] = ['read', 'classify', 'embed', 'layout'];

export function Thumb({ kind, name }: { kind: string; name: string }) {
  const ext = (extOf(name) || kind).toUpperCase().slice(0, 4);
  return <div className={`thumb kind-${kind}`} aria-hidden="true">{kind === 'url' ? 'URL' : ext}</div>;
}

function Steps({ stage }: { stage: Stage }) {
  const idx = STEPS.indexOf(stage);
  return (
    <span className="steps" aria-hidden="true">
      {STEPS.map((s, i) => <i key={s} className={i < idx ? 'on' : i === idx ? 'now' : ''} />)}
    </span>
  );
}

/** 처리 중 카드 (프로토타입 item-row + 단계 표시) */
export function TaskRow({ task, onDismiss }: { task: Task; onDismiss: () => void }) {
  const errText = useErrorText();
  const intl = useIntl();
  const kind = task.name.startsWith('http') ? 'url' : kindOf(task.name, '');
  const label = intl.formatMessage({ id: `ingest.stage.${task.stage}` });
  return (
    <div className="item-row" data-busy="1" data-stage={task.stage} aria-busy={task.stage !== 'done' && task.stage !== 'error'}>
      <Thumb kind={kind} name={task.name} />
      <div style={{ minWidth: 0 }}>
        <h3>{task.name}</h3>
        <p>{task.stage === 'error' && task.error ? errText(task.error) : task.duplicate ? intl.formatMessage({ id: 'ingest.duplicate' }) : task.stage === 'done' || task.stage === 'awaiting' ? label : intl.formatNumber(task.size / 1024, { maximumFractionDigits: 1 }) + ' KB'}</p>
      </div>
      <div className="meta">
        {task.stage === 'done' || task.stage === 'error' || task.stage === 'awaiting' ? (
          <button className="btn ghost" onClick={onDismiss} aria-label={intl.formatMessage({ id: 'common.close' })}>×</button>
        ) : (
          <>
            <span className="proc" role="status">{label}</span>
            <Steps stage={task.stage === 'waiting' || task.stage === 'ocr' ? 'read' : task.stage} />
          </>
        )}
      </div>
    </div>
  );
}

export function ItemRow({ item, onOpen }: { item: ItemDto; onOpen?: () => void }) {
  const secs = Math.round((item.createdAt - Date.now()) / 1000);
  const busy = item.status !== 'ready';
  return (
    <div className="item-row" tabIndex={0} role="link" onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen?.(); }}>
      <Thumb kind={item.kind} name={item.fileName} />
      <div style={{ minWidth: 0 }}>
        <h3>{item.title}</h3>
        <p>{item.summaryShort || item.fileName}</p>
      </div>
      <div className="meta">
        {busy ? <span className="proc"><FormattedMessage id={`ingest.status.${item.status}`} /></span> : item.tags[0] ? <span className="chip">{item.tags[0]}</span> : null}
        <span><FormattedRelativeTime value={secs} numeric="auto" updateIntervalInSeconds={60} /></span>
      </div>
    </div>
  );
}

/** 기다리는 것이 많으면 한 줄로 묶는다 */
export function WaitingRow({ count }: { count: number }) {
  return (
    <div className="item-row waiting-row" aria-live="polite">
      <div className="thumb" aria-hidden="true">{count}</div>
      <div style={{ minWidth: 0 }}><h3><FormattedMessage id="ingest.waiting" values={{ n: count }} /></h3><p><FormattedMessage id="ingest.waitingHelp" /></p></div>
      <div className="meta" />
    </div>
  );
}
