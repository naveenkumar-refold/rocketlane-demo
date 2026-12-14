import { useId, type ReactNode } from 'react';
import { cx } from './cx';
import './forms.css';

export interface FieldProps {
  label: ReactNode;
  required?: boolean;
  help?: ReactNode;
  error?: ReactNode;
  className?: string;
  /** Render-prop receives the generated id and aria-describedby so the control is wired to its label/help. */
  children: (ids: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
}

export function Field({ label, required, help, error, className, children }: FieldProps) {
  const id = useId();
  const hid = `${id}-h`;
  const hasHelp = Boolean(help || error);
  return (
    <div className={cx('field', className)}>
      <label className="field-label" htmlFor={id}>
        {required && <span className="field-req" aria-hidden>*</span>}
        {label}
      </label>
      {children({ id, describedBy: hasHelp ? hid : undefined, invalid: Boolean(error) })}
      {hasHelp && <div id={hid} className={cx('field-help', Boolean(error) && 'is-error')}>{error ?? help}</div>}
    </div>
  );
}
