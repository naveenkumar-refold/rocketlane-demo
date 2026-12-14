import { Fragment, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import './webhooks.css';

export const prettyJson = (v: unknown): string => {
  if (typeof v === 'string') { try { return JSON.stringify(JSON.parse(v), null, 2); } catch { return v; } }
  return JSON.stringify(v, null, 2) ?? '';
};

const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

/** Syntax-coloured, read-only JSON (or plain text when the value is not JSON). */
export function JsonView({ value, copy = true, label }: { value: unknown; copy?: boolean; label?: string }) {
  const [copied, setCopied] = useState(false);
  const text = prettyJson(value);
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const cls = m[1] ? (m[2] ? 'j-key' : 'j-str') : m[3] ? 'j-bool' : m[0] === 'null' ? 'j-null' : 'j-num';
    parts.push(<Fragment key={m.index}><span className={cls}>{m[1] ?? m[0]}</span>{m[2] ?? ''}</Fragment>);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return (
    <div className="json-wrap">
      {copy && (
        <button type="button" className="json-copy" aria-label={`Copy ${label ?? 'JSON'}`} onClick={() => { void navigator.clipboard?.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
          {copied ? <Check size={13} /> : <Copy size={13} />}{copied ? 'Copied' : 'Copy'}
        </button>
      )}
      <pre className="wh-pre">{parts}</pre>
    </div>
  );
}
