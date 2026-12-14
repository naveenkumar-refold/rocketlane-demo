import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cx } from './cx';
import './forms.css';

export interface TextInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  invalid?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput({ invalid, leading, trailing, className, ...rest }, ref) {
  return (
    <span className={cx('input', invalid && 'is-invalid', rest.disabled && 'is-disabled', className)}>
      {leading && <span className="input-adorn">{leading}</span>}
      <input ref={ref} aria-invalid={invalid || undefined} {...rest} />
      {trailing && <span className="input-adorn">{trailing}</span>}
    </span>
  );
});
