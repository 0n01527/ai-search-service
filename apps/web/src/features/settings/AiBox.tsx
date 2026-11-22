import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, FormattedNumber, useIntl } from 'react-intl';
import type { AiModeDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useMe } from '../auth/session';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';

/** AI 처리 방식 (FR-30): 구독(러너)·Workers AI·끄기, 이번 달 추가 비용 0원 */
export function AiBox() {
  const { api } = useContainer();
  const qc = useQueryClient();
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const me = useMe();
  const usage = useQuery({ queryKey: ['usage'], queryFn: () => api.usage(), refetchInterval: 60_000 });
  const set = useMutation({
    mutationFn: (m: AiModeDto) => api.setAiMode(m),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['usage'] }); toast(intl.formatMessage({ id: 'ai.saved' })); },
    onError: (e) => toast(errText(e)),
  });
  const owner = me.data?.role === 'owner';
  const modes: { id: AiModeDto; title: string; desc: string; cost: string }[] = [
    owner
      ? { id: 'auto', title: 'ai.mode.runner', desc: 'ai.mode.runner.desc', cost: 'ai.cost.zero' }
      : { id: 'auto', title: 'ai.mode.free', desc: 'ai.mode.free.desc', cost: 'ai.cost.free' },
    ...(owner ? [{ id: 'workers-ai' as const, title: 'ai.mode.free', desc: 'ai.mode.free.ownerDesc', cost: 'ai.cost.free' }] : []),
    { id: 'off', title: 'ai.mode.off', desc: 'ai.mode.off.desc', cost: 'ai.cost.free' },
  ];
  const u = usage.data;
  return (
    <div className="box">
      <h3><FormattedMessage id="ai.title" /></h3>
      <div className="zero"><b><FormattedMessage id="ai.zero" /></b><span><FormattedMessage id="ai.zero.body" /></span></div>
      <fieldset className="provider" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="sr"><FormattedMessage id="ai.title" /></legend>
        {modes.map((m) => (
          <label key={m.id}>
            <input type="radio" name="aimode" checked={(u?.aiMode ?? 'auto') === m.id} onChange={() => set.mutate(m.id)} />
            <span><FormattedMessage id={m.title} /><small><FormattedMessage id={m.desc} /></small></span>
            <span className="cost"><FormattedMessage id={m.cost} /></span>
          </label>
        ))}
      </fieldset>
      {u && (
        <p className="ai-note" style={{ marginTop: 10 }}>
          {owner && <span>{intl.formatMessage({ id: u.runnerOnline ? 'ai.runner.on' : 'ai.runner.off' })} · </span>}
          {u.aiCallsCap !== null
            ? <FormattedMessage id="ai.today.member" values={{ n: u.aiCallsToday, cap: u.aiCallsCap }} />
            : <FormattedMessage id="ai.today.service" values={{ n: <FormattedNumber value={u.serviceNeuronsToday} />, cap: <FormattedNumber value={u.neuronBudget} /> }} />}
        </p>
      )}
      <p className="ai-note"><FormattedMessage id="ai.note" /></p>
    </div>
  );
}
