import { forwardRef, type TextareaHTMLAttributes } from 'react';
import { cx } from './cx';
import './forms.css';

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(function TextArea({ invalid, className, rows = 3, ...rest }, ref) {
  return <textarea ref={ref} rows={rows} aria-invalid={invalid || undefined} className={cx('textarea', invalid && 'is-invalid', className)} {...rest} />;
});
