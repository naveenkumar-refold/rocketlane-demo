import { useEffect, useRef } from 'react';

/** Minimal editable HTML region: saves its innerHTML on blur when it changed. */
export function RichText({ html, onSave, placeholder, className }: { html: string; onSave: (html: string) => void; placeholder?: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(html);
  useEffect(() => {
    if (ref.current && document.activeElement !== ref.current && ref.current.innerHTML !== html) ref.current.innerHTML = html;
    last.current = html;
  }, [html]);
  return (
    <div
      ref={ref} className={`rich ${className ?? ''}`} contentEditable suppressContentEditableWarning role="textbox" aria-multiline data-placeholder={placeholder} aria-label={placeholder}
      dangerouslySetInnerHTML={{ __html: html }}
      onBlur={(e) => { const next = e.currentTarget.innerHTML.replace(/^<br>$/, ''); if (next !== last.current) { last.current = next; onSave(next); } }}
    />
  );
}
