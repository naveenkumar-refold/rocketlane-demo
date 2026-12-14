import { ArrowLeft, ArrowLeftRight, ArrowRight, Ban, Check } from 'lucide-react';
import type { ReactNode } from 'react';
import type { FieldDirection } from '@rl/shared';
import { cx } from '../../ui/cx';
import { DIRECTION_LABEL } from './structure';

export interface Step { key: string; title: string; sub: string; done: boolean; onClick?: () => void }

/** First-time setup: Connect, Choose setup, Map, Link a project. */
export function SetupStepper({ steps }: { steps: Step[] }) {
  const cur = steps.findIndex((s) => !s.done);
  return (
    <ol className="jr-steps card" data-testid="jira-stepper" style={{ listStyle: 'none', margin: 0 }}>
      {steps.map((s, i) => {
        const state = s.done ? 'done' : i === cur ? 'current' : 'todo';
        const inner = (
          <>
            <span className="jr-step-n">{s.done ? <Check size={14} strokeWidth={3} /> : i + 1}</span>
            <span><span className="jr-step-t">{s.title}</span><span className="jr-step-s">{s.sub}</span></span>
          </>
        );
        return (
          <li key={s.key} style={{ display: 'contents' }}>
            {s.onClick
              ? <button type="button" className={cx('jr-step', `is-${state}`)} aria-current={state === 'current' ? 'step' : undefined} onClick={s.onClick}>{inner}</button>
              : <div className={cx('jr-step', `is-${state}`)} aria-current={state === 'current' ? 'step' : undefined}>{inner}</div>}
          </li>
        );
      })}
    </ol>
  );
}

const Box = ({ n, children }: { n: number; children: ReactNode }) => <span className={`jr-dg-box b${n}`}>{children}</span>;
const Arr = () => <span className="jr-dg-arrow"><ArrowRight size={12} /></span>;

/** A tiny hierarchy diagram drawn with boxes. */
export function SetupDiagram({ kind }: { kind: 'single' | 'per_project' }) {
  if (kind === 'single') {
    return (
      <div className="jr-dg" aria-hidden>
        <div className="jr-dg-space">
          <span className="jr-dg-lab">One Jira space</span>
          <div className="jr-dg-row"><Box n={0}>Project A</Box><Arr /><Box n={1}>Epic</Box><Arr /><Box n={2}>Story</Box><Arr /><Box n={3}>Sub-task</Box></div>
          <div className="jr-dg-row"><Box n={0}>Project B</Box><Arr /><Box n={1}>Epic</Box><Arr /><Box n={2}>Story</Box></div>
        </div>
      </div>
    );
  }
  return (
    <div className="jr-dg" aria-hidden>
      <div className="jr-dg-spaces">
        <div className="jr-dg-space"><span className="jr-dg-lab">Space for A</span><div className="jr-dg-row"><Box n={0}>Project A</Box></div><div className="jr-dg-row"><Box n={1}>Epic</Box><Arr /><Box n={2}>Story</Box></div></div>
        <div className="jr-dg-space"><span className="jr-dg-lab">Space for B</span><div className="jr-dg-row"><Box n={0}>Project B</Box></div><div className="jr-dg-row"><Box n={1}>Story</Box><Arr /><Box n={3}>Sub-task</Box></div></div>
      </div>
    </div>
  );
}

const ICON: Record<FieldDirection, ReactNode> = {
  both: <ArrowLeftRight size={15} />, rl2j: <ArrowRight size={15} />, j2rl: <ArrowLeft size={15} />, off: <Ban size={14} />,
};

/** Icon segmented control for sync direction: both ways, Rocketlane to Jira, Jira to Rocketlane (and off, for a field row). */
export function DirToggle({ value, options, onChange, label, disabled }: {
  value: FieldDirection; options: FieldDirection[]; onChange: (d: FieldDirection) => void; label: string; disabled?: boolean;
}) {
  return (
    <div className="jr-dir" role="radiogroup" aria-label={label}>
      {options.map((d) => (
        <button key={d} type="button" role="radio" aria-checked={value === d} aria-label={DIRECTION_LABEL[d].label} title={`${DIRECTION_LABEL[d].label}: ${DIRECTION_LABEL[d].sub}`}
          className={cx(value === d && 'is-on', d === 'off' && 'is-off')} disabled={disabled} onClick={() => onChange(d)}>
          {ICON[d]}
        </button>
      ))}
    </div>
  );
}
