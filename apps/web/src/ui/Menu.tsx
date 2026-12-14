import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cx } from './cx';
import { useDismiss } from './useDismiss';
import './overlay.css';

export type MenuEntry =
  | { type: 'separator' }
  | {
      type?: 'item';
      label: string;
      icon?: ReactNode;
      /** Secondary line under the label. */
      description?: string;
      disabled?: boolean;
      danger?: boolean;
      /** Submenu; shows a chevron. */
      children?: MenuEntry[];
      onSelect?: () => void;
    };

export interface MenuListProps {
  items: MenuEntry[];
  /** Small header label, e.g. "More actions". */
  header?: string;
  onClose?: () => void;
  className?: string;
}

/** The popover panel itself (role=menu). Used by Menu and rendered directly in the gallery. */
export function MenuList({ items, header, onClose, className }: MenuListProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [sub, setSub] = useState<number | null>(null);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus({ preventScroll: true });
  }, []);

  const onKey = (e: React.KeyboardEvent) => {
    const els = Array.from(ref.current?.querySelectorAll<HTMLElement>(':scope > [role="menuitem"]:not([aria-disabled="true"])') ?? []);
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); els[(i + 1) % els.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
    else if (e.key === 'ArrowLeft' && sub !== null) { setSub(null); }
  };

  return (
    <div ref={ref} role="menu" aria-label={header} className={cx('menu', className)} onKeyDown={onKey}>
      {header && <div className="menu-header" role="presentation">{header}</div>}
      {items.map((it, idx) => {
        if (it.type === 'separator') return <div key={idx} className="menu-sep" role="separator" />;
        const hasSub = Boolean(it.children?.length);
        return (
          <div
            key={idx}
            role="menuitem"
            tabIndex={-1}
            aria-disabled={it.disabled || undefined}
            aria-haspopup={hasSub || undefined}
            aria-expanded={hasSub ? sub === idx : undefined}
            className={cx('menu-item', it.disabled && 'is-disabled', it.danger && 'is-danger')}
            onMouseEnter={() => setSub(hasSub ? idx : null)}
            onClick={() => {
              if (it.disabled) return;
              if (hasSub) { setSub(idx); return; }
              it.onSelect?.();
              onClose?.();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (e.currentTarget as HTMLElement).click(); }
              if (e.key === 'ArrowRight' && hasSub) { e.preventDefault(); setSub(idx); }
            }}
          >
            {it.icon && <span className="menu-icon">{it.icon}</span>}
            <span className="menu-text">
              <span>{it.label}</span>
              {it.description && <span className="menu-desc">{it.description}</span>}
            </span>
            {hasSub && <ChevronRight size={14} className="menu-chev" />}
            {hasSub && sub === idx && <MenuList className="menu-sub" items={it.children!} onClose={onClose} />}
          </div>
        );
      })}
    </div>
  );
}

export interface MenuProps extends Omit<MenuListProps, 'onClose' | 'className' | 'items'> {
  /** Entries, or a function of `close` (lets extension slots dismiss the menu). */
  items: MenuEntry[] | ((close: () => void) => MenuEntry[]);
  trigger: (p: { onClick: () => void; 'aria-haspopup': 'menu'; 'aria-expanded': boolean }) => ReactNode;
  align?: 'left' | 'right';
  placement?: 'bottom' | 'top-right';
}

export function Menu({ trigger, align = 'right', placement = 'bottom', items, ...list }: MenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, () => setOpen(false));
  return (
    <div className="menu-wrap" ref={ref}>
      {trigger({ onClick: () => setOpen((o) => !o), 'aria-haspopup': 'menu', 'aria-expanded': open })}
      {open && (
        <div className={cx('menu-pos', `align-${align}`, `place-${placement}`)}>
          <MenuList {...list} items={typeof items === 'function' ? items(() => setOpen(false)) : items} onClose={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
