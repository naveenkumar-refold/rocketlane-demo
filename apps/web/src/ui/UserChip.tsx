import { Avatar } from './Avatar';
import './badges.css';

/** Avatar + name on a pale green pill, as in assignee cells. */
export function UserChip({ name, src, tone = 'green' }: { name: string; src?: string; tone?: 'green' | 'grey' }) {
  return (
    <span className={`user-chip user-chip-${tone}`}>
      <Avatar name={name} src={src} size={18} />
      <span className="user-chip-name">{name}</span>
    </span>
  );
}
