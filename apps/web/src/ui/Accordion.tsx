import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import './content.css';

/** Grey header bar; expanded shows a down chevron, collapsed an up chevron (as in the product). */
export function Accordion({ title, children, defaultOpen = true, info, bare }: { title: ReactNode; children?: ReactNode; defaultOpen?: boolean; info?: ReactNode; bare?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className="accordion">
      <button type="button" className="accordion-head" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span>{title}</span>
        {info}
        <span className="accordion-chev">{open ? <ChevronDown size={16} /> : <ChevronUp size={16} />}</span>
      </button>
      {open && children != null && <div id={id} className={bare ? 'accordion-body bare' : 'accordion-body'}>{children}</div>}
    </section>
  );
}
