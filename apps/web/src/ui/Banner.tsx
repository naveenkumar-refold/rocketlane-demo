import type { ReactNode } from 'react';
import { EyeOff } from 'lucide-react';
import './content.css';

export function Banner({ children, icon = <EyeOff size={16} />, tone = 'warning' }: { children: ReactNode; icon?: ReactNode; tone?: 'warning' | 'info' | 'danger' }) {
  return (
    <div className={`banner banner-${tone}`} role="note">
      {icon}
      <span>{children}</span>
    </div>
  );
}
