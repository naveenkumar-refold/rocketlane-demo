import { cx } from './cx';
import { avatarColor } from './colors';
import './badges.css';

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

export interface AvatarProps { name: string; src?: string; size?: number; color?: string; className?: string; /** Rounded square (project / customer logos). */ square?: boolean; /** Text to show instead of the initials. */ text?: string }

/** Coloured initials; the colour is stable per name. */
export function Avatar({ name, src, size = 24, color, className, square, text }: AvatarProps) {
  const style = { width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.4)), background: src ? undefined : color ?? avatarColor(name) };
  return (
    <span className={cx('avatar', square && 'avatar-square', className)} style={style} title={name} role="img" aria-label={name}>
      {src ? <img src={src} alt="" /> : text ?? initialsOf(name)}
    </span>
  );
}

/** Stacked, overlapping avatars with a +N overflow bubble. */
export function AvatarGroup({ people, max = 3, size = 24 }: { people: Array<{ name: string; src?: string }>; max?: number; size?: number }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="avatar-group">
      {shown.map((p, i) => <Avatar key={`${p.name}-${i}`} {...p} size={size} />)}
      {extra > 0 && <span className="avatar avatar-more" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>+{extra}</span>}
    </span>
  );
}
