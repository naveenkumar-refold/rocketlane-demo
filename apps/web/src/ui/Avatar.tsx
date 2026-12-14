import { cx } from './cx';
import './badges.css';

const PALETTE = ['#e5484d', '#e93d82', '#8e4ec6', '#3e63dd', '#0090ff', '#12a594', '#30a46c', '#f76b15', '#ab6400'];

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}
export function colorOf(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length]!;
}

export interface AvatarProps { name: string; src?: string; size?: number; color?: string; className?: string }

export function Avatar({ name, src, size = 22, color, className }: AvatarProps) {
  const style = { width: size, height: size, fontSize: Math.max(8, Math.round(size * 0.4)), background: src ? undefined : color ?? colorOf(name) };
  return (
    <span className={cx('avatar', className)} style={style} title={name} role="img" aria-label={name}>
      {src ? <img src={src} alt="" /> : initialsOf(name)}
    </span>
  );
}

export function AvatarGroup({ people, max = 3, size = 22 }: { people: Array<{ name: string; src?: string }>; max?: number; size?: number }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="avatar-group">
      {shown.map((p) => <Avatar key={p.name} {...p} size={size} />)}
      {extra > 0 && <span className="avatar avatar-more" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>+{extra}</span>}
    </span>
  );
}
