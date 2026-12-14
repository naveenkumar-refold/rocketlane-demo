import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import './content.css';

/** Soft header bar with a chevron that flips when collapsed. */
export function Accordion({ title, children, defaultOpen = true, info, bare }: { title: ReactNode; children?: ReactNode; defaultOpen?: boolean; info?: ReactNode; bare?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className="accordion">
      <button type="button" className="accordion-head" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span>{title}</span>
        {info}
        <span className="accordion-chev"><ChevronDown size={16} style={{ transform: open ? undefined : 'rotate(180deg)' }} /></span>
      </button>
      {open && children != null && <div id={id} className={bare ? 'accordion-body bare' : 'accordion-body'}>{children}</div>}
    </section>
  );
}
