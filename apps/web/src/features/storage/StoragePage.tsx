import { useQuery } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link } from 'react-router';
import { COMPETENCY_GROUPS, competencyGroup, storageLevel, STORAGE_LEVELS } from '@dmi/core';
import { useContainer } from '../../providers';
import { careerKey } from '../career/common';
import idle from '../../ui/mascot/dokuri-idle.webp';
import done from '../../ui/mascot/dokuri-done.webp';
import './storage.css';

/** 창고 그림 속 도토리 하나 (꾸밈) */
const AcornDot = ({ x, y, r = 1 }: { x: number; y: number; r?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${r})`}>
    <path d="M-7 0c0 7 3.5 12 7 12s7-5 7-12z" fill="#E0954A" stroke="#4A2A12" strokeWidth="1.6" />
    <path d="M-9-1c0-5 4-8 9-8s9 3 9 8c0 1-.7 1.6-1.7 1.6H-7.3C-8.3.6-9 0-9-1z" fill="#8A5228" stroke="#4A2A12" strokeWidth="1.6" />
  </g>
);

/** 창고 안 도토리 크기와 간격 (벽과 겹치지 않게, 줄마다 가운데로) */
const ACORN_R = 1.15;
const GAP = 24;
export function acornPile(n: number, shape: { w: number; h: number }): { x: number; y: number }[] {
  const inner = shape.w - 28 - 16; // 벽 두께 14씩 + 양옆 여유 8씩
  const cols = Math.max(1, Math.floor(inner / GAP));
  const rows = Math.max(1, Math.floor((shape.h - 70) / (GAP * 0.9)));
  const shown = Math.min(n, cols * rows);
  const out: { x: number; y: number }[] = [];
  for (let row = 0; row * cols < shown; row++) {
    const inRow = Math.min(cols, shown - row * cols);
    for (let c = 0; c < inRow; c++) out.push({ x: 160 + (c - (inRow - 1) / 2) * GAP, y: 226 - 13 * ACORN_R - row * GAP * 0.9 });
  }
  return out;
}

/** 단계마다 창고 크기 (나무 구멍 → 바구니 → 나무 창고 → 큰 창고 → 도토리 성) */
const SHAPES = [
  { w: 150, h: 110 }, { w: 190, h: 130 }, { w: 230, h: 160 }, { w: 270, h: 185 }, { w: 300, h: 210 },
];

/**
 * 도토리 창고 (2026-12, 지식 우주 대신): 경험 카드 하나가 도토리 하나. 모일수록 창고가 넓어지고 도큐리 볼이 빵빵해진다.
 * 갈래별 도토리(경험이 있는 역량 수)는 역량 지도의 여섯 갈래와 같은 색. 그림은 꾸밈이고 숫자와 글이 같은 뜻을 전한다.
 */
export function StoragePage() {
  const { api } = useContainer();
  const intl = useIntl();
  const exps = useQuery({ queryKey: careerKey('experiences'), queryFn: () => api.career.experiences() });
  const map = useQuery({ queryKey: careerKey('map', ''), queryFn: () => api.career.map(undefined) });
  const n = exps.data?.length ?? 0;
  const lv = storageLevel(n);
  const next = STORAGE_LEVELS.find((l) => l.level === lv.level + 1);
  const shape = SHAPES[lv.level - 1]!;
  const ko = intl.locale.startsWith('ko');
  const shelf = COMPETENCY_GROUPS.map((g) => ({
    g,
    have: (map.data ?? []).filter((m) => m.experiences.length && competencyGroup(m.competency.id, m.competency.kind) === g.key).length,
  }));
  // 볼 빵빵: 단계마다 볼이 커지고 몸이 살짝 통통해진다
  const cheek = 0.7 + lv.level * 0.16;
  const pile = acornPile(n, shape);

  return (
    <div className="page storage">
      <header className="career-head">
        <div>
          <h1><FormattedMessage id="storage.title" /></h1>
          <p className="lead"><FormattedMessage id="storage.lead" /></p>
        </div>
      </header>

      <section className={`st-hero lv-${lv.level}`}>
        <div className="st-scene" aria-hidden="true">
          <div className="st-dk" style={{ ['--chub' as string]: String(1 + (lv.level - 1) * 0.035) }}>
            <img src={lv.level >= 3 ? done : idle} alt="" />
            <span className="cheek l" style={{ transform: `scale(${cheek})` }} />
            <span className="cheek r" style={{ transform: `scale(${cheek})` }} />
          </div>
          <svg className="st-barn" viewBox={`${160 - shape.w / 2 - 4} ${230 - shape.h - 4} ${shape.w + 8} ${shape.h + 8}`} style={{ width: `${(shape.w / 300) * 100}%` }}>
            <path d={`M${160 - shape.w / 2} 230V${230 - shape.h + 40}L160 ${230 - shape.h}L${160 + shape.w / 2} ${230 - shape.h + 40}V230Z`} fill="#C9703A" stroke="#3B2414" strokeWidth="4" strokeLinejoin="round" />
            <path d={`M${160 - shape.w / 2 + 14} 226V${230 - shape.h + 50}L160 ${230 - shape.h + 16}L${160 + shape.w / 2 - 14} ${230 - shape.h + 50}V226Z`} fill="#FFE8C8" />
            {pile.map((a, i) => <AcornDot key={i} x={a.x} y={a.y} r={ACORN_R} />)}
          </svg>
        </div>
        <div className="st-info">
          <p className="st-level"><FormattedMessage id="storage.level" values={{ n: lv.level, name: intl.formatMessage({ id: `storage.lv.${lv.key}` }) }} /></p>
          <p className="st-count"><FormattedMessage id="storage.acorns" values={{ n }} /></p>
          <div className="st-progress" role="progressbar" aria-label={intl.formatMessage({ id: 'storage.toNext' })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(lv.progress * 100)}>
            <i style={{ width: `${lv.progress * 100}%` }} />
          </div>
          <p className="st-next">
            {next ? <FormattedMessage id="storage.next" values={{ n: lv.toNext, name: intl.formatMessage({ id: `storage.lv.${next.key}` }) }} /> : <FormattedMessage id="storage.max" />}
          </p>
          <Link className="btn primary" to="/experiences"><FormattedMessage id="storage.add" /></Link>
        </div>
      </section>

      <section className="st-shelf-wrap">
        <h2><FormattedMessage id="storage.shelf" /></h2>
        <ul className="st-shelf" aria-label={intl.formatMessage({ id: 'storage.shelf' })}>
          {shelf.map(({ g, have }) => (
            <li key={g.key} className={`g-${g.key}`}>
              <b>{ko ? g.name : g.nameEn}</b>
              <span className="st-acorns" aria-hidden="true">{Array.from({ length: Math.min(have, 8) }, (_, i) => <i key={i} />)}</span>
              <span className="st-n"><FormattedMessage id="storage.shelfN" values={{ n: have }} /></span>
            </li>
          ))}
        </ul>
        <p className="muted"><FormattedMessage id="storage.shelfHint" /> <Link to="/map"><FormattedMessage id="storage.toMap" /></Link></p>
      </section>
    </div>
  );
}
