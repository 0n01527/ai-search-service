import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useNavigate } from 'react-router';
import { useMe } from '../auth/session';
import { LanguageSwitch } from '../auth/LanguageSwitch';
import idle from '../../ui/mascot/dokuri-idle.webp';
import { Acorn } from './Acorn';
import { reducedMotion } from './motion';
import './landing.css';

/** 떨어지는 잎: 자리·크기·속도·색을 고정해 두어 매번 같은 장면이 나온다 */
const LEAVES = [
  [6, 0, 11, 22, '#E2672B'], [14, 3, 14, 18, '#F0A12C'], [23, 7, 12, 26, '#C9461E'], [31, 1.5, 15, 20, '#F4C542'],
  [44, 5, 13, 24, '#E2672B'], [52, 9, 16, 19, '#F0A12C'], [61, 2.5, 12, 23, '#C9461E'], [70, 6.5, 14, 21, '#F4C542'],
  [78, 4, 11, 25, '#E2672B'], [86, 8, 15, 18, '#F0A12C'], [93, 1, 13, 22, '#C9461E'], [38, 10, 12, 27, '#F4C542'],
] as const;

/**
 * 첫 화면 (로그인 전): 가을 숲에서 도토리를 든 도큐리. 마우스를 따라 숲의 겹들과 도큐리가 서로 다르게 움직여
 * 입체처럼 보인다(2.5D). 도토리를 누르면 도큐리가 폴짝 뛰고 로그인 화면으로 간다. 그림은 모두 꾸밈이라 화면 읽기에서 숨기고,
 * 할 일은 버튼 이름과 글로 전한다. 움직임 줄이기를 켜면 움직이지 않는다.
 */
export function LandingPage() {
  const me = useMe();
  const nav = useNavigate();
  const intl = useIntl();
  const root = useRef<HTMLElement>(null);
  const [going, setGoing] = useState(false);
  // 로그인한 상태여도 첫 화면은 보여 준다(발표·시작 화면). 도토리를 누르면 로그인했으면 홈, 아니면 로그인으로
  const next = me.data ? '/' : '/login';

  const move = (e: PointerEvent<HTMLElement>) => {
    const el = root.current;
    if (!el || e.pointerType === 'touch' || reducedMotion()) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
    el.style.setProperty('--my', (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
  };
  const go = () => {
    if (going) return;
    if (reducedMotion()) { nav(next); return; }
    setGoing(true);
    window.setTimeout(() => nav(next), 650);
  };

  return (
    <section ref={root} className={`landing${going ? ' going' : ''}`} onPointerMove={move}>
      <header className="ld-top">
        <span className="ld-brand"><Acorn size={30} /><b><FormattedMessage id="app.name" /></b></span>
        <nav className="ld-nav">
          <LanguageSwitch />
          <Link to={next} className="btn"><FormattedMessage id={me.data ? 'landing.enter' : 'landing.login'} /></Link>
        </nav>
      </header>

      <div className="ld-scene" aria-hidden="true">
        <div className="ld-layer ld-sky"><span className="ld-sun" /></div>
        <svg className="ld-defs" width="0" height="0">
          <defs>
            {/* 점토처럼 빛을 받은 공: 왼쪽 위가 밝고 오른쪽 아래가 어둡다 */}
            {[['o', '#FFD49A', '#F2994A', '#C8612A'], ['y', '#FFF0B0', '#F6C443', '#D18E1E'], ['r', '#FFB08F', '#E8693F', '#B0401F']].map(([k, a, b, c]) => (
              <radialGradient key={k} id={`ld-ball-${k}`} cx="35%" cy="30%" r="75%">
                <stop offset="0" stopColor={a} /><stop offset=".55" stopColor={b} /><stop offset="1" stopColor={c} />
              </radialGradient>
            ))}
            <linearGradient id="ld-hill-far" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FAD3B0" /><stop offset="1" stopColor="#F1B488" /></linearGradient>
            <linearGradient id="ld-hill-mid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#F5B987" /><stop offset="1" stopColor="#E8945F" /></linearGradient>
            <linearGradient id="ld-ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#E99A5C" /><stop offset="1" stopColor="#C9703A" /></linearGradient>
            <linearGradient id="ld-trunk" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#9A5F38" /><stop offset=".5" stopColor="#7A4524" /><stop offset="1" stopColor="#5A3018" /></linearGradient>
            <filter id="ld-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6" /></filter>
          </defs>
        </svg>
        <svg className="ld-layer ld-far" viewBox="0 0 1600 600" preserveAspectRatio="xMidYMax slice">
          <path d="M0 420 C200 330 360 360 520 390 S860 300 1040 350 1400 330 1600 380 V600 H0Z" fill="url(#ld-hill-far)" />
          <path d="M0 470 C180 420 420 440 640 460 S1040 400 1260 440 1500 430 1600 450 V600 H0Z" fill="url(#ld-hill-mid)" opacity=".85" />
        </svg>
        <svg className="ld-layer ld-mid" viewBox="0 0 1600 600" preserveAspectRatio="xMidYMax slice">
          {[[380, 340, 66, 'o'], [520, 370, 52, 'y'], [1090, 350, 60, 'y'], [1200, 320, 76, 'r']].map(([x, y, r, k], i) => (
            <g key={i}>
              <ellipse cx={(x as number) + 10} cy={500} rx={(r as number) * 0.8} ry="10" fill="#B8622F" opacity=".35" filter="url(#ld-soft)" />
              <rect x={(x as number) - 8} y={y as number} width="16" height={500 - (y as number)} rx="8" fill="url(#ld-trunk)" />
              <circle cx={x as number} cy={y as number} r={r as number} fill={`url(#ld-ball-${k})`} />
              <circle cx={(x as number) + (r as number) * 0.55} cy={(y as number) + 20} r={(r as number) * 0.62} fill={`url(#ld-ball-${k === 'y' ? 'o' : 'y'})`} />
            </g>
          ))}
          <path d="M0 500 C300 470 520 490 800 500 S1300 470 1600 495 V600 H0Z" fill="url(#ld-hill-mid)" />
        </svg>
        <svg className="ld-layer ld-near" viewBox="0 0 1600 600" preserveAspectRatio="xMidYMax slice">
          <g><rect x="300" y="330" width="34" height="210" rx="17" fill="url(#ld-trunk)" /><circle cx="312" cy="330" r="90" fill="url(#ld-ball-r)" /><circle cx="372" cy="380" r="58" fill="url(#ld-ball-o)" /></g>
          <g><rect x="1262" y="150" width="34" height="390" rx="17" fill="url(#ld-trunk)" /><circle cx="1280" cy="160" r="120" fill="url(#ld-ball-o)" /><circle cx="1198" cy="232" r="74" fill="url(#ld-ball-y)" /></g>
          <path d="M0 540 C400 515 1100 520 1600 540 V600 H0Z" fill="url(#ld-ground)" />
          {[[300, 548], [520, 556], [980, 552], [1260, 558], [700, 566]].map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx="26" ry="8" fill={`url(#ld-ball-${i % 2 ? 'r' : 'y'})`} />)}
        </svg>
        <div className="ld-leaves">
          {LEAVES.map(([left, delay, dur, size, color], i) => (
            <i key={i} style={{ left: `${left}%`, animationDelay: `${delay}s`, animationDuration: `${dur}s`, width: size, height: size * 0.62, background: color }} />
          ))}
        </div>
      </div>

      <div className="ld-copy">
        <h1><FormattedMessage id="app.name" /></h1>
        <p className="ld-tag"><FormattedMessage id="landing.tagline" /></p>
        <p className="ld-lead"><FormattedMessage id="landing.lead" /></p>
      </div>

      <div className="ld-hero">
        <span className="ld-glow" aria-hidden="true" />
        <span className="ld-shadow" aria-hidden="true" />
        <div className="ld-dk"><div className="ld-bob">
          <img src={idle} alt="" aria-hidden="true" draggable={false} />
          {/* 도큐리가 두 손으로 든 도토리 = 시작 버튼 */}
          <button type="button" className="ld-acorn" onClick={go} aria-label={intl.formatMessage({ id: 'landing.acorn' })}>
            <Acorn size={64} />
          </button>
        </div></div>
        <span className="ld-hint"><FormattedMessage id="landing.hint" /></span>
      </div>
    </section>
  );
}
